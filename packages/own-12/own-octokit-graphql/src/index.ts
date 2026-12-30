// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * GitHub GraphQL client.
 *
 * `graphql(query, variables)` posts to `/graphql`, surfaces partial-data errors
 * as `GraphqlResponseError` (keeping `data`), retries transient failures,
 * exposes rate-limit metadata from the last response and provides a cursor
 * paginator for connection-shaped queries.
 */
export interface GraphqlResponse<T> {
  data: T;
  errors?: Array<{ type?: string; path?: Array<string | number>; locations?: Array<{ line: number; column: number }>; message: string }>;
}

export class GraphqlResponseError<T = unknown> extends Error {
  readonly errors: NonNullable<GraphqlResponse<T>["errors"]>;
  readonly data: T | undefined;
  readonly status: number;
  readonly headers: Record<string, string>;
  readonly request: { query: string; variables?: Record<string, unknown> };

  constructor(init: {
    message: string;
    errors: NonNullable<GraphqlResponse<T>["errors"]>;
    data?: T;
    status: number;
    headers?: Record<string, string>;
    request: { query: string; variables?: Record<string, unknown> };
    cause?: unknown;
  }) {
    super(init.message, init.cause === undefined ? undefined : { cause: init.cause });
    this.name = "GraphqlResponseError";
    this.errors = init.errors;
    this.data = init.data;
    this.status = init.status;
    this.headers = init.headers ?? {};
    this.request = init.request;
  }
}

export interface GraphqlOptions {
  /** Full endpoint, defaults to `https://api.github.com/graphql`. */
  url?: string;
  /** Base URL used to build the endpoint when `url` is absent. */
  baseUrl?: string;
  auth?: string | (() => string | Promise<string>);
  headers?: Record<string, string>;
  fetch?: typeof fetch;
  retries?: number;
  retryBaseMs?: number;
  timeoutMs?: number;
  userAgent?: string;
  onResponse?: (info: { status: number; rateLimit: RateLimitInfo | undefined }) => void;
}

export interface RateLimitInfo {
  limit: number | undefined;
  remaining: number | undefined;
  used: number | undefined;
  reset: number | undefined;
  cost: number | undefined;
  resource: string | undefined;
}

export interface GraphqlFunction {
  <T = unknown>(query: string, variables?: Record<string, unknown>): Promise<T>;
  /** Last observed rate-limit metadata. */
  rateLimit(): RateLimitInfo | undefined;
  paginate<TNode = unknown>(
    query: string,
    variables?: Record<string, unknown>,
    options?: { maxPages?: number; cursorPath?: string; nodesPath?: string },
  ): AsyncGenerator<TNode[]>;
}

const DEFAULT_URL = "https://api.github.com/graphql";

export function createGraphql(options: GraphqlOptions = {}): GraphqlFunction {
  const url = options.url ?? (options.baseUrl ? `${options.baseUrl.replace(/\/+$/, "")}/graphql` : DEFAULT_URL);
  const fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
  const retries = options.retries ?? 3;
  const retryBase = options.retryBaseMs ?? 200;
  let lastRateLimit: RateLimitInfo | undefined;

  const execute = async <T>(query: string, variables?: Record<string, unknown>): Promise<{ data: T; rateLimit: RateLimitInfo | undefined; headers: Record<string, string>; status: number }> => {
    const token = typeof options.auth === "function" ? await options.auth() : options.auth;
    const headers: Record<string, string> = {
      accept: "application/json",
      "content-type": "application/json",
      "user-agent": options.userAgent ?? "zyraxon-own-graphql/1.0",
      ...(options.headers ?? {}),
    };
    if (token) headers.authorization = `bearer ${token}`;

    for (let attempt = 1; ; attempt++) {
      let response: Response;
      try {
        response = await fetchImpl(url, {
          method: "POST",
          headers,
          body: JSON.stringify({ query, variables }),
          signal: AbortSignal.timeout(options.timeoutMs ?? 30_000),
        });
      } catch (error) {
        if (attempt <= retries) {
          await Bun.sleep(Math.min(5_000, retryBase * 2 ** (attempt - 1)));
          continue;
        }
        throw new GraphqlResponseError<T>({
          message: `GraphQL request failed: ${(error as Error).message}`,
          errors: [{ message: (error as Error).message, type: "NETWORK" }],
          status: 0,
          request: { query, variables },
          cause: error,
        });
      }

      const responseHeaders = headersToObject(response.headers);
      const text = await response.text();
      let body: GraphqlResponse<T> = {} as GraphqlResponse<T>;
      try {
        body = text ? (JSON.parse(text) as GraphqlResponse<T>) : ({} as GraphqlResponse<T>);
      } catch (error) {
        throw new GraphqlResponseError<T>({
          message: "GraphQL endpoint returned invalid JSON",
          errors: [{ message: "invalid JSON response", type: "PARSE" }],
          status: response.status,
          headers: responseHeaders,
          request: { query, variables },
          cause: error,
        });
      }

      lastRateLimit = readRateLimit(body, responseHeaders);
      options.onResponse?.({ status: response.status, rateLimit: lastRateLimit });

      const retryable = response.status === 429 || response.status >= 500;
      if (retryable && attempt <= retries) {
        const retryAfter = Number(responseHeaders["retry-after"]);
        await Bun.sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(60_000, retryAfter * 1000) : Math.min(5_000, retryBase * 2 ** (attempt - 1)));
        continue;
      }

      if (!response.ok || (body.errors && body.errors.length > 0)) {
        const errors = body.errors ?? [{ message: `HTTP ${response.status}` }];
        throw new GraphqlResponseError<T>({
          message: errors.map((error) => error.message).join("; "),
          errors,
          data: body.data,
          status: response.status,
          headers: responseHeaders,
          request: { query, variables },
        });
      }

      return { data: body.data as T, rateLimit: lastRateLimit, headers: responseHeaders, status: response.status };
    }
  };

  const graphql = (async <T = unknown>(query: string, variables?: Record<string, unknown>): Promise<T> => {
    const result = await execute<T>(query, variables);
    return result.data;
  }) as GraphqlFunction;

  graphql.rateLimit = () => lastRateLimit;

  graphql.paginate = async function* <TNode = unknown>(
    query: string,
    variables: Record<string, unknown> = {},
    pageOptions: { maxPages?: number; cursorPath?: string; nodesPath?: string } = {},
  ): AsyncGenerator<TNode[]> {
    const cursorPath = pageOptions.cursorPath ?? "pageInfo.endCursor";
    const nodesPath = pageOptions.nodesPath ?? "nodes";
    let cursor: string | null | undefined;
    let page = 0;

    for (;;) {
      const data = await graphql<Record<string, unknown>>(query, { ...variables, cursor });
      const connection = pick(data, variables.path as string | undefined);
      const nodes = pick(connection, nodesPath);
      yield Array.isArray(nodes) ? (nodes as TNode[]) : [];
      page += 1;
      const pageInfo = pick(connection, "pageInfo") as { hasNextPage?: boolean } | undefined;
      const nextCursor = pick(connection, cursorPath);
      if (!pageInfo?.hasNextPage || typeof nextCursor !== "string") return;
      if (pageOptions.maxPages !== undefined && page >= pageOptions.maxPages) return;
      cursor = nextCursor;
    }
  };

  return graphql;
}

export function gql(strings: TemplateStringsArray, ...values: unknown[]): string {
  return strings.reduce((accumulator, part, index) => `${accumulator}${part}${index < values.length ? String(values[index]) : ""}`, "");
}

function pick(source: unknown, path: string | undefined): unknown {
  if (!path) {
    // Without an explicit path, unwrap the single top-level connection.
    if (source && typeof source === "object") {
      const values = Object.values(source as Record<string, unknown>);
      return values.length === 1 ? values[0] : source;
    }
    return source;
  }
  return path.split(".").reduce<unknown>((value, key) => (value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined), source);
}

function readRateLimit(body: unknown, headers: Record<string, string>): RateLimitInfo | undefined {
  const data = (body as { data?: { rateLimit?: Record<string, unknown> } } | undefined)?.data?.rateLimit;
  const headerLimit = headers["x-ratelimit-limit"];
  if (!data && !headerLimit) return undefined;
  return {
    limit: numeric(data?.limit) ?? numeric(headerLimit),
    remaining: numeric(data?.remaining) ?? numeric(headers["x-ratelimit-remaining"]),
    used: numeric(data?.used) ?? numeric(headers["x-ratelimit-used"]),
    reset: data?.resetAt ? Math.floor(new Date(String(data.resetAt)).getTime() / 1000) : numeric(headers["x-ratelimit-reset"]),
    cost: numeric(data?.cost),
    resource: data?.resource ? String(data.resource) : headers["x-ratelimit-resource"],
  };
}

function numeric(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function headersToObject(headers: Headers): Record<string, string> {
  const result: Record<string, string> = {};
  headers.forEach((value, key) => {
    result[key.toLowerCase()] = value;
  });
  return result;
}
