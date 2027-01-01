// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * GitHub REST client.
 *
 * `request("GET /repos/{owner}/{repo}", params)` expands route templates and
 * splits params into path, query and body. On top of that: retries for 5xx and
 * secondary rate limits (honouring `retry-after` and `x-ratelimit-reset`),
 * conditional requests with an ETag cache (304 reuses the stored payload),
 * `Link` header pagination, request hooks and typed errors.
 */

export class RequestError extends Error {
  readonly status: number;
  readonly headers: Record<string, string>;
  readonly request: { method: string; url: string; body?: unknown; headers: Record<string, string> };
  readonly response: { url: string; status: number; data: unknown };
  readonly documentationUrl: string | undefined;

  constructor(init: {
    message: string;
    status: number;
    headers?: Record<string, string>;
    request: { method: string; url: string; body?: unknown; headers: Record<string, string> };
    response?: { url: string; status: number; data: unknown };
    documentationUrl?: string;
    cause?: unknown;
  }) {
    super(init.message, init.cause === undefined ? undefined : { cause: init.cause });
    this.name = "RequestError";
    this.status = init.status;
    this.headers = init.headers ?? {};
    this.request = init.request;
    this.response = init.response ?? { url: init.request.url, status: init.status, data: undefined };
    this.documentationUrl = init.documentationUrl;
  }
}

export interface AuthStrategy {
  type: "token" | "app" | "installation" | "oauth-app";
  token?: string;
  tokenType?: string;
  headers?: Record<string, string>;
}

export type AuthFunction = (options?: { type?: string }) => Promise<AuthStrategy> | AuthStrategy;

export interface OctokitOptions {
  auth?: string | AuthStrategy | AuthFunction;
  baseUrl?: string;
  userAgent?: string;
  previews?: string[];
  request?: {
    timeout?: number;
    retries?: number;
    retryAfterBaseMs?: number;
    fetch?: typeof fetch;
  };
  throttle?: { enabled?: boolean; minRemaining?: number };
  log?: { warn: (message: string, data?: unknown) => void };
}

export interface RequestOptions {
  method?: string;
  url?: string;
  headers?: Record<string, string>;
  body?: unknown;
  query?: Record<string, unknown>;
  request?: { retries?: number; timeout?: number };
}

export interface Response<T = unknown> {
  status: number;
  url: string;
  headers: Record<string, string>;
  data: T;
}

interface RouteDefinition {
  method: string;
  url: string;
}

export interface HookContext {
  route: string;
  options: RequestOptions;
}

export interface Hooks {
  before?: Array<(context: HookContext) => void | Promise<void>>;
  after?: Array<(response: Response, context: HookContext) => void | Promise<void>>;
  error?: Array<(error: RequestError, context: HookContext) => void | Promise<void>>;
}

const DEFAULT_BASE_URL = "https://api.github.com";
const MEDIA_TYPE = "application/vnd.github+json";
const API_VERSION = "2022-11-28";

/** Common endpoint map; `request()` handles everything else. */
export const ENDPOINTS = {
  "repos.get": { method: "GET", url: "/repos/{owner}/{repo}" },
  "repos.listForOrg": { method: "GET", url: "/orgs/{org}/repos" },
  "repos.createInOrg": { method: "POST", url: "/orgs/{org}/repos" },
  "repos.delete": { method: "DELETE", url: "/repos/{owner}/{repo}" },
  "repos.listTopics": { method: "GET", url: "/repos/{owner}/{repo}/topics" },
  "repos.replaceAllTopics": { method: "PUT", url: "/repos/{owner}/{repo}/topics" },
  "repos.getContent": { method: "GET", url: "/repos/{owner}/{repo}/contents/{path}" },
  "repos.createOrUpdateFileContents": { method: "PUT", url: "/repos/{owner}/{repo}/contents/{path}" },
  "repos.listBranches": { method: "GET", url: "/repos/{owner}/{repo}/branches" },
  "repos.getBranch": { method: "GET", url: "/repos/{owner}/{repo}/branches/{branch}" },
  "issues.listForRepo": { method: "GET", url: "/repos/{owner}/{repo}/issues" },
  "issues.get": { method: "GET", url: "/repos/{owner}/{repo}/issues/{issue_number}" },
  "issues.create": { method: "POST", url: "/repos/{owner}/{repo}/issues" },
  "issues.update": { method: "PATCH", url: "/repos/{owner}/{repo}/issues/{issue_number}" },
  "issues.createComment": { method: "POST", url: "/repos/{owner}/{repo}/issues/{issue_number}/comments" },
  "issues.addLabels": { method: "POST", url: "/repos/{owner}/{repo}/issues/{issue_number}/labels" },
  "pulls.list": { method: "GET", url: "/repos/{owner}/{repo}/pulls" },
  "pulls.get": { method: "GET", url: "/repos/{owner}/{repo}/pulls/{pull_number}" },
  "pulls.create": { method: "POST", url: "/repos/{owner}/{repo}/pulls" },
  "pulls.update": { method: "PATCH", url: "/repos/{owner}/{repo}/pulls/{pull_number}" },
  "pulls.merge": { method: "PUT", url: "/repos/{owner}/{repo}/pulls/{pull_number}/merge" },
  "pulls.listFiles": { method: "GET", url: "/repos/{owner}/{repo}/pulls/{pull_number}/files" },
  "git.getRef": { method: "GET", url: "/repos/{owner}/{repo}/git/ref/{ref}" },
  "git.createRef": { method: "POST", url: "/repos/{owner}/{repo}/git/refs" },
  "git.createCommit": { method: "POST", url: "/repos/{owner}/{repo}/git/commits" },
  "git.createBlob": { method: "POST", url: "/repos/{owner}/{repo}/git/blobs" },
  "git.createTree": { method: "POST", url: "/repos/{owner}/{repo}/git/trees" },
  "actions.createWorkflowDispatch": { method: "POST", url: "/repos/{owner}/{repo}/actions/workflows/{workflow_id}/dispatches" },
  "actions.listWorkflowRuns": { method: "GET", url: "/repos/{owner}/{repo}/actions/workflows/{workflow_id}/runs" },
  "actions.getWorkflowRun": { method: "GET", url: "/repos/{owner}/{repo}/actions/runs/{run_id}" },
  "actions.cancelWorkflowRun": { method: "POST", url: "/repos/{owner}/{repo}/actions/runs/{run_id}/cancel" },
  "checks.create": { method: "POST", url: "/repos/{owner}/{repo}/check-runs" },
  "checks.update": { method: "PATCH", url: "/repos/{owner}/{repo}/check-runs/{check_run_id}" },
  "apps.getInstallation": { method: "GET", url: "/app/installations/{installation_id}" },
  "apps.createInstallationAccessToken": { method: "POST", url: "/app/installations/{installation_id}/access_tokens" },
  "apps.listReposAccessibleToInstallation": { method: "GET", url: "/installation/repositories" },
  "repos.getInstallation": { method: "GET", url: "/repos/{owner}/{repo}/installation" },
  "users.getAuthenticated": { method: "GET", url: "/user" },
  "rateLimit.get": { method: "GET", url: "/rate_limit" },
  "search.issuesAndPullRequests": { method: "GET", url: "/search/issues" },
  "graphql": { method: "POST", url: "/graphql" },
} as const satisfies Record<string, RouteDefinition>;

export type EndpointName = keyof typeof ENDPOINTS;

interface CacheEntry {
  etag: string;
  response: Response<unknown>;
}

export class Octokit {
  readonly baseUrl: string;
  readonly hooks: Hooks = { before: [], after: [], error: [] };
  private readonly options: OctokitOptions;
  private readonly fetchImpl: typeof fetch;
  private readonly cache = new Map<string, CacheEntry>();
  private authStrategy: AuthStrategy | undefined;
  private readonly endpointProxy: Record<string, Record<string, (params?: Record<string, unknown>) => Promise<Response>>> = {};

  constructor(options: OctokitOptions = {}) {
    this.options = options;
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.fetchImpl = options.request?.fetch ?? globalThis.fetch.bind(globalThis);
    if (typeof options.auth === "string") this.authStrategy = { type: "token", token: options.auth };
    else if (options.auth && typeof options.auth === "object") this.authStrategy = options.auth;

    for (const [name, definition] of Object.entries(ENDPOINTS) as Array<[string, RouteDefinition]>) {
      const [namespace, method] = name.split(".");
      if (!namespace || !method) continue;
      this.endpointProxy[namespace] ??= {};
      this.endpointProxy[namespace]![method] = (params: Record<string, unknown> = {}) => this.request(`${definition.method} ${definition.url}`, params);
    }
  }

  /** Namespaced endpoints, e.g. `octokit.rest.repos.get({ owner, repo })`. */
  get rest(): Record<string, Record<string, (params?: Record<string, unknown>) => Promise<Response>>> {
    return this.endpointProxy;
  }

  on(event: "before", handler: (context: HookContext) => void | Promise<void>): this;
  on(event: "after", handler: (response: Response, context: HookContext) => void | Promise<void>): this;
  on(event: "error", handler: (error: RequestError, context: HookContext) => void | Promise<void>): this;
  on(event: "before" | "after" | "error", handler: (...args: never[]) => unknown): this {
    const list = this.hooks[event] as Array<(...args: never[]) => unknown>;
    list.push(handler);
    return this;
  }

  /** Low-level request with `"METHOD /path/{param}"` route syntax. */
  async request<T = unknown>(route: string, params: Record<string, unknown> = {}): Promise<Response<T>> {
    const { method, path, query, body } = parseRoute(route, params);
    const url = new URL(`${this.baseUrl}${path}`);
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null) continue;
      if (Array.isArray(value)) url.searchParams.set(key, value.join(","));
      else url.searchParams.set(key, String(value));
    }

    const auth = await this.resolveAuth();
    const headers: Record<string, string> = {
      accept: MEDIA_TYPE,
      "user-agent": this.options.userAgent ?? "zyraxon-own-octokit/1.0",
      "x-github-api-version": API_VERSION,
      ...(auth.headers ?? {}),
    };
    if (auth.token) headers.authorization = `${auth.tokenType ?? "token"} ${auth.token}`;
    if (this.options.previews?.length) headers.accept = `${MEDIA_TYPE},${this.options.previews.map((preview) => `${preview}-preview`).join(",")}`;

    const cacheKey = `${method} ${url.toString()}`;
    const cached = method === "GET" || method === "HEAD" ? this.cache.get(cacheKey) : undefined;
    if (cached) headers["if-none-match"] = cached.etag;

    const context: HookContext = { route, options: { method, url: url.toString(), headers, body } };
    for (const hook of this.hooks.before ?? []) await hook(context);

    const response = await this.send<T>(method, url.toString(), body, cacheKey, cached, context);
    for (const hook of this.hooks.after ?? []) await hook(response, context);
    return response;
  }

  private async send<T>(
    method: string,
    url: string,
    body: unknown,
    cacheKey: string,
    cached: CacheEntry | undefined,
    context: HookContext,
  ): Promise<Response<T>> {
    // Hooks may replace the header bag, so read it from the context per attempt.
    const headers = (): Record<string, string> => (context.options.headers as Record<string, string> | undefined) ?? {};
    const retries = this.options.request?.retries ?? 3;
    const timeout = this.options.request?.timeout ?? 30_000;
    let attempt = 0;

    for (;;) {
      attempt += 1;
      let raw: globalThis.Response;
      try {
        raw = await this.fetchImpl(url, {
          method,
          headers: { ...headers(), ...(body === undefined ? {} : { "content-type": "application/json" }) },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(timeout),
        });
      } catch (error) {
        if (attempt <= retries) {
          await Bun.sleep(this.retryDelay(attempt));
          continue;
        }
        const failure = new RequestError({ message: `${method} ${url} failed: ${(error as Error).message}`, status: 0, request: { method, url, body, headers: headers() }, cause: error });
        for (const hook of this.hooks.error ?? []) await hook(failure, context);
        throw failure;
      }

      const responseHeaders = headersToObject(raw.headers);

      if (raw.status === 304 && cached) {
        return { ...cached.response, status: 200, headers: responseHeaders } as Response<T>;
      }

      const text = await raw.text();
      const data = parseBody(text, responseHeaders["content-type"]);

      if (raw.ok) {
        const response: Response<T> = { status: raw.status, url: raw.url, headers: responseHeaders, data: data as T };
        if (method === "GET" && responseHeaders.etag) {
          this.cache.set(cacheKey, { etag: responseHeaders.etag, response: response as Response<unknown> });
        }
        return response;
      }

      const retryable = raw.status === 429 || raw.status >= 500 || this.isSecondaryRateLimit(raw.status, responseHeaders);
      if (retryable && attempt <= retries) {
        await Bun.sleep(this.retryDelay(attempt, responseHeaders));
        continue;
      }

      const message = extractMessage(data) ?? `${method} ${url} returned HTTP ${raw.status}`;
      const error = new RequestError({
        message,
        status: raw.status,
        headers: responseHeaders,
        request: { method, url, body, headers: headers() },
        response: { url: raw.url, status: raw.status, data },
        documentationUrl: (data as { documentation_url?: string } | undefined)?.documentation_url,
      });
      for (const hook of this.hooks.error ?? []) await hook(error, context);
      throw error;
    }
  }

  private isSecondaryRateLimit(status: number, headers: Record<string, string>): boolean {
    if (status !== 403) return false;
    if (headers["retry-after"]) return true;
    const remaining = headers["x-ratelimit-remaining"];
    return remaining === "0" || /secondary rate limit|abuse/i.test(headers["x-ratelimit-resource"] ?? "");
  }

  private retryDelay(attempt: number, headers?: Record<string, string>): number {
    const base = this.options.request?.retryAfterBaseMs ?? 200;
    const retryAfter = headers?.["retry-after"];
    if (retryAfter) {
      const seconds = Number(retryAfter);
      if (Number.isFinite(seconds)) return Math.min(60_000, seconds * 1000);
    }
    const reset = headers?.["x-ratelimit-reset"];
    if (reset) {
      const waitMs = Number(reset) * 1000 - Date.now();
      if (Number.isFinite(waitMs) && waitMs > 0) return Math.min(60_000, waitMs);
    }
    return Math.min(60_000, base * 2 ** (attempt - 1));
  }

  private async resolveAuth(): Promise<AuthStrategy> {
    if (typeof this.options.auth === "function") {
      const resolved = await this.options.auth();
      this.authStrategy = resolved;
      return resolved;
    }
    return this.authStrategy ?? { type: "token" };
  }

  /** Iterates pages by following `Link rel="next"`. */
  async *paginate<T = unknown>(route: string, params: Record<string, unknown> = {}, options: { maxPages?: number } = {}): AsyncGenerator<T[]> {
    let nextUrl: string | undefined;
    let page = 0;
    for (;;) {
      const response: Response<T[]> = nextUrl
        ? await this.requestUrl<T[]>(nextUrl)
        : await this.request<T[]>(route, { ...params, per_page: params.per_page ?? 100 });
      yield Array.isArray(response.data) ? response.data : [];
      page += 1;
      const link = response.headers.link;
      nextUrl = link ? parseNextLink(link) : undefined;
      if (!nextUrl) return;
      if (options.maxPages !== undefined && page >= options.maxPages) return;
    }
  }

  /** Requests an absolute URL (used for `Link` pagination). */
  async requestUrl<T = unknown>(url: string): Promise<Response<T>> {
    const auth = await this.resolveAuth();
    const headers: Record<string, string> = {
      accept: MEDIA_TYPE,
      "user-agent": this.options.userAgent ?? "zyraxon-own-octokit/1.0",
      "x-github-api-version": API_VERSION,
      ...(auth.headers ?? {}),
    };
    if (auth.token) headers.authorization = `${auth.tokenType ?? "token"} ${auth.token}`;
    const response = await this.send<T>("GET", url, undefined, `GET ${url}`, undefined, { route: url, options: { method: "GET", url, headers } });
    return response;
  }

  /** Drops cached ETags (all entries or a single URL). */
  clearCache(url?: string): void {
    if (!url) this.cache.clear();
    else for (const key of [...this.cache.keys()]) if (key.includes(url)) this.cache.delete(key);
  }
}

export function createOctokit(options: OctokitOptions = {}): Octokit {
  return new Octokit(options);
}

function parseRoute(route: string, params: Record<string, unknown>): { method: string; path: string; query: Record<string, unknown>; body: unknown } {
  const match = /^([A-Z]+)\s+(.+)$/.exec(route.trim());
  if (!match) throw new RequestError({ message: `invalid route "${route}"`, status: 0, request: { method: "GET", url: route, headers: {} } });
  const method = match[1]!;
  let path = match[2]!;

  const used = new Set<string>();
  path = path.replace(/\{([^}]+)\}/g, (_full, name: string) => {
    const value = params[name];
    if (value === undefined || value === null) {
      throw new RequestError({ message: `missing required parameter "${name}" for ${route}`, status: 0, request: { method, url: path, headers: {} } });
    }
    used.add(name);
    return encodeURIComponent(String(value));
  });

  const query: Record<string, unknown> = { ...((params.query as Record<string, unknown>) ?? {}) };
  const body: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(params)) {
    if (used.has(key) || key === "query" || key === "headers") continue;
    if (method === "GET" || method === "HEAD" || method === "DELETE") query[key] = value;
    else body[key] = value;
  }

  return { method, path, query, body: Object.keys(body).length > 0 ? body : undefined };
}

function headersToObject(headers: Headers): Record<string, string> {
  const result: Record<string, string> = {};
  headers.forEach((value, key) => {
    result[key.toLowerCase()] = value;
  });
  return result;
}

function parseBody(text: string, contentType: string | undefined): unknown {
  if (!text) return undefined;
  if (contentType && !contentType.includes("json") && !contentType.includes("+json")) return text;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function extractMessage(data: unknown): string | undefined {
  if (typeof data === "string") return data;
  if (data && typeof data === "object" && typeof (data as { message?: unknown }).message === "string") {
    return (data as { message: string }).message;
  }
  return undefined;
}

export function parseNextLink(link: string): string | undefined {
  for (const part of link.split(",")) {
    const match = /<([^>]+)>\s*;\s*rel="([^"]+)"/.exec(part.trim());
    if (match && match[2] === "next") return match[1];
  }
  return undefined;
}
