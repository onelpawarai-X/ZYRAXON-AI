// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test";
import { GraphqlResponseError, createGraphql, gql } from "../src/index";

const servers: Array<ReturnType<typeof Bun.serve>> = [];
afterAll(() => {
  for (const server of servers) server.stop(true);
});

interface Recorded {
  body: { query: string; variables?: Record<string, unknown> };
  headers: Headers;
}

function startGraphql(handler: (request: Recorded, attempt: number) => Response | Promise<Response>) {
  const requests: Recorded[] = [];
  let attempts = 0;
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      attempts += 1;
      const recorded: Recorded = { body: JSON.parse(await request.text()) as Recorded["body"], headers: request.headers };
      requests.push(recorded);
      return handler(recorded, attempts);
    },
  });
  servers.push(server);
  return {
    requests,
    graphql: createGraphql({ url: `http://127.0.0.1:${server.port}/graphql`, auth: "ghp_token", retries: 2, retryBaseMs: 1 }),
  };
}

const json = (data: unknown, init: ResponseInit = {}) => new Response(JSON.stringify(data), { ...init, headers: { "content-type": "application/json" } });

describe("queries", () => {
  test("posts the query, variables and bearer token", async () => {
    const { graphql, requests } = startGraphql(() => json({ data: { viewer: { login: "ada" } } }));
    const data = await graphql<{ viewer: { login: string } }>("query Viewer($n: Int) { viewer { login } }", { n: 1 });
    expect(data.viewer.login).toBe("ada");
    expect(requests[0]!.body).toEqual({ query: "query Viewer($n: Int) { viewer { login } }", variables: { n: 1 } });
    expect(requests[0]!.headers.get("authorization")).toBe("bearer ghp_token");
    expect(requests[0]!.headers.get("content-type")).toBe("application/json");
  });

  test("supports async auth resolvers", async () => {
    const seen: Array<string | null> = [];
    const client = createGraphql({
      url: "https://api.test/graphql",
      auth: async () => "rotated-token",
      fetch: (async (_url: string | URL | Request, init?: RequestInit) => {
        seen.push(new Headers(init?.headers).get("authorization"));
        return json({ data: { ok: true } });
      }) as unknown as typeof fetch,
    });
    await client("query { ok }");
    expect(seen).toEqual(["bearer rotated-token"]);
  });

  test("surfaces partial data alongside errors", async () => {
    const { graphql } = startGraphql(() =>
      json({
        data: { repository: null },
        errors: [{ type: "NOT_FOUND", path: ["repository"], message: "Could not resolve to a Repository" }],
      }),
    );
    const error = (await graphql("query { repository { id } }").catch((e) => e)) as GraphqlResponseError;
    expect(error).toBeInstanceOf(GraphqlResponseError);
    expect(error.errors[0]!.type).toBe("NOT_FOUND");
    expect(error.data).toEqual({ repository: null });
    expect(error.message).toContain("Could not resolve");
  });

  test("captures rate limit metadata", async () => {
    const { graphql } = startGraphql(() =>
      json(
        { data: { rateLimit: { limit: 5000, remaining: 4998, used: 2, cost: 1, resetAt: "2030-01-01T00:00:00Z", resource: "graphql" }, viewer: { login: "ada" } } },
        { headers: { "x-ratelimit-remaining": "4998" } },
      ),
    );
    await graphql("query { rateLimit { limit } viewer { login } }");
    expect(graphql.rateLimit()).toMatchObject({ limit: 5000, remaining: 4998, used: 2, cost: 1, resource: "graphql" });
  });

  test("retries transient failures", async () => {
    const { graphql, requests } = startGraphql((_request, attempt) =>
      attempt === 1 ? json({ errors: [{ message: "boom" }] }, { status: 502 }) : json({ data: { ok: true } }),
    );
    expect(await graphql<{ ok: boolean }>("query { ok }")).toEqual({ ok: true });
    expect(requests).toHaveLength(2);
  });

  test("reports invalid JSON responses", async () => {
    const { graphql } = startGraphql(() => new Response("<html>oops</html>", { status: 200, headers: { "content-type": "text/html" } }));
    const error = (await graphql("query { ok }").catch((e) => e)) as GraphqlResponseError;
    expect(error.errors[0]!.type).toBe("PARSE");
  });
});

describe("pagination", () => {
  test("walks a connection using endCursor", async () => {
    const { graphql, requests } = startGraphql((request) => {
      const cursor = request.body.variables?.cursor as string | null;
      const page = cursor === null || cursor === undefined ? 1 : Number(String(cursor).replace("cursor-", "")) + 1;
      return json({
        data: {
          search: {
            nodes: [{ id: `node-${page}` }],
            pageInfo: { hasNextPage: page < 3, endCursor: `cursor-${page}` },
          },
        },
      });
    });

    const collected: string[] = [];
    for await (const nodes of graphql.paginate<{ id: string }>("query($cursor: String) { search(after: $cursor) { nodes { id } pageInfo { hasNextPage endCursor } } }")) {
      collected.push(...nodes.map((node) => node.id));
    }
    expect(collected).toEqual(["node-1", "node-2", "node-3"]);
    expect(requests[1]!.body.variables?.cursor).toBe("cursor-1");
  });

  test("honours maxPages", async () => {
    const { graphql, requests } = startGraphql(() =>
      json({ data: { search: { nodes: [{ id: "n" }], pageInfo: { hasNextPage: true, endCursor: "c" } } } }),
    );
    const pages: number[] = [];
    for await (const nodes of graphql.paginate("query { search { nodes { id } pageInfo { hasNextPage endCursor } } }", {}, { maxPages: 2 })) {
      pages.push(nodes.length);
    }
    expect(pages).toEqual([1, 1]);
    expect(requests).toHaveLength(2);
  });
});

describe("gql helper", () => {
  test("interpolates values into the document", () => {
    const fragment = "id login";
    expect(gql`query { viewer { ${fragment} } }`).toBe("query { viewer { id login } }");
  });
});
