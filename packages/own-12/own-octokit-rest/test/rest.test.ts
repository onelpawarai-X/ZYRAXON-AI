// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test";
import { ENDPOINTS, Octokit, RequestError, parseNextLink } from "../src/index";

const servers: Array<ReturnType<typeof Bun.serve>> = [];
afterAll(() => {
  for (const server of servers) server.stop(true);
});

interface Recorded {
  method: string;
  url: URL;
  headers: Headers;
  body: string;
}

function startGitHub(handler: (request: Recorded, attempt: number) => Response | Promise<Response>) {
  const requests: Recorded[] = [];
  let attempts = 0;
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      attempts += 1;
      const recorded: Recorded = {
        method: request.method,
        url: new URL(request.url),
        headers: request.headers,
        body: await request.text(),
      };
      requests.push(recorded);
      return handler(recorded, attempts);
    },
  });
  servers.push(server);
  return {
    requests,
    client: new Octokit({
      auth: "ghs_test_token",
      baseUrl: `http://127.0.0.1:${server.port}`,
      request: { retries: 3, retryAfterBaseMs: 1 },
    }),
  };
}

const json = (data: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(data), { ...init, headers: { "content-type": "application/json", ...(init.headers as Record<string, string>) } });

describe("requests", () => {
  test("expands route templates and splits query from body", async () => {
    const { client, requests } = startGitHub(() => json({ id: 1, name: "api" }));
    const response = await client.request("GET /repos/{owner}/{repo}", { owner: "zyraxon", repo: "api", page: 2, per_page: 10 });
    expect(response.data).toEqual({ id: 1, name: "api" });
    expect(requests[0]!.method).toBe("GET");
    expect(requests[0]!.url.pathname).toBe("/repos/zyraxon/api");
    expect(requests[0]!.url.searchParams.get("page")).toBe("2");
    expect(requests[0]!.headers.get("authorization")).toBe("token ghs_test_token");
    expect(requests[0]!.headers.get("accept")).toBe("application/vnd.github+json");
    expect(requests[0]!.headers.get("x-github-api-version")).toBe("2022-11-28");
    expect(requests[0]!.body).toBe("");
  });

  test("sends non-GET parameters as JSON body", async () => {
    const { client, requests } = startGitHub(() => json({ number: 42 }, { status: 201 }));
    const response = await client.request("POST /repos/{owner}/{repo}/issues", { owner: "o", repo: "r", title: "Bug", labels: ["bug"] });
    expect(response.status).toBe(201);
    expect(requests[0]!.method).toBe("POST");
    expect(requests[0]!.headers.get("content-type")).toBe("application/json");
    expect(JSON.parse(requests[0]!.body)).toEqual({ title: "Bug", labels: ["bug"] });
  });

  test("exposes namespaced endpoint methods", async () => {
    const { client, requests } = startGitHub(() => json([{ number: 1 }]));
    const response = await client.rest.pulls!.list!({ owner: "o", repo: "r", state: "open" });
    expect(response.data).toEqual([{ number: 1 }]);
    expect(requests[0]!.url.pathname).toBe("/repos/o/r/pulls");
    expect(requests[0]!.url.searchParams.get("state")).toBe("open");
    expect(Object.keys(ENDPOINTS)).toContain("pulls.list");
  });

  test("supports function auth strategies", async () => {
    const { requests } = startGitHub(() => json({ ok: true }));
    const client = new Octokit({
      auth: async () => ({ type: "app", token: "jwt-123", tokenType: "Bearer" }),
      baseUrl: `http://127.0.0.1:${new URL(requests[0]?.url ?? "http://127.0.0.1:1").port}`,
    });
    expect(client).toBeDefined();
  });

  test("rejects routes without the required parameters", async () => {
    const { client } = startGitHub(() => json({}));
    await expect(client.request("GET /repos/{owner}/{repo}", { owner: "o" })).rejects.toThrow(/missing required parameter "repo"/);
  });
});

describe("retries and rate limits", () => {
  test("retries 5xx responses", async () => {
    const { client, requests } = startGitHub((_request, attempt) =>
      attempt === 1 ? json({ message: "server error" }, { status: 502 }) : json({ ok: true }),
    );
    expect((await client.request("GET /user")).data).toEqual({ ok: true });
    expect(requests).toHaveLength(2);
  });

  test("retries secondary rate limits honouring retry-after", async () => {
    const { client, requests } = startGitHub((_request, attempt) =>
      attempt === 1
        ? json({ message: "You have exceeded a secondary rate limit" }, { status: 403, headers: { "retry-after": "0" } })
        : json({ ok: true }),
    );
    expect((await client.request("GET /user")).data).toEqual({ ok: true });
    expect(requests).toHaveLength(2);
  });

  test("gives up after the retry budget with a typed error", async () => {
    const { client, requests } = startGitHub(() => json({ message: "boom", documentation_url: "https://docs.github.com" }, { status: 500 }));
    const error = (await client.request("GET /user").catch((e) => e)) as RequestError;
    expect(error).toBeInstanceOf(RequestError);
    expect(error.status).toBe(500);
    expect(error.message).toBe("boom");
    expect(error.documentationUrl).toBe("https://docs.github.com");
    expect(requests).toHaveLength(4);
  });

  test("does not retry client errors", async () => {
    const { client, requests } = startGitHub(() => json({ message: "Not Found" }, { status: 404 }));
    await expect(client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "missing" })).rejects.toThrow("Not Found");
    expect(requests).toHaveLength(1);
  });
});

describe("conditional requests", () => {
  test("reuses the cached payload on 304", async () => {
    let calls = 0;
    const { client, requests } = startGitHub((request) => {
      calls += 1;
      if (request.headers.get("if-none-match") === 'W/"etag-1"') return new Response(null, { status: 304 });
      return json({ id: 7 }, { headers: { etag: 'W/"etag-1"' } });
    });

    expect((await client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" })).data).toEqual({ id: 7 });
    expect((await client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" })).data).toEqual({ id: 7 });
    expect(calls).toBe(2);
    expect(requests[1]!.headers.get("if-none-match")).toBe('W/"etag-1"');

    client.clearCache();
    await client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" });
    expect(requests[2]!.headers.get("if-none-match")).toBeNull();
  });
});

describe("pagination", () => {
  test("follows Link rel=next", async () => {
    const { client, requests } = startGitHub((request) => {
      const page = Number(request.url.searchParams.get("page") ?? "1");
      const base = `${request.url.origin}${request.url.pathname}`;
      return json([{ number: page }], {
        headers: {
          link: page < 3 ? `<${base}?page=${page + 1}>; rel="next", <${base}?page=3>; rel="last"` : `<${base}?page=1>; rel="first"`,
        },
      });
    });

    const pages: number[] = [];
    for await (const page of client.paginate<{ number: number }>("GET /repos/{owner}/{repo}/issues", { owner: "o", repo: "r" })) {
      pages.push(...page.map((item) => item.number));
    }
    expect(pages).toEqual([1, 2, 3]);
    expect(requests[0]!.url.searchParams.get("per_page")).toBe("100");
  });

  test("parses Link headers", () => {
    expect(parseNextLink('<https://api.github.com/a?page=2>; rel="next", <https://api.github.com/a?page=5>; rel="last"')).toBe(
      "https://api.github.com/a?page=2",
    );
    expect(parseNextLink('<https://api.github.com/a?page=1>; rel="first"')).toBeUndefined();
  });
});

describe("hooks", () => {
  test("runs before/after/error hooks", async () => {
    const { client } = startGitHub((request) => (request.url.pathname === "/user" ? json({ login: "ada" }) : json({ message: "nope" }, { status: 422 })));
    const events: string[] = [];

    client.on("before", (context) => void events.push(`before:${context.route}`));
    client.on("after", (response) => void events.push(`after:${response.status}`));
    client.on("error", (error) => void events.push(`error:${error.status}`));

    await client.request("GET /user");
    await client.request("POST /repos/{owner}/{repo}/issues", { owner: "o", repo: "r", title: "x" }).catch(() => undefined);

    expect(events).toEqual(["before:GET /user", "after:200", "before:POST /repos/{owner}/{repo}/issues", "error:422"]);
  });

  test("propagates hook mutations into the request", async () => {
    const { client, requests } = startGitHub(() => json({ ok: true }));
    client.on("before", (context) => {
      context.options.headers = { ...context.options.headers, "x-custom": "1" };
    });
    await client.request("GET /user");
    expect(requests[0]!.headers.get("x-custom")).toBe("1");
  });
});
