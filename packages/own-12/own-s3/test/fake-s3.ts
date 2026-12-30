// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * In-memory S3-protocol server used by the test suite.
 *
 * It implements the wire behaviour the client depends on (path-style
 * addressing, XML list/delete/multipart documents, conditional headers, error
 * envelopes) so tests exercise the real client against real HTTP.
 */
export interface FakeObject {
  body: Uint8Array;
  contentType: string | undefined;
  metadata: Record<string, string>;
  tags: Record<string, string>;
  lastModified: string;
}

export interface RecordedRequest {
  method: string;
  url: URL;
  headers: Headers;
  body: Uint8Array;
}

export interface FakeS3 {
  url: string;
  requests: RecordedRequest[];
  objects: Map<string, FakeObject>;
  uploads: Map<string, { key: string; parts: Map<number, Uint8Array> }>;
  abortedUploads: string[];
  stop(): void;
}

const ETAG = '"d41d8cd98f00b204e9800998ecf8427e"';

function xmlEscape(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function startFakeS3(options: { failFirstRequests?: number; pageSize?: number } = {}): FakeS3 {
  const objects = new Map<string, FakeObject>();
  const uploads = new Map<string, { key: string; parts: Map<number, Uint8Array> }>();
  const requests: RecordedRequest[] = [];
  const abortedUploads: string[] = [];
  let failuresLeft = options.failFirstRequests ?? 0;

  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      const body = new Uint8Array(await request.arrayBuffer());
      requests.push({ method: request.method, url, headers: request.headers, body });

      if (failuresLeft > 0) {
        failuresLeft -= 1;
        return new Response("<Error><Code>InternalError</Code><Message>transient</Message></Error>", { status: 500 });
      }

      const segments = url.pathname.split("/").filter(Boolean);
      const bucket = segments[0] ? decodeURIComponent(segments[0]) : undefined;
      const key = segments.slice(1).map(decodeURIComponent).join("/");

      const notFound = (code = "NoSuchKey") =>
        new Response(`<Error><Code>${code}</Code><Message>missing</Message><RequestId>fake</RequestId></Error>`, {
          status: 404,
          headers: { "x-amz-request-id": "fake" },
        });

      // ListBuckets
      if (!bucket) {
        return new Response(
          `<ListAllMyBucketsResult><Buckets><Bucket><Name>alpha</Name><CreationDate>2024-01-01T00:00:00.000Z</CreationDate></Bucket></Buckets></ListAllMyBucketsResult>`,
        );
      }

      // Bucket-level operations.
      if (!key) {
        if (request.method === "HEAD") return new Response(null, { status: 200, headers: { "x-amz-bucket-region": "us-east-1" } });
        if (request.method === "PUT") return new Response("", { status: 200 });
        if (request.method === "DELETE") return new Response("", { status: 204 });
        if (request.method === "POST" && url.searchParams.has("delete")) {
          const keys = [...new TextDecoder().decode(body).matchAll(/<Key>(.*?)<\/Key>/g)].map((match) => match[1]!);
          const deleted: string[] = [];
          const errors: string[] = [];
          for (const candidate of keys) {
            if (candidate === "locked") {
              errors.push(`<Error><Key>${xmlEscape(candidate)}</Key><Code>AccessDenied</Code><Message>locked</Message></Error>`);
              continue;
            }
            objects.delete(`${bucket}/${candidate}`);
            deleted.push(`<Deleted><Key>${xmlEscape(candidate)}</Key></Deleted>`);
          }
          return new Response(`<DeleteResult>${deleted.join("")}${errors.join("")}</DeleteResult>`);
        }
        // ListObjectsV2
        const prefix = url.searchParams.get("prefix") ?? "";
        const delimiter = url.searchParams.get("delimiter") ?? "";
        const maxKeys = Number(url.searchParams.get("max-keys") ?? options.pageSize ?? 1000);
        const token = url.searchParams.get("continuation-token") ?? url.searchParams.get("start-after") ?? "";
        const all = [...objects.keys()]
          .filter((path) => path.startsWith(`${bucket}/`))
          .map((path) => path.slice(bucket!.length + 1))
          .filter((candidate) => candidate.startsWith(prefix) && candidate > token)
          .sort();
        const keys: string[] = [];
        const commonPrefixes = new Set<string>();
        for (const candidate of all) {
          if (delimiter) {
            const rest = candidate.slice(prefix.length);
            const index = rest.indexOf(delimiter);
            if (index !== -1) {
              commonPrefixes.add(prefix + rest.slice(0, index + 1));
              continue;
            }
          }
          keys.push(candidate);
        }
        const page = keys.slice(0, maxKeys);
        const truncated = keys.length > page.length;
        const contents = page
          .map((candidate) => {
            const object = objects.get(`${bucket}/${candidate}`)!;
            return `<Contents><Key>${xmlEscape(candidate)}</Key><ETag>${ETAG}</ETag><Size>${object.body.byteLength}</Size><LastModified>${object.lastModified}</LastModified><StorageClass>STANDARD</StorageClass><Owner><ID>owner-1</ID></Owner></Contents>`;
          })
          .join("");
        const prefixes = [...commonPrefixes].map((candidate) => `<CommonPrefixes><Prefix>${xmlEscape(candidate)}</Prefix></CommonPrefixes>`).join("");
        return new Response(
          `<ListBucketResult><Name>${bucket}</Name><Prefix>${xmlEscape(prefix)}</Prefix>${
            delimiter ? `<Delimiter>${xmlEscape(delimiter)}</Delimiter>` : ""
          }<KeyCount>${page.length}</KeyCount><IsTruncated>${truncated}</IsTruncated>${
            truncated ? `<NextContinuationToken>${xmlEscape(page[page.length - 1]!)}</NextContinuationToken>` : ""
          }${contents}${prefixes}</ListBucketResult>`,
        );
      }

      const objectPath = `${bucket}/${key}`;
      const uploadId = url.searchParams.get("uploadId") ?? undefined;

      // Multipart.
      if (request.method === "POST" && url.searchParams.has("uploads")) {
        const id = `upload-${uploads.size + 1}`;
        uploads.set(id, { key: objectPath, parts: new Map() });
        return new Response(`<InitiateMultipartUploadResult><UploadId>${id}</UploadId></InitiateMultipartUploadResult>`);
      }
      if (request.method === "PUT" && uploadId) {
        const upload = uploads.get(uploadId);
        if (!upload) return notFound("NoSuchUpload");
        const partNumber = Number(url.searchParams.get("partNumber"));
        upload.parts.set(partNumber, body);
        return new Response("", { status: 200, headers: { etag: `"part-${partNumber}"` } });
      }
      if (request.method === "POST" && uploadId) {
        const upload = uploads.get(uploadId);
        if (!upload) return notFound("NoSuchUpload");
        const parts = [...upload.parts.entries()].sort((a, b) => a[0] - b[0]).map(([, value]) => value);
        const total = parts.reduce((sum, part) => sum + part.byteLength, 0);
        const combined = new Uint8Array(total);
        let offset = 0;
        for (const part of parts) {
          combined.set(part, offset);
          offset += part.byteLength;
        }
        objects.set(objectPath, {
          body: combined,
          contentType: undefined,
          metadata: {},
          tags: {},
          lastModified: new Date().toISOString(),
        });
        uploads.delete(uploadId);
        return new Response(`<CompleteMultipartUploadResult><ETag>${ETAG}</ETag><Location>fake</Location></CompleteMultipartUploadResult>`);
      }
      if (request.method === "DELETE" && uploadId) {
        uploads.delete(uploadId);
        abortedUploads.push(uploadId);
        return new Response("", { status: 204 });
      }

      // Tagging.
      if (url.searchParams.has("tagging")) {
        if (request.method === "PUT") {
          const object = objects.get(objectPath);
          if (!object) return notFound();
          const tags: Record<string, string> = {};
          for (const match of new TextDecoder().decode(body).matchAll(/<Tag><Key>(.*?)<\/Key><Value>(.*?)<\/Value><\/Tag>/g)) {
            tags[match[1]!] = match[2]!;
          }
          object.tags = tags;
          return new Response("", { status: 200 });
        }
        const object = objects.get(objectPath);
        if (!object) return notFound();
        const tags = Object.entries(object.tags)
          .map(([tagKey, value]) => `<Tag><Key>${xmlEscape(tagKey)}</Key><Value>${xmlEscape(value)}</Value></Tag>`)
          .join("");
        return new Response(`<Tagging><TagSet>${tags}</TagSet></Tagging>`);
      }

      // Copy.
      const copySource = request.headers.get("x-amz-copy-source");
      if (request.method === "PUT" && copySource) {
        const source = decodeURIComponent(copySource.replace(/^\//, ""));
        const existing = objects.get(source);
        if (!existing) return notFound();
        objects.set(objectPath, { ...existing, lastModified: new Date().toISOString() });
        return new Response(`<CopyObjectResult><ETag>${ETAG}</ETag><LastModified>2024-01-01T00:00:00.000Z</LastModified></CopyObjectResult>`);
      }

      // Object CRUD.
      if (request.method === "PUT") {
        const metadata: Record<string, string> = {};
        request.headers.forEach((value, name) => {
          if (name.toLowerCase().startsWith("x-amz-meta-")) metadata[name.slice("x-amz-meta-".length)] = value;
        });
        objects.set(objectPath, {
          body,
          contentType: request.headers.get("content-type") ?? undefined,
          metadata,
          tags: {},
          lastModified: new Date().toISOString(),
        });
        return new Response("", { status: 200, headers: { etag: ETAG, "x-amz-version-id": "v1" } });
      }
      if (request.method === "DELETE") {
        objects.delete(objectPath);
        return new Response("", { status: 204 });
      }

      const object = objects.get(objectPath);
      if (!object) return notFound();

      const headers: Record<string, string> = {
        etag: ETAG,
        "last-modified": object.lastModified,
        "content-length": String(object.body.byteLength),
      };
      if (object.contentType) headers["content-type"] = object.contentType;
      for (const [name, value] of Object.entries(object.metadata)) headers[`x-amz-meta-${name}`] = value;

      if (request.method === "HEAD") return new Response(null, { status: 200, headers });

      const range = request.headers.get("range");
      if (range) {
        const match = /bytes=(\d+)-(\d*)/.exec(range);
        if (match) {
          const start = Number(match[1]);
          const end = match[2] ? Number(match[2]) + 1 : object.body.byteLength;
          return new Response(object.body.subarray(start, end) as unknown as BodyInit, {
            status: 206,
            headers: { ...headers, "content-length": String(end - start), "content-range": `bytes ${start}-${end - 1}/${object.body.byteLength}` },
          });
        }
      }
      return new Response(object.body as unknown as BodyInit, { status: 200, headers });
    },
  });

  return {
    url: `http://127.0.0.1:${server.port}`,
    requests,
    objects,
    uploads,
    abortedUploads,
    stop: () => server.stop(true),
  };
}
