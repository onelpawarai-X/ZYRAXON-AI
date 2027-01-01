// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test";
import { AwsHttpClient, paginate, paginateAll, parseServiceErrorBody, resolveEndpoint } from "../src/http";
import { AwsServiceError, AwsTimeoutError } from "../src/errors";
import { Metrics } from "../src/metrics";

const credentials = { accessKeyId: "AKIA_TEST", secretAccessKey: "secret" };

interface Call {
  url: string;
  headers: Headers;
  method: string;
  body: string;
}

/** Real HTTP server used by every test in this file; no fetch mocking. */
function startServer(handler: (call: Call, attempt: number) => Response | Promise<Response>) {
  let attempts = 0;
  const calls: Call[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      attempts += 1;
      const call: Call = {
        url: request.url,
        headers: request.headers,
        method: request.method,
        body: request.method === "GET" || request.method === "HEAD" ? "" : await request.text(),
      };
      calls.push(call);
      return handler(call, attempts);
    },
  });
  return { server, calls, url: `http://127.0.0.1:${server.port}`, attempts: () => attempts };
}

const servers: Array<ReturnType<typeof Bun.serve>> = [];
afterAll(() => {
  for (const server of servers) server.stop(true);
});

describe("AwsHttpClient", () => {
  test("signs requests and retries 5xx responses", async () => {
    const { server, calls, url } = startServer((_call, attempt) => {
      if (attempt < 3) return new Response("<Error><Code>InternalError</Code><Message>boom</Message></Error>", { status: 500 });
      return new Response("<Ok><Value>done</Value></Ok>", { status: 200 });
    });
    servers.push(server);

    const client = new AwsHttpClient({
      region: "us-east-1",
      service: "s3",
      endpoint: url,
      credentials,
      baseDelayMs: 1,
      random: () => 0,
    });
    const response = await client.request({ path: "/bucket/key", operation: "s3:GetObject" });

    expect(response.status).toBe(200);
    expect(response.attempts).toBe(3);
    expect(calls).toHaveLength(3);
    expect(calls[0]!.headers.get("authorization")).toStartWith(
      "AWS4-HMAC-SHA256 Credential=AKIA_TEST/",
    );
    expect(calls[0]!.headers.get("x-amz-content-sha256")).toHaveLength(64);
    expect(client.metrics.get("s3.requests")).toBe(3);
    expect(client.metrics.get("s3.retries")).toBe(2);
    expect(client.metrics.get("s3.success")).toBe(1);
  });

  test("does not retry client errors and maps XML error details", async () => {
    const { server, url } = startServer(
      () =>
        new Response("<Error><Code>NoSuchKey</Code><Message>The key does not exist</Message><RequestId>req-1</RequestId></Error>", {
          status: 404,
          headers: { "x-amz-request-id": "req-1" },
        }),
    );
    servers.push(server);
    const client = new AwsHttpClient({ region: "us-east-1", service: "s3", endpoint: url, credentials, baseDelayMs: 1 });

    const error = (await client.request({ path: "/k" }).catch((e) => e)) as AwsServiceError;
    expect(error).toBeInstanceOf(AwsServiceError);
    expect(error.code).toBe("NoSuchKey");
    expect(error.httpStatus).toBe(404);
    expect(error.requestId).toBe("req-1");
    expect(error.retryable).toBe(false);
    expect(client.metrics.get("s3.errors")).toBe(1);
  });

  test("maps JSON error envelopes and normalises namespaced codes", async () => {
    const { server, url } = startServer(
      () =>
        new Response(
          JSON.stringify({ __type: "com.amazonaws.athena#InvalidRequestException", message: "bad sql" }),
          { status: 400, headers: { "content-type": "application/x-amz-json-1.1" } },
        ),
    );
    servers.push(server);
    const client = new AwsHttpClient({ region: "us-east-1", service: "athena", endpoint: url, credentials });
    const error = (await client.request({ path: "/", method: "POST", body: "{}" }).catch((e) => e)) as AwsServiceError;
    expect(error.code).toBe("InvalidRequestException");
    expect(error.message).toBe("bad sql");
  });

  test("honours Retry-After on throttling responses", async () => {
    const delays: number[] = [];
    const { server, url } = startServer((_call, attempt) =>
      attempt === 1
        ? new Response("<Error><Code>SlowDown</Code><Message>slow</Message></Error>", {
            status: 503,
            headers: { "retry-after": "0" },
          })
        : new Response("ok", { status: 200 }),
    );
    servers.push(server);
    const client = new AwsHttpClient({
      region: "us-east-1",
      service: "s3",
      endpoint: url,
      credentials,
      baseDelayMs: 1,
      maxDelayMs: 10,
      random: () => 0,
      onRetry: (info) => delays.push(info.delayMs),
    });
    await client.request({ path: "/" });
    expect(delays).toHaveLength(1);
    expect(delays[0]).toBe(0);
  });

  test("retries throttling codes returned with HTTP 400", async () => {
    const { server, url } = startServer((_call, attempt) =>
      attempt === 1
        ? new Response("<Error><Code>Throttling</Code><Message>slow down</Message></Error>", { status: 400 })
        : new Response("ok", { status: 200 }),
    );
    servers.push(server);
    const client = new AwsHttpClient({ region: "us-east-1", service: "firehose", endpoint: url, credentials, baseDelayMs: 1, random: () => 0 });
    const response = await client.request({ path: "/", method: "POST", body: "{}" });
    expect(response.status).toBe(200);
    expect(response.attempts).toBe(2);
  });

  test("raises a timeout error and stops retrying when the budget is exhausted", async () => {
    const { server, url } = startServer(async () => {
      await Bun.sleep(150);
      return new Response("late", { status: 200 });
    });
    servers.push(server);
    const client = new AwsHttpClient({
      region: "us-east-1",
      service: "s3",
      endpoint: url,
      credentials,
      requestTimeoutMs: 20,
      maxAttempts: 1,
    });
    const error = (await client.request({ path: "/" }).catch((e) => e)) as AwsTimeoutError;
    expect(error).toBeInstanceOf(AwsTimeoutError);
    expect(error.retryable).toBe(true);
    expect(client.metrics.get("s3.transport_errors")).toBe(1);
  });

  test("retries transport failures against a closed port and reports the aggregate", async () => {
    const client = new AwsHttpClient({
      region: "us-east-1",
      service: "s3",
      endpoint: "http://127.0.0.1:1",
      credentials,
      maxAttempts: 2,
      baseDelayMs: 1,
      random: () => 0,
    });
    await expect(client.request({ path: "/" })).rejects.toThrow();
    expect(client.metrics.get("s3.transport_errors")).toBe(2);
  });

  test("supports unsigned requests for public endpoints", async () => {
    const { server, calls, url } = startServer(() => new Response("ok", { status: 200 }));
    servers.push(server);
    const client = new AwsHttpClient({ region: "us-east-1", service: "s3", endpoint: url, credentials, signRequests: false });
    await client.request({ path: "/public.txt" });
    expect(calls[0]!.headers.get("authorization")).toBeNull();
  });

  test("streams responses without buffering", async () => {
    const { server, url } = startServer(() => new Response("chunk-1-chunk-2", { status: 200 }));
    servers.push(server);
    const client = new AwsHttpClient({ region: "us-east-1", service: "s3", endpoint: url, credentials });
    const response = await client.request({ path: "/big", responseType: "stream" });
    expect(response.stream).toBeDefined();
    expect(await new Response(response.stream).text()).toBe("chunk-1-chunk-2");
  });

  test("parses JSON responses and reports invalid payloads", async () => {
    const { server, url } = startServer((call) =>
      call.url.endsWith("/good")
        ? Response.json({ QueryExecutionId: "abc" })
        : new Response("not json", { status: 200 }),
    );
    servers.push(server);
    const client = new AwsHttpClient({ region: "us-east-1", service: "athena", endpoint: url, credentials });
    expect(await client.requestJson<{ QueryExecutionId: string }>({ path: "/good", method: "POST", body: "{}" })).toEqual({
      QueryExecutionId: "abc",
    });
    await expect(client.requestJson({ path: "/bad", method: "POST", body: "{}" })).rejects.toThrow(/invalid JSON/);
  });

  test("parses XML responses into plain data", async () => {
    const { server, url } = startServer(() => new Response("<R><A>1</A></R>", { status: 200 }));
    servers.push(server);
    const client = new AwsHttpClient({ region: "us-east-1", service: "s3", endpoint: url, credentials });
    expect(await client.requestXml<{ A: string }>({ path: "/" })).toEqual({ A: "1" });
  });

  test("builds URLs with repeated query parameters", () => {
    const client = new AwsHttpClient({ region: "us-east-1", service: "s3", endpoint: "https://s3.example.com", credentials });
    const url = new URL(
      client.buildUrl({ path: "/b", query: { "x-id": "GetObject", partNumber: 2, tags: ["a", "b"] } }),
    );
    expect(url.pathname).toBe("/b");
    expect(url.searchParams.getAll("tags")).toEqual(["a", "b"]);
    expect(url.searchParams.get("partNumber")).toBe("2");
  });
});

describe("endpoint resolution", () => {
  test("uses the regional default", () => {
    expect(resolveEndpoint({ service: "s3", region: "eu-west-1", env: {} })).toBe("https://s3.eu-west-1.amazonaws.com");
  });

  test("prefers service-specific then global endpoint overrides", () => {
    expect(resolveEndpoint({ service: "s3", region: "eu-west-1", env: { AWS_ENDPOINT_URL: "http://localhost:9000/" } })).toBe(
      "http://localhost:9000",
    );
    expect(
      resolveEndpoint({
        service: "athena",
        region: "eu-west-1",
        env: { AWS_ENDPOINT_URL: "http://localhost:9000", AWS_ENDPOINT_URL_ATHENA: "http://athena.local" },
      }),
    ).toBe("http://athena.local");
  });
});

describe("parseServiceErrorBody", () => {
  test("reads request ids from headers when the body has none", () => {
    const parsed = parseServiceErrorBody(403, new Headers({ "x-amz-request-id": "abc" }), "");
    expect(parsed.requestId).toBe("abc");
    expect(parsed.message).toBe("HTTP 403");
  });

  test("falls back to truncated text for unknown payloads", () => {
    const parsed = parseServiceErrorBody(502, new Headers(), "x".repeat(900));
    expect(parsed.message).toHaveLength(512);
  });
});

describe("pagination", () => {
  const pages = [
    { items: [1, 2], token: "t1" },
    { items: [3], token: "t2" },
    { items: [4], token: undefined },
  ];

  test("iterates until the token is exhausted", async () => {
    const seen: string[] = [];
    const results: number[] = [];
    for await (const page of paginate({
      input: { token: undefined as string | undefined },
      call: async (input) => {
        seen.push(input.token ?? "start");
        return pages[seen.length - 1]!;
      },
      getToken: (page) => page.token,
      setToken: (input, token) => ({ ...input, token }),
    })) {
      results.push(...page.items);
    }
    expect(seen).toEqual(["start", "t1", "t2"]);
    expect(results).toEqual([1, 2, 3, 4]);
  });

  test("collects pages and honours maxPages", async () => {
    const collected = await paginateAll({
      input: { token: undefined as string | undefined },
      call: async (input) => pages[input.token === undefined ? 0 : input.token === "t1" ? 1 : 2]!,
      getToken: (page) => page.token,
      setToken: (input, token) => ({ ...input, token }),
      maxPages: 2,
    });
    expect(collected).toHaveLength(2);
  });
});

describe("Metrics", () => {
  test("aggregates counters and timings and can be reset", async () => {
    const metrics = new Metrics();
    metrics.increment("a");
    metrics.increment("a", 2);
    metrics.observe("latency", 10);
    metrics.observe("latency", 30);
    await metrics.time("op", async () => "ok");
    await expect(metrics.time("fail", async () => Promise.reject(new Error("x")))).rejects.toThrow("x");

    const snapshot = metrics.snapshot();
    expect(snapshot.counters.a).toBe(3);
    expect(snapshot.timers.latency).toMatchObject({ count: 2, min: 10, max: 30, sum: 40, mean: 20 });
    expect(snapshot.counters["fail.errors"]).toBe(1);
    expect(snapshot.timers["op.duration"]?.count).toBe(1);

    metrics.reset();
    expect(metrics.snapshot()).toEqual({ counters: {}, timers: {} });
  });
});
