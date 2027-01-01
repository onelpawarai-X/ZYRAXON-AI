// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterEach, describe, expect, test } from "bun:test";
import { AwsServiceError } from "@zyraxon-ai/own-sts";
import { S3Client, encodeS3Key, formatS3Uri, parseS3Uri } from "../src/client";
import { startFakeS3, type FakeS3 } from "./fake-s3";

const credentials = { accessKeyId: "AKIA_S3", secretAccessKey: "s3-secret" };
const clients: S3Client[] = [];
const servers: FakeS3[] = [];

function setup(options: { failFirstRequests?: number; pageSize?: number; maxAttempts?: number } = {}) {
  const fake = startFakeS3(options);
  servers.push(fake);
  const client = new S3Client({
    region: "us-east-1",
    endpoint: fake.url,
    forcePathStyle: true,
    credentials,
    baseDelayMs: 1,
    maxAttempts: options.maxAttempts ?? 3,
  });
  clients.push(client);
  return { fake, client };
}

afterEach(() => {
  for (const server of servers.splice(0)) server.stop();
});

describe("object operations", () => {
  test("putObject sends a signed request with metadata and returns the etag", async () => {
    const { fake, client } = setup();
    const result = await client.putObject({
      bucket: "docs",
      key: "reports/q1.pdf",
      body: "hello world",
      contentType: "application/pdf",
      metadata: { owner: "team-a" },
      cacheControl: "max-age=60",
    });

    const request = fake.requests[0]!;
    expect(request.method).toBe("PUT");
    expect(request.url.pathname).toBe("/docs/reports/q1.pdf");
    expect(request.headers.get("content-type")).toBe("application/pdf");
    expect(request.headers.get("x-amz-meta-owner")).toBe("team-a");
    expect(request.headers.get("cache-control")).toBe("max-age=60");
    expect(request.headers.get("authorization")).toStartWith("AWS4-HMAC-SHA256 Credential=AKIA_S3/");
    expect(new TextDecoder().decode(request.body)).toBe("hello world");
    expect(result).toEqual({ etag: '"d41d8cd98f00b204e9800998ecf8427e"', versionId: "v1", checksumSha256: undefined });
  });

  test("putObject can attach a sha256 checksum header", async () => {
    const { fake, client } = setup();
    await client.putObject({ bucket: "docs", key: "a.txt", body: "abc", checksumSha256: true });
    expect(fake.requests[0]!.headers.get("x-amz-checksum-sha256")).toBe("ungWv48Bz+pBQUDeXa4iI7ADYaOWF3qctBD/YfIAFa0=");
  });

  test("getObject returns the body, content type and metadata", async () => {
    const { client } = setup();
    await client.putObject({ bucket: "docs", key: "a.txt", body: "payload", contentType: "text/plain", metadata: { env: "test" } });
    const object = await client.getObject({ bucket: "docs", key: "a.txt" });
    expect(object.text).toBe("payload");
    expect(object.contentType).toBe("text/plain");
    expect(object.metadata).toEqual({ env: "test" });
    expect(object.contentLength).toBe(7);
    expect(object.lastModified).toBeInstanceOf(Date);
  });

  test("getObject supports ranges and streams", async () => {
    const { client } = setup();
    await client.putObject({ bucket: "docs", key: "a.txt", body: "0123456789" });
    const ranged = await client.getObject({ bucket: "docs", key: "a.txt", range: "bytes=2-5" });
    expect(ranged.text).toBe("2345");

    const streamed = await client.getObjectStream({ bucket: "docs", key: "a.txt" });
    expect(await new Response(streamed.stream).text()).toBe("0123456789");
  });

  test("headObject and objectExists reflect reality", async () => {
    const { client } = setup();
    await client.putObject({ bucket: "docs", key: "a.txt", body: "x" });
    const head = await client.headObject({ bucket: "docs", key: "a.txt" });
    expect(head.contentLength).toBe(1);
    expect(await client.objectExists({ bucket: "docs", key: "a.txt" })).toBe(true);
    expect(await client.objectExists({ bucket: "docs", key: "missing.txt" })).toBe(false);
  });

  test("missing objects surface the service error code", async () => {
    const { client } = setup();
    const error = (await client.getObject({ bucket: "docs", key: "nope" }).catch((e) => e)) as AwsServiceError;
    expect(error).toBeInstanceOf(AwsServiceError);
    expect(error.code).toBe("NoSuchKey");
    expect(error.httpStatus).toBe(404);
  });

  test("deleteObject removes the object", async () => {
    const { client } = setup();
    await client.putObject({ bucket: "docs", key: "a.txt", body: "x" });
    await client.deleteObject({ bucket: "docs", key: "a.txt" });
    expect(await client.objectExists({ bucket: "docs", key: "a.txt" })).toBe(false);
  });

  test("copyObject sets the copy source header and parses the result", async () => {
    const { fake, client } = setup();
    await client.putObject({ bucket: "docs", key: "src.txt", body: "content" });
    const result = await client.copyObject({
      source: { bucket: "docs", key: "src.txt" },
      destination: { bucket: "docs", key: "copy.txt" },
      metadataDirective: "COPY",
    });
    expect(fake.requests.at(-1)!.headers.get("x-amz-copy-source")).toBe("/docs/src.txt");
    expect(result.etag).toBe('"d41d8cd98f00b204e9800998ecf8427e"');
    expect((await client.getObject({ bucket: "docs", key: "copy.txt" })).text).toBe("content");
  });

  test("retries transient failures", async () => {
    const { fake, client } = setup({ failFirstRequests: 1 });
    await client.putObject({ bucket: "docs", key: "a.txt", body: "x" });
    expect(fake.requests).toHaveLength(2);
  });

  test("validates required identifiers", async () => {
    const { client } = setup();
    await expect(client.putObject({ bucket: "", key: "k", body: "x" })).rejects.toThrow(/bucket is required/);
    await expect(client.getObject({ bucket: "b", key: "" })).rejects.toThrow(/key is required/);
  });
});

describe("listing", () => {
  test("lists with prefix and delimiter", async () => {
    const { client } = setup();
    for (const key of ["a.txt", "b.txt", "nested/c.txt"]) {
      await client.putObject({ bucket: "docs", key, body: "x" });
    }
    const page = await client.listObjects({ bucket: "docs", delimiter: "/" });
    expect(page.objects.map((object) => object.key).sort()).toEqual(["a.txt", "b.txt"]);
    expect(page.commonPrefixes).toEqual(["nested/"]);
    expect(page.isTruncated).toBe(false);
    expect(page.keyCount).toBe(2);
  });

  test("paginates through every page and reports truncation", async () => {
    const { client } = setup({ pageSize: 2 });
    for (const key of ["a", "b", "c", "d", "e"]) await client.putObject({ bucket: "docs", key, body: "x" });

    const first = await client.listObjects({ bucket: "docs" });
    expect(first.objects).toHaveLength(2);
    expect(first.isTruncated).toBe(true);
    expect(first.nextContinuationToken).toBe("b");

    const pages: string[][] = [];
    for await (const page of client.listAllObjects({ bucket: "docs" })) pages.push(page.objects.map((object) => object.key));
    expect(pages.flat()).toEqual(["a", "b", "c", "d", "e"]);
    expect(pages).toHaveLength(3);
  });

  test("listAllKeys flattens every object", async () => {
    const { client } = setup();
    for (const key of ["logs/1", "logs/2", "other"]) await client.putObject({ bucket: "docs", key, body: "x" });
    const keys = await client.listAllKeys({ bucket: "docs", prefix: "logs/" });
    expect(keys.map((object) => object.key)).toEqual(["logs/1", "logs/2"]);
    expect(keys[0]!.size).toBe(1);
    expect(keys[0]!.ownerId).toBe("owner-1");
  });

  test("validates maxKeys bounds", async () => {
    const { client } = setup();
    await expect(client.listObjects({ bucket: "docs", maxKeys: 0 })).rejects.toThrow(/maxKeys/);
    await expect(client.listObjects({ bucket: "docs", maxKeys: 5000 })).rejects.toThrow(/maxKeys/);
  });
});

describe("bulk delete", () => {
  test("returns per-key results including failures", async () => {
    const { client } = setup();
    for (const key of ["a", "b", "locked"]) await client.putObject({ bucket: "docs", key, body: "x" });
    const result = await client.deleteObjects("docs", ["a", "b", "locked"]);
    expect(result.deleted.map((entry) => entry.key).sort()).toEqual(["a", "b"]);
    expect(result.errors).toEqual([{ key: "locked", code: "AccessDenied", message: "locked" }]);
  });

  test("rejects oversized batches without a request", async () => {
    const { fake, client } = setup();
    const keys = Array.from({ length: 1001 }, (_, index) => `k${index}`);
    await expect(client.deleteObjects("docs", keys)).rejects.toThrow(/at most 1000/);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("multipart upload", () => {
  test("uploads large bodies in parts and completes them in order", async () => {
    const { fake, client } = setup();
    const body = new Uint8Array(5 * 1024 * 1024 + 10);
    body.fill(7, 0, 5 * 1024 * 1024);
    const progress: number[] = [];

    const result = await client.upload({
      bucket: "docs",
      key: "big.bin",
      body,
      partSize: 5 * 1024 * 1024,
      concurrency: 2,
      contentType: "application/octet-stream",
      onProgress: (event) => progress.push(event.partsCompleted),
    });

    expect(result.parts).toBe(2);
    expect(result.etag).toBe('"d41d8cd98f00b204e9800998ecf8427e"');
    expect(progress.at(-1)).toBe(2);
    const stored = fake.objects.get("docs/big.bin")!;
    expect(stored.body.byteLength).toBe(body.byteLength);
    expect(stored.body[0]).toBe(7);
    expect(stored.body.at(-1)).toBe(0);
  });

  test("falls back to a single PUT for small bodies", async () => {
    const { fake, client } = setup();
    const result = await client.upload({ bucket: "docs", key: "small.txt", body: "tiny", partSize: 5 * 1024 * 1024 });
    expect(result.parts).toBe(1);
    expect(result.uploadId).toBe("");
    expect(fake.uploads.size).toBe(0);
    expect(fake.requests).toHaveLength(1);
  });

  test("aborts the multipart upload when the caller cancels", async () => {
    const { fake, client } = setup();
    const body = new Uint8Array(5 * 1024 * 1024 + 1);
    const controller = new AbortController();

    await expect(
      client.upload({
        bucket: "docs",
        key: "abort.bin",
        body,
        partSize: 5 * 1024 * 1024,
        concurrency: 1,
        signal: controller.signal,
        onProgress: (event) => {
          if (event.partsCompleted === 1) controller.abort(new Error("cancelled"));
        },
      }),
    ).rejects.toThrow(/cancelled/);

    expect(fake.abortedUploads).toHaveLength(1);
    expect(fake.objects.has("docs/abort.bin")).toBe(false);
  });

  test("rejects invalid part sizes and empty bodies", async () => {
    const { client } = setup();
    await expect(
      client.upload({ bucket: "docs", key: "x", body: new Uint8Array(10), partSize: 1024 }),
    ).rejects.toThrow(/at least/);
    await expect(client.upload({ bucket: "docs", key: "x", body: new Uint8Array(0) })).rejects.toThrow(/empty body/);
  });
});

describe("tagging", () => {
  test("round-trips object tags", async () => {
    const { client } = setup();
    await client.putObject({ bucket: "docs", key: "a.txt", body: "x" });
    await client.putObjectTagging({ bucket: "docs", key: "a.txt", tags: { team: "core", tier: "gold" } });
    expect(await client.getObjectTagging({ bucket: "docs", key: "a.txt" })).toEqual({ tags: { team: "core", tier: "gold" } });
  });
});

describe("buckets", () => {
  test("lists, creates and checks buckets", async () => {
    const { client } = setup();
    const buckets = await client.listBuckets();
    expect(buckets[0]!.name).toBe("alpha");
    expect(buckets[0]!.creationDate).toBeInstanceOf(Date);
    await client.createBucket("new-bucket", { region: "eu-west-1" });
    expect(await client.headBucket("new-bucket")).toEqual({ region: "us-east-1" });
    await client.deleteBucket("new-bucket");
  });

  test("createBucket omits the location constraint in us-east-1", async () => {
    const { fake, client } = setup();
    await client.createBucket("standard");
    expect(fake.requests.at(-1)!.body.byteLength).toBe(0);
    await client.createBucket("regional", { region: "eu-west-1" });
    expect(new TextDecoder().decode(fake.requests.at(-1)!.body)).toContain("<LocationConstraint>eu-west-1</LocationConstraint>");
  });
});

describe("presigning", () => {
  test("presignGetUrl produces a signed URL", async () => {
    const { client } = setup();
    const url = new URL(client.presignGetUrl({ bucket: "docs", key: "report one.pdf", expiresIn: 60 }));
    expect(url.pathname).toBe("/docs/report%20one.pdf");
    expect(url.searchParams.get("X-Amz-Expires")).toBe("60");
    expect(url.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
  });

  test("presignPutUrl signs caller-specified headers", async () => {
    const { client } = setup();
    const url = new URL(client.presignPutUrl({ bucket: "docs", key: "k", contentType: "text/plain", metadata: { a: "b" } }));
    expect(url.searchParams.get("X-Amz-SignedHeaders")).toBe("content-type;host;x-amz-meta-a");
  });

  test("presigning with a provider-based credential source fails clearly", () => {
    const client = new S3Client({ region: "us-east-1", credentials: async () => credentials });
    expect(() => client.presignGetUrl({ bucket: "docs", key: "k" })).toThrow(/static credentials/);
  });
});

describe("helpers", () => {
  test("parseS3Uri and formatS3Uri round-trip", () => {
    expect(parseS3Uri("s3://bucket/folder/key%20one.txt")).toEqual({ bucket: "bucket", key: "folder/key one.txt" });
    expect(formatS3Uri("bucket", "folder/key.txt")).toBe("s3://bucket/folder/key.txt");
    expect(() => parseS3Uri("https://bucket/key")).toThrow(/invalid S3 URI/);
  });

  test("encodeS3Key keeps separators but escapes segments", () => {
    expect(encodeS3Key("a b/c+d.txt")).toBe("a%20b/c%2Bd.txt");
  });
});
