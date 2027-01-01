// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, beforeAll, describe, test } from "bun:test"
import { expect, startTestServer, type TestServer } from "../../testkit/src/index.ts"
import { createHash, createHmac } from "node:crypto"
import {
  Aws4FetchError,
  AwsClient,
  AwsV4Signer,
  canonicalPath,
  canonicalQuery,
  createS3Client,
  parseListObjectsXml,
  parseQuery,
  uriEncode,
} from "@zyraxon-ai/own-aws4fetch"

const CREDS = {
  accessKeyId: "AKIDEXAMPLE",
  secretAccessKey: "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY",
}

describe("canonicalisation", () => {
  test("RFC 3986 encodes reserved characters", () => {
    expect(uriEncode("a b")).toBe("a%20b")
    expect(uriEncode("a/b")).toBe("a%2Fb")
    expect(uriEncode("a/b", false)).toBe("a/b")
    expect(uriEncode("ümlaut")).toBe("%C3%BCmlaut")
    expect(uriEncode("~-._")).toBe("~-._")
    expect(uriEncode("!*'()")).toBe("%21%2A%27%28%29")
  })

  test("normalises paths and sorts query parameters", () => {
    expect(canonicalPath("/a b/c")).toBe("/a%20b/c")
    expect(canonicalPath("/")).toBe("/")
    const pairs = parseQuery("?b=2&a=1&a=0&c")
    expect(canonicalQuery(pairs)).toBe("a=0&a=1&b=2&c=")
  })
})

describe("AwsV4Signer", () => {
  test("reproduces the AWS SigV4 documentation vector (IAM ListUsers)", async () => {
    const signer = await AwsV4Signer.create({
      ...CREDS,
      url: "https://iam.amazonaws.com/?Action=ListUsers&Version=2010-05-08",
      method: "GET",
      service: "iam",
      region: "us-east-1",
      datetime: new Date("2015-08-30T12:36:00Z"),
      headers: { "content-type": "application/x-www-form-urlencoded; charset=utf-8" },
    })
    expect(signer.signature).toBe("5d672d79c15b13162d9279b0855cfba6789a8edb4c82c400e06b5924a6f2b5d7")
    const signed = await signer.sign()
    expect(signed.headers.authorization).toBe(
      "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/iam/aws4_request, " +
        "SignedHeaders=content-type;host;x-amz-date, " +
        "Signature=5d672d79c15b13162d9279b0855cfba6789a8edb4c82c400e06b5924a6f2b5d7",
    )
  })

  test("hashes bodies and includes the session token", async () => {
    const signer = await AwsV4Signer.create({
      ...CREDS,
      sessionToken: "session-token-value",
      url: "https://examplebucket.s3.amazonaws.com/key",
      method: "PUT",
      service: "s3",
      region: "us-east-1",
      body: "hello",
      datetime: new Date("2024-01-02T03:04:05Z"),
    })
    const signed = await signer.sign()
    expect(signed.headers["x-amz-security-token"]).toBe("session-token-value")
    expect(signed.headers["x-amz-content-sha256"]).toBe(createHash("sha256").update("hello").digest("hex"))
    expect(signed.headers.authorization).toContain("SignedHeaders=host;x-amz-content-sha256;x-amz-date;x-amz-security-token")
  })

  test("requires credentials and a valid URL", async () => {
    await expect(AwsV4Signer.create({ ...CREDS, accessKeyId: "", url: "https://x.test" })).rejects.toThrow(Aws4FetchError)
    await expect(AwsV4Signer.create({ ...CREDS, url: "not a url" })).rejects.toThrow(/invalid URL/)
  })

  test("presigns with an independently recomputed signature", async () => {
    const datetime = new Date("2024-06-01T10:00:00Z")
    const url = "https://examplebucket.s3.amazonaws.com/folder/report final.pdf"
    const signer = await AwsV4Signer.create({
      ...CREDS,
      url,
      method: "GET",
      service: "s3",
      region: "eu-west-1",
      datetime,
    })
    const presigned = new URL(await signer.presign(900))
    expect(presigned.searchParams.get("X-Amz-Algorithm")).toBe("AWS4-HMAC-SHA256")
    expect(presigned.searchParams.get("X-Amz-Expires")).toBe("900")
    expect(presigned.searchParams.get("X-Amz-SignedHeaders")).toBe("host")
    expect(presigned.pathname).toBe("/folder/report%20final.pdf")

    const providedSignature = presigned.searchParams.get("X-Amz-Signature")!
    presigned.searchParams.delete("X-Amz-Signature")
    const query = [...presigned.searchParams.entries()]
      .map(([key, value]) => [key, value] as const)
      .sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : 1) : a[0] < b[0] ? -1 : 1))
      .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
      .join("&")
    const canonicalRequest = ["GET", presigned.pathname, query, `host:${presigned.host}\n`, "host", "UNSIGNED-PAYLOAD"].join("\n")
    const scope = "20240601/eu-west-1/s3/aws4_request"
    const stringToSign = [
      "AWS4-HMAC-SHA256",
      "20240601T100000Z",
      scope,
      createHash("sha256").update(canonicalRequest).digest("hex"),
    ].join("\n")
    const hmac = (key: string | Buffer, data: string) => createHmac("sha256", key).update(data).digest()
    const signingKey = hmac(hmac(hmac(hmac(`AWS4${CREDS.secretAccessKey}`, "20240601"), "eu-west-1"), "s3"), "aws4_request")
    const expected = createHmac("sha256", signingKey).update(stringToSign).digest("hex")
    expect(providedSignature).toBe(expected)
  })

  test("rejects out-of-range presign expiries", async () => {
    const signer = await AwsV4Signer.create({ ...CREDS, url: "https://x.test/a", service: "s3" })
    await expect(signer.presign(0)).rejects.toThrow(/between 1 and 604800/)
    await expect(signer.presign(604801)).rejects.toThrow(/between 1 and 604800/)
  })
})

describe("AwsClient against a live HTTP server", () => {
  const seen: { headers: Headers; method: string; url: string; body: string }[] = []
  let attempts = 0
  let server: TestServer
  let base = ""

  beforeAll(async () => {
    server = await startTestServer(async (request) => {
        const url = new URL(request.url)
        const body = request.method === "GET" || request.method === "HEAD" ? "" : await request.text()
        seen.push({ headers: request.headers, method: request.method, url: request.url, body })
        if (url.pathname === "/flaky") {
          attempts++
          if (attempts < 3) return new Response("throttled", { status: 429, headers: { "retry-after": "0" } })
          return new Response("ok")
        }
        if (url.pathname === "/always-500") return new Response("boom", { status: 500 })
        if (url.pathname === "/objects" || url.pathname.startsWith("/objects/")) return handleS3(url, request, body)
        if (url.pathname.startsWith("/bucket")) return handleS3(url, request, body)
      return Response.json({ ok: true, method: request.method })
    })
    base = server.url
  })

  afterAll(async () => {
    await server.close()
  })

  test("signs requests with host, date, payload hash and authorization", async () => {
    const client = new AwsClient({ ...CREDS, service: "s3", region: "us-east-1", retries: 0 })
    const response = await client.fetch(`${base}/objects/hello.txt`, { method: "PUT", body: "content" })
    expect(response.status).toBe(200)
    const last = seen.at(-1)!
    expect(last.headers.get("authorization")).toStartWith(
      "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/",
    )
    expect(last.headers.get("x-amz-date")).toMatch(/^\d{8}T\d{6}Z$/)
    expect(last.headers.get("x-amz-content-sha256")).toBe(createHash("sha256").update("content").digest("hex"))
    expect(last.body).toBe("content")
  })

  test("retries 429 responses and records metrics", async () => {
    attempts = 0
    const retries: number[] = []
    const client = new AwsClient({
      ...CREDS,
      service: "s3",
      retries: 3,
      initRetryMs: 1,
      onRetry: ({ attempt }) => retries.push(attempt),
    })
    const response = await client.fetch(`${base}/flaky`)
    expect(response.status).toBe(200)
    expect(attempts).toBe(3)
    expect(retries).toEqual([0, 1])
    expect(client.metrics.retries).toBe(2)
    expect(client.metrics.failures).toBe(0)
  })

  test("throws a structured error when retries are exhausted", async () => {
    const client = new AwsClient({ ...CREDS, service: "s3", retries: 1, initRetryMs: 1 })
    const response = await client.fetch(`${base}/always-500`)
    expect(response.status).toBe(500)
    await expect(client.fetchOk(`${base}/always-500`)).rejects.toThrow(Aws4FetchError)
    expect(client.metrics.failures).toBe(1)
  })

  test("aborts in-flight requests", async () => {
    const client = new AwsClient({ ...CREDS, service: "s3", retries: 2 })
    const controller = new AbortController()
    controller.abort()
    await expect(client.fetch(`${base}/objects/abort`, { signal: controller.signal })).rejects.toThrow(/aborted/)
  })

  test("presigns without sending", async () => {
    const client = new AwsClient({ ...CREDS, service: "s3", region: "us-east-1" })
    const url = await client.presign(`${base}/objects/report.csv`, { expiresIn: 60 })
    expect(url).toContain("X-Amz-Signature=")
    expect(url).toContain("X-Amz-Expires=60")
    expect(seen.some((entry) => entry.url.includes("report.csv"))).toBe(false)
  })

  test("S3 helpers round-trip objects through a bucket", async () => {
    const s3 = createS3Client({
      ...CREDS,
      bucket: "demo-bucket",
      endpoint: `${base}/bucket`,
      forcePathStyle: true,
      retries: 0,
    })
    await s3.putObject("docs/readme.txt", "hello s3", { contentType: "text/plain", metadata: { owner: "zyraxon" } })
    const object = await s3.getObject("docs/readme.txt")
    expect(new TextDecoder().decode(object.body)).toBe("hello s3")
    expect(object.contentType).toBe("text/plain")

    const head = await s3.headObject("docs/readme.txt")
    expect(head.size).toBe(8)
    expect(head.metadata.owner).toBe("zyraxon")

    await s3.putObject("docs/nested/a.txt", "a")
    const list = await s3.listObjectsV2({ prefix: "docs/", delimiter: "/" })
    expect(list.objects.map((entry) => entry.key)).toContain("docs/readme.txt")
    expect(list.objects.find((entry) => entry.key === "docs/readme.txt")?.size).toBe(8)
    expect(list.isTruncated).toBe(false)

    await s3.deleteObject("docs/readme.txt")
    const after = await s3.listObjectsV2({ prefix: "docs/" })
    expect(after.objects.map((entry) => entry.key)).not.toContain("docs/readme.txt")

    const presigned = await s3.presignGet("docs/nested/a.txt", 120)
    expect(presigned).toContain("X-Amz-Signature=")
  })
})

describe("parseListObjectsXml", () => {
  test("extracts objects, prefixes and truncation", () => {
    const xml = `<?xml version="1.0"?><ListBucketResult>
      <IsTruncated>true</IsTruncated>
      <NextContinuationToken>token-2</NextContinuationToken>
      <Contents><Key>a/1.txt</Key><Size>12</Size><ETag>&quot;abc&quot;</ETag><LastModified>2024-01-01T00:00:00.000Z</LastModified></Contents>
      <Contents><Key>a/2.txt</Key><Size>0</Size></Contents>
      <CommonPrefixes><Prefix>a/sub/</Prefix></CommonPrefixes>
    </ListBucketResult>`
    const result = parseListObjectsXml(xml)
    expect(result.objects).toEqual([
      { key: "a/1.txt", size: 12, etag: '"abc"', lastModified: "2024-01-01T00:00:00.000Z", storageClass: undefined },
      { key: "a/2.txt", size: 0, etag: undefined, lastModified: undefined, storageClass: undefined },
    ])
    expect(result.prefixes).toEqual(["a/sub/"])
    expect(result.isTruncated).toBe(true)
    expect(result.nextContinuationToken).toBe("token-2")
    expect(() => parseListObjectsXml("<Error/>")).toThrow(Aws4FetchError)
  })
})

const store = new Map<string, { body: string; type?: string; metadata: Record<string, string> }>()

async function handleS3(url: URL, request: Request, body: string): Promise<Response> {
  const path = decodeURIComponent(url.pathname.replace(/^\/(bucket|objects)\/?/, ""))
  const key = path.replace(/^demo-bucket\/?/, "")
  if (request.method === "PUT") {
    const metadata: Record<string, string> = {}
    request.headers.forEach((value, name) => {
      if (name.startsWith("x-amz-meta-")) metadata[name.slice(11)] = value
    })
    store.set(key, { body, type: request.headers.get("content-type") ?? undefined, metadata })
    return new Response(null, { status: 200, headers: { etag: '"etag-1"' } })
  }
  if (request.method === "DELETE") {
    store.delete(key)
    return new Response(null, { status: 204 })
  }
  if (request.method === "HEAD") {
    const entry = store.get(key)
    if (!entry) return new Response(null, { status: 404 })
    const headers = new Headers({ "content-length": String(entry.body.length) })
    if (entry.type) headers.set("content-type", entry.type)
    for (const [name, value] of Object.entries(entry.metadata)) headers.set(`x-amz-meta-${name}`, value)
    return new Response(null, { status: 200, headers })
  }
  if (url.searchParams.get("list-type") === "2") {
    const prefix = url.searchParams.get("prefix") ?? ""
    const contents = [...store.entries()]
      .filter(([name]) => name.startsWith(prefix))
      .map(([name, entry]) => `<Contents><Key>${name}</Key><Size>${entry.body.length}</Size></Contents>`)
      .join("")
    return new Response(`<ListBucketResult><IsTruncated>false</IsTruncated>${contents}</ListBucketResult>`, {
      headers: { "content-type": "application/xml" },
    })
  }
  const entry = store.get(key)
  if (!entry) return new Response("missing", { status: 404 })
  return new Response(entry.body, { headers: entry.type ? { "content-type": entry.type } : undefined })
}
