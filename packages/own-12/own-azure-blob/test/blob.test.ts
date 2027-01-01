// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import {
  BlobServiceClient,
  BlobStorageError,
  BlobValidationError,
  StorageSharedKeyCredential,
  generateAccountSas,
  generateBlobSasUrl,
  generateContainerSas,
} from "../src/client";

const ACCOUNT = "zyraxonstore";
const ACCOUNT_KEY = Buffer.from("0123456789abcdef0123456789abcdef").toString("base64");
const servers: Array<ReturnType<typeof Bun.serve>> = [];
afterAll(() => {
  for (const server of servers) server.stop(true);
});

interface Recorded {
  method: string;
  url: URL;
  headers: Headers;
  body: Uint8Array;
}

interface StoredBlob {
  body: Uint8Array;
  contentType: string | undefined;
  metadata: Record<string, string>;
  tags: Record<string, string>;
  lastModified: string;
}

function startFakeAzure(options: { pageSize?: number; failFirstRequests?: number } = {}) {
  const containers = new Map<string, Map<string, StoredBlob>>();
  const blocks = new Map<string, Map<string, Uint8Array>>();
  const requests: Recorded[] = [];
  const pageSize = options.pageSize ?? 2;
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

      const segments = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
      const containerName = segments[0];
      const blobName = segments.slice(1).join("/");
      const comp = url.searchParams.get("comp");
      const notFound = (code: string) =>
        new Response(`<Error><Code>${code}</Code><Message>missing</Message></Error>`, {
          status: 404,
          headers: { "x-ms-error-code": code, "x-ms-request-id": "req-404" },
        });

      if (!containerName) return new Response("", { status: 400 });
      const container = containers.get(containerName);

      if (!blobName) {
        if (request.method === "PUT" && comp === "metadata") {
          if (!container) return notFound("ContainerNotFound");
          return new Response("", { status: 200, headers: { etag: '"c1"' } });
        }
        if (request.method === "PUT") {
          containers.set(containerName, containers.get(containerName) ?? new Map());
          return new Response("", { status: 201, headers: { "x-ms-request-id": "req-create" } });
        }
        if (request.method === "DELETE") {
          containers.delete(containerName);
          return new Response("", { status: 202 });
        }
        if (request.method === "HEAD") {
          if (!container) return notFound("ContainerNotFound");
          return new Response(null, { status: 200, headers: { etag: '"c1"', "last-modified": new Date().toUTCString(), "x-ms-meta-owner": "team" } });
        }
        if (request.method === "GET" && comp === "list") {
          if (!container) return notFound("ContainerNotFound");
          const prefix = url.searchParams.get("prefix") ?? "";
          const marker = url.searchParams.get("marker") ?? "";
          const names = [...container.keys()].filter((name) => name.startsWith(prefix)).sort();
          const start = marker ? names.indexOf(marker) + 1 : 0;
          const page = names.slice(start, start + pageSize);
          const next = start + pageSize < names.length ? page[page.length - 1] : "";
          const blobs = page
            .map((name) => {
              const blob = container.get(name)!;
              return `<Blob><Name>${name}</Name><Properties><Last-Modified>${blob.lastModified}</Last-Modified><Etag>"b1"</Etag><Content-Length>${blob.body.byteLength}</Content-Length><Content-Type>${blob.contentType ?? "application/octet-stream"}</Content-Type><BlobType>BlockBlob</BlobType></Properties><Metadata>${Object.entries(
                blob.metadata,
              )
                .map(([key, value]) => `<${key}>${value}</${key}>`)
                .join("")}</Metadata></Blob>`;
            })
            .join("");
          return new Response(
            `<EnumerationResults><Blobs>${blobs}</Blobs><NextMarker>${next}</NextMarker></EnumerationResults>`,
            { headers: { "x-ms-request-id": "req-list" } },
          );
        }
        return new Response("", { status: 405 });
      }

      const key = `${containerName}/${blobName}`;
      const store = containers.get(containerName) ?? new Map<string, StoredBlob>();

      if (request.method === "PUT" && comp === "block") {
        const blockId = url.searchParams.get("blockid")!;
        const pending = blocks.get(key) ?? new Map<string, Uint8Array>();
        pending.set(blockId, body);
        blocks.set(key, pending);
        return new Response("", { status: 201 });
      }
      if (request.method === "PUT" && comp === "blocklist") {
        const pending = blocks.get(key) ?? new Map();
        const order = [...new TextDecoder().decode(body).matchAll(/<Latest>(.*?)<\/Latest>/g)].map((match) => match[1]!);
        const parts = order.map((id) => pending.get(id)!);
        const total = parts.reduce((sum, part) => sum + part.byteLength, 0);
        const combined = new Uint8Array(total);
        let offset = 0;
        for (const part of parts) {
          combined.set(part, offset);
          offset += part.byteLength;
        }
        containers.set(containerName, store);
        store.set(blobName, { body: combined, contentType: undefined, metadata: {}, tags: {}, lastModified: new Date().toISOString() });
        blocks.delete(key);
        return new Response("", { status: 201, headers: { etag: '"b2"', "x-ms-request-id": "req-blocklist" } });
      }
      if (request.method === "PUT" && comp === "metadata") {
        const blob = store.get(blobName);
        if (!blob) return notFound("BlobNotFound");
        for (const [name, value] of request.headers) if (name.startsWith("x-ms-meta-")) blob.metadata[name.slice(10)] = value;
        return new Response("", { status: 200, headers: { etag: '"b3"' } });
      }
      if (request.method === "PUT" && comp === "properties") {
        const blob = store.get(blobName);
        if (!blob) return notFound("BlobNotFound");
        blob.contentType = request.headers.get("x-ms-blob-content-type") ?? blob.contentType;
        return new Response("", { status: 200, headers: { etag: '"b4"' } });
      }
      if (request.method === "PUT" && comp === "tags") {
        const blob = store.get(blobName);
        if (!blob) return notFound("BlobNotFound");
        const tags: Record<string, string> = {};
        for (const match of new TextDecoder().decode(body).matchAll(/<Tag><Key>(.*?)<\/Key><Value>(.*?)<\/Value><\/Tag>/g)) {
          tags[match[1]!] = match[2]!;
        }
        blob.tags = tags;
        return new Response("", { status: 204 });
      }
      if (request.method === "GET" && comp === "tags") {
        const blob = store.get(blobName);
        if (!blob) return notFound("BlobNotFound");
        return new Response(
          `<Tags><TagSet>${Object.entries(blob.tags)
            .map(([tagKey, value]) => `<Tag><Key>${tagKey}</Key><Value>${value}</Value></Tag>`)
            .join("")}</TagSet></Tags>`,
        );
      }
      if (request.method === "PUT" && request.headers.get("x-ms-copy-source")) {
        const source = decodeURIComponent(request.headers.get("x-ms-copy-source")!.replace(/^https?:\/\/[^/]+\//, ""));
        const [sourceContainer, ...rest] = source.split("/");
        const sourceBlob = containers.get(sourceContainer!)?.get(rest.join("/"));
        if (!sourceBlob) return notFound("BlobNotFound");
        containers.set(containerName, store);
        store.set(blobName, { ...sourceBlob, lastModified: new Date().toISOString() });
        return new Response("", { status: 202, headers: { etag: '"b5"', "x-ms-copy-id": "copy-1" } });
      }
      if (request.method === "PUT") {
        const metadata: Record<string, string> = {};
        for (const [name, value] of request.headers) if (name.startsWith("x-ms-meta-")) metadata[name.slice(10)] = value;
        containers.set(containerName, store);
        store.set(blobName, {
          body,
          contentType: request.headers.get("x-ms-blob-content-type") ?? request.headers.get("content-type") ?? undefined,
          metadata,
          tags: {},
          lastModified: new Date().toISOString(),
        });
        return new Response("", { status: 201, headers: { etag: '"b1"', "last-modified": new Date().toUTCString(), "x-ms-request-id": "req-put" } });
      }
      if (request.method === "DELETE") {
        store.delete(blobName);
        return new Response("", { status: 202 });
      }

      const blob = store.get(blobName);
      if (!blob) return notFound("BlobNotFound");
      const headers: Record<string, string> = {
        etag: '"b1"',
        "last-modified": blob.lastModified,
        "content-length": String(blob.body.byteLength),
        "x-ms-request-id": "req-get",
        "x-ms-blob-type": "BlockBlob",
      };
      if (blob.contentType) headers["content-type"] = blob.contentType;
      for (const [name, value] of Object.entries(blob.metadata)) headers[`x-ms-meta-${name}`] = value;
      if (request.method === "HEAD") return new Response(null, { status: 200, headers });

      const range = request.headers.get("x-ms-range");
      if (range) {
        const match = /bytes=(\d+)-(\d*)/.exec(range);
        if (match) {
          const start = Number(match[1]);
          const end = match[2] ? Number(match[2]) + 1 : blob.body.byteLength;
          return new Response(blob.body.subarray(start, end) as unknown as BodyInit, { status: 206, headers: { ...headers, "content-length": String(end - start) } });
        }
      }
      return new Response(blob.body as unknown as BodyInit, { status: 200, headers });
    },
  });
  servers.push(server);

  const client = new BlobServiceClient({
    accountName: ACCOUNT,
    accountKey: ACCOUNT_KEY,
    endpoint: `http://127.0.0.1:${server.port}`,
    baseDelayMs: 1,
    random: () => 0,
  });
  return { client, requests, containers, server };
}

/** Rebuilds the Shared Key string-to-sign independently of the client code. */
function expectedStringToSign(request: Recorded, account: string): string {
  const header = (name: string) => request.headers.get(name) ?? "";
  const canonicalizedHeaders = [...request.headers.entries()]
    .filter(([name]) => name.toLowerCase().startsWith("x-ms-"))
    .map(([name, value]) => [name.toLowerCase(), value.trim().replace(/\s+/g, " ")] as const)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([name, value]) => `${name}:${value}\n`)
    .join("");
  const resource = `/${account}${request.url.pathname}`;
  const query = [...request.url.searchParams.entries()]
    .filter(([key]) => key !== "sig")
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([key, value]) => `\n${key.toLowerCase()}:${value}`)
    .join("");
  return [
    request.method,
    header("content-encoding"),
    header("content-language"),
    header("content-length") === "0" ? "" : header("content-length"),
    header("content-md5"),
    header("content-type"),
    "",
    header("if-modified-since"),
    header("if-match"),
    header("if-none-match"),
    header("if-unmodified-since"),
    header("range"),
    canonicalizedHeaders + resource + query,
  ].join("\n");
}

describe("Shared Key signing", () => {
  test("canonicalises headers, resource and query the documented way", () => {
    const credential = new StorageSharedKeyCredential(ACCOUNT, ACCOUNT_KEY);
    const stringToSign = credential.stringToSign({
      method: "put",
      headers: {
        "Content-Length": "0",
        "Content-Type": "application/octet-stream",
        "x-ms-date": "Mon, 01 Jan 2024 00:00:00 GMT",
        "x-ms-version": "2023-11-03",
        "x-ms-meta-Owner": "  team   a  ",
      },
      containerName: "docs",
      blobName: "a.txt",
      query: { restype: "container", comp: "metadata" },
    });
    expect(stringToSign).toBe(
      [
        "PUT",
        "",
        "",
        "",
        "",
        "application/octet-stream",
        "",
        "",
        "",
        "",
        "",
        "",
        "x-ms-date:Mon, 01 Jan 2024 00:00:00 GMT\nx-ms-meta-owner:team a\nx-ms-version:2023-11-03\n/zyraxonstore/docs/a.txt\ncomp:metadata\nrestype:container",
      ].join("\n"),
    );
  });

  test("signed requests carry an Authorization header the service can recompute", async () => {
    const { client, requests } = startFakeAzure();
    await client.getBlobClient("docs", "a.txt").upload("payload", { contentType: "text/plain", metadata: { owner: "team" } });

    const request = requests[0]!;
    const authorization = request.headers.get("authorization")!;
    expect(authorization).toStartWith(`SharedKey ${ACCOUNT}:`);
    const signature = authorization.split(":")[1]!;
    const expected = createHmac("sha256", Buffer.from(ACCOUNT_KEY, "base64"))
      .update(expectedStringToSign(request, ACCOUNT))
      .digest("base64");
    expect(signature).toBe(expected);
    expect(request.headers.get("x-ms-version")).toBe("2023-11-03");
  });
});

describe("blob operations", () => {
  test("upload, download and head round-trip with metadata", async () => {
    const { client } = startFakeAzure();
    const blob = client.getBlobClient("docs", "a.txt");
    const upload = await blob.upload("hello azure", { contentType: "text/plain", metadata: { owner: "team" } });
    expect(upload.blocks).toBe(1);
    expect(upload.contentLength).toBe(11);

    const download = await blob.download();
    expect(download.text).toBe("hello azure");
    expect(download.contentType).toBe("text/plain");
    expect(download.metadata).toEqual({ owner: "team" });

    const properties = await blob.getProperties();
    expect(properties.contentLength).toBe(11);
    expect(properties.blobType).toBe("BlockBlob");
    expect(await blob.exists()).toBe(true);
    expect(await client.getBlobClient("docs", "missing.txt").exists()).toBe(false);
  });

  test("supports ranged and streaming downloads", async () => {
    const { client } = startFakeAzure();
    const blob = client.getBlobClient("docs", "a.txt");
    await blob.upload("0123456789");
    expect((await blob.download({ rangeStart: 3, rangeEnd: 5 })).text).toBe("345");
    const streamed = await blob.downloadStream();
    expect(await new Response(streamed.stream).text()).toBe("0123456789");
  });

  test("stages large bodies as ordered blocks", async () => {
    const { client, requests } = startFakeAzure();
    const blob = client.getBlobClient("docs", "big.bin");
    const body = new Uint8Array(10);
    for (let index = 0; index < body.length; index++) body[index] = index;
    const result = await blob.upload(body, { blockSize: 4 });
    expect(result.blocks).toBe(3);
    expect(requests.filter((request) => request.url.searchParams.get("comp") === "block")).toHaveLength(3);
    const stored = await blob.download();
    expect([...stored.body]).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  test("metadata, headers, tags and copy", async () => {
    const { client } = startFakeAzure();
    const blob = client.getBlobClient("docs", "a.txt");
    await blob.upload("v1");
    await blob.setMetadata({ env: "prod" });
    await blob.setHttpHeaders({ contentType: "text/markdown" });
    await blob.setTags({ tier: "gold" });
    expect(await blob.getTags()).toEqual({ tier: "gold" });

    const copied = client.getBlobClient("docs", "copy.txt");
    await copied.copyFromUrl(`https://${ACCOUNT}.blob.core.windows.net/docs/a.txt`);
    expect((await copied.download()).text).toBe("v1");

    await blob.delete();
    expect(await blob.exists()).toBe(false);
  });

  test("missing blobs surface the Azure error code", async () => {
    const { client } = startFakeAzure();
    const error = (await client.getBlobClient("docs", "nope").download().catch((e) => e)) as BlobStorageError;
    expect(error).toBeInstanceOf(BlobStorageError);
    expect(error.code).toBe("BlobNotFound");
    expect(error.status).toBe(404);
    expect(error.requestId).toBe("req-404");
  });

  test("retries transient failures", async () => {
    const { client, requests } = startFakeAzure({ failFirstRequests: 1 });
    await client.getBlobClient("docs", "a.txt").upload("x");
    expect(requests).toHaveLength(2);
  });

  test("validates required configuration", () => {
    expect(() => new BlobServiceClient({ accountName: "" })).toThrow(BlobValidationError);
    expect(() => new BlobServiceClient({ accountName: "a" })).toThrow(/accountKey or sasToken/);
    expect(() => new BlobServiceClient({ accountName: "a", accountKey: ACCOUNT_KEY }).getBlobClient("c", "")).toThrow(/blobName/);
  });
});

describe("containers", () => {
  test("create, inspect, list with markers and delete", async () => {
    const { client } = startFakeAzure({ pageSize: 2 });
    const container = client.getContainerClient("docs");
    await container.create({ metadata: { owner: "team" } });
    expect(await container.exists()).toBe(true);

    for (const name of ["a.txt", "b.txt", "c.txt", "nested/d.txt"]) {
      await container.uploadBlob(name, name);
    }

    const properties = await container.getProperties();
    expect(properties.metadata).toEqual({ owner: "team" });

    const pages: string[][] = [];
    for await (const page of container.iterateBlobs()) pages.push(page.items.map((item) => item.name));
    expect(pages.flat()).toEqual(["a.txt", "b.txt", "c.txt", "nested/d.txt"]);
    expect(pages).toHaveLength(2);

    const all = await container.listAllBlobs({ prefix: "nested/" });
    expect(all.map((item) => item.name)).toEqual(["nested/d.txt"]);
    expect(all[0]!.contentLength).toBe("nested/d.txt".length);

    await container.setMetadata({ owner: "platform" });
    await container.delete();
    expect(await container.exists()).toBe(false);
  });

  test("lists containers", async () => {
    const server = Bun.serve({
      port: 0,
      fetch: () =>
        new Response(
          `<EnumerationResults><Containers><Container><Name>docs</Name><Metadata><owner>team</owner></Metadata></Container></Containers><NextMarker></NextMarker></EnumerationResults>`,
        ),
    });
    servers.push(server);
    const client = new BlobServiceClient({ accountName: ACCOUNT, accountKey: ACCOUNT_KEY, endpoint: `http://127.0.0.1:${server.port}` });
    expect(await client.listContainers({ includeMetadata: true })).toEqual({
      containers: [{ name: "docs", metadata: { owner: "team" } }],
      marker: undefined,
    });
  });
});

describe("SAS generation", () => {
  test("account SAS carries the documented parameters and signature", () => {
    const sas = new URLSearchParams(
      generateAccountSas({
        accountName: ACCOUNT,
        accountKey: ACCOUNT_KEY,
        services: "b",
        resourceTypes: "sco",
        permissions: "rwdlacup",
        startsOn: new Date("2030-01-01T00:00:00Z"),
        expiresOn: new Date("2030-01-02T00:00:00Z"),
        protocol: "https",
      }),
    );
    expect(sas.get("ss")).toBe("b");
    expect(sas.get("srt")).toBe("sco");
    expect(sas.get("sp")).toBe("rwdlacup");
    expect(sas.get("st")).toBe("2030-01-01T00:00:00Z");
    expect(sas.get("se")).toBe("2030-01-02T00:00:00Z");
    expect(sas.get("spr")).toBe("https");
    const expected = createHmac("sha256", Buffer.from(ACCOUNT_KEY, "base64"))
      .update(
        [
          ACCOUNT,
          "rwdlacup",
          "b",
          "sco",
          "2030-01-01T00:00:00Z",
          "2030-01-02T00:00:00Z",
          "",
          "https",
          "2023-11-03",
          "",
        ].join("\n"),
      )
      .digest("base64");
    expect(sas.get("sig")).toBe(expected);
  });

  test("blob and container SAS differ by resource type", () => {
    const blobSas = new URLSearchParams(
      generateBlobSasUrl({
        accountName: ACCOUNT,
        accountKey: ACCOUNT_KEY,
        containerName: "docs",
        blobName: "a.txt",
        permissions: "r",
        expiresOn: new Date("2030-01-01T00:00:00Z"),
        contentType: "text/plain",
      }),
    );
    expect(blobSas.get("sr")).toBe("b");
    expect(blobSas.get("rsct")).toBe("text/plain");
    expect(blobSas.get("sig")).toMatch(/^[A-Za-z0-9+/=]+$/);

    const containerSas = new URLSearchParams(
      generateContainerSas({ accountName: ACCOUNT, accountKey: ACCOUNT_KEY, containerName: "docs", permissions: "rl", expiresOn: new Date("2030-01-01T00:00:00Z") }),
    );
    expect(containerSas.get("sr")).toBe("c");
    expect(containerSas.get("sig")).not.toBe(blobSas.get("sig"));
  });

  test("blob client builds a SAS URL with its own coordinates", () => {
    const { client } = startFakeAzure();
    const url = new URL(client.getBlobClient("docs", "a.txt").generateSasUrl({ permissions: "r", expiresOn: new Date("2030-01-01T00:00:00Z"), accountKey: ACCOUNT_KEY }));
    expect(url.pathname).toBe("/docs/a.txt");
    expect(url.searchParams.get("sr")).toBe("b");
    expect(() => generateBlobSasUrl({ accountName: ACCOUNT, containerName: "docs", permissions: "r", expiresOn: new Date() })).toThrow(/accountKey/);
  });

  test("SAS-authenticated clients send the SAS and no Shared Key header", async () => {
    const { requests, server } = startFakeAzure();
    const sasClient = new BlobServiceClient({
      accountName: ACCOUNT,
      sasToken: "sv=2023-11-03&sig=abc123",
      endpoint: `http://127.0.0.1:${server.port}`,
    });
    await sasClient.getContainerClient("docs").create();
    const request = requests.at(-1)!;
    expect(request.headers.get("authorization")).toBeNull();
    expect(request.url.searchParams.get("sig")).toBe("abc123");
  });
});
