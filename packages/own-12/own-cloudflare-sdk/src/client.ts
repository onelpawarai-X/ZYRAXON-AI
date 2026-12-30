// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Cloudflare API v4 client.
 *
 * Covers the surfaces the deploy layer needs: zones, DNS (single and batch),
 * Workers scripts/routes/subdomains, KV, R2, Pages and accounts. Adds what the
 * raw API does not: cursor-free `result_info` pagination as an async iterator,
 * rate-limit aware retries (429 + `Retry-After`), multipart Worker uploads and
 * a typed error envelope.
 */
export interface CloudflareClientOptions {
  apiToken?: string;
  /** Global API key authentication (requires `email`). */
  apiKey?: string;
  email?: string;
  accountId?: string;
  baseUrl?: string;
  fetch?: typeof fetch;
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  requestTimeoutMs?: number;
  userAgent?: string;
  random?: () => number;
  onRetry?: (info: { attempt: number; delayMs: number; status: number; path: string }) => void;
}

export interface CloudflareErrorItem {
  code: number;
  message: string;
}

export class CloudflareApiError extends Error {
  readonly status: number;
  readonly errors: CloudflareErrorItem[];
  readonly requestId: string | undefined;
  readonly retryable: boolean;
  readonly path: string;

  constructor(init: { message: string; status: number; errors?: CloudflareErrorItem[]; requestId?: string; retryable?: boolean; path?: string; cause?: unknown }) {
    super(init.message, init.cause === undefined ? undefined : { cause: init.cause });
    this.name = "CloudflareApiError";
    this.status = init.status;
    this.errors = init.errors ?? [];
    this.requestId = init.requestId;
    this.retryable = init.retryable ?? false;
    this.path = init.path ?? "";
  }

  /** True when the failure is a missing resource. */
  get isNotFound(): boolean {
    return this.status === 404 || this.errors.some((error) => error.code === 7003 || error.code === 81044);
  }
}

export interface ResultInfo {
  page: number;
  perPage: number;
  count: number;
  totalCount: number;
  totalPages: number;
}

export interface CloudflareResponse<T> {
  result: T;
  resultInfo?: ResultInfo;
  messages: string[];
  success: boolean;
}

export interface RequestOptions {
  query?: Record<string, string | number | boolean | undefined | Array<string | number>>;
  body?: unknown;
  headers?: Record<string, string>;
  formData?: FormData;
  responseType?: "json" | "text" | "bytes" | "none";
}

interface RawEnvelope {
  success?: boolean;
  errors?: CloudflareErrorItem[];
  messages?: string[];
  result?: unknown;
  result_info?: { page?: number; per_page?: number; count?: number; total_count?: number; total_pages?: number };
}

const DEFAULT_BASE_URL = "https://api.cloudflare.com/client/v4";

export class CloudflareClient {
  readonly baseUrl: string;
  readonly accountId: string | undefined;
  private readonly options: CloudflareClientOptions;
  private readonly fetchImpl: typeof fetch;

  constructor(options: CloudflareClientOptions = {}) {
    if (!options.apiToken && !(options.apiKey && options.email)) {
      throw new CloudflareApiError({ message: "provide apiToken or apiKey+email", status: 0 });
    }
    this.options = options;
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.accountId = options.accountId;
    this.fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
  }

  private authHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      "user-agent": this.options.userAgent ?? "zyraxon-own-cloudflare/1.0",
      accept: "application/json",
    };
    if (this.options.apiToken) headers.authorization = `Bearer ${this.options.apiToken}`;
    else {
      headers["x-auth-email"] = this.options.email!;
      headers["x-auth-key"] = this.options.apiKey!;
    }
    return headers;
  }

  /** Low-level request returning the decoded envelope. */
  async request<T>(method: string, path: string, options: RequestOptions = {}): Promise<CloudflareResponse<T>> {
    const url = new URL(`${this.baseUrl}${path.startsWith("/") ? path : `/${path}`}`);
    for (const [key, value] of Object.entries(options.query ?? {})) {
      if (value === undefined) continue;
      if (Array.isArray(value)) for (const item of value) url.searchParams.append(key, String(item));
      else url.searchParams.set(key, String(value));
    }

    const headers: Record<string, string> = { ...this.authHeaders(), ...(options.headers ?? {}) };
    let body: BodyInit | undefined;
    if (options.formData) body = options.formData;
    else if (options.body !== undefined) {
      headers["content-type"] = "application/json";
      body = JSON.stringify(options.body);
    }

    const maxAttempts = Math.max(1, this.options.maxAttempts ?? 3);
    const timeout = this.options.requestTimeoutMs ?? 30_000;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      let response: Response;
      try {
        response = await this.fetchImpl(url.toString(), {
          method,
          headers,
          body: method === "GET" || method === "HEAD" ? undefined : body,
          signal: AbortSignal.timeout(timeout),
        });
      } catch (error) {
        if (attempt >= maxAttempts) {
          throw new CloudflareApiError({ message: `${method} ${path} failed: ${(error as Error).message}`, status: 0, retryable: true, path, cause: error });
        }
        await this.sleep(this.backoff(attempt));
        continue;
      }

      const requestId = response.headers.get("cf-ray") ?? undefined;
      const retryable = response.status === 429 || response.status >= 500;
      if (retryable && attempt < maxAttempts) {
        await this.sleep(this.backoff(attempt, response.headers.get("retry-after")));
        continue;
      }

      if (options.responseType === "none") {
        if (!response.ok) {
          throw new CloudflareApiError({ message: `HTTP ${response.status} from ${path}`, status: response.status, requestId, retryable, path });
        }
        return { result: null as T, messages: [], success: true };
      }
      if (options.responseType === "text") {
        if (!response.ok) {
          throw new CloudflareApiError({ message: `HTTP ${response.status} from ${path}`, status: response.status, requestId, retryable, path });
        }
        return { result: (await response.text()) as unknown as T, messages: [], success: true };
      }

      const text = await response.text();
      let envelope: RawEnvelope = {};
      if (text) {
        try {
          envelope = JSON.parse(text) as RawEnvelope;
        } catch (error) {
          throw new CloudflareApiError({
            message: `${method} ${path} returned invalid JSON (HTTP ${response.status})`,
            status: response.status,
            requestId,
            path,
            cause: error,
          });
        }
      }

      if (!response.ok || envelope.success === false) {
        const errors = envelope.errors ?? [];
        throw new CloudflareApiError({
          message: errors.map((error) => `${error.code}: ${error.message}`).join("; ") || `HTTP ${response.status} from ${path}`,
          status: response.status,
          errors,
          requestId,
          retryable,
          path,
        });
      }

      return {
        result: envelope.result as T,
        resultInfo: envelope.result_info
          ? {
              page: envelope.result_info.page ?? 1,
              perPage: envelope.result_info.per_page ?? 0,
              count: envelope.result_info.count ?? 0,
              totalCount: envelope.result_info.total_count ?? 0,
              totalPages: envelope.result_info.total_pages ?? 1,
            }
          : undefined,
        messages: envelope.messages ?? [],
        success: envelope.success ?? true,
      };
    }

    throw new CloudflareApiError({ message: `${method} ${path} exhausted ${maxAttempts} attempts`, status: 0, retryable: true, path });
  }

  private backoff(attempt: number, retryAfter?: string | null): number {
    const base = this.options.baseDelayMs ?? 100;
    const max = this.options.maxDelayMs ?? 10_000;
    const random = this.options.random ?? Math.random;
    const cap = Math.min(max, base * 2 ** (attempt - 1));
    const jittered = Math.floor(random() * cap);
    const retryAfterMs = retryAfter ? Number(retryAfter) * 1000 : undefined;
    return retryAfterMs && Number.isFinite(retryAfterMs) ? Math.max(jittered, Math.min(retryAfterMs, max)) : jittered;
  }

  private async sleep(ms: number): Promise<void> {
    if (ms > 0) await Bun.sleep(ms);
  }

  /** Iterates every page of a list endpoint. */
  async *paginate<T>(path: string, options: { query?: RequestOptions["query"]; perPage?: number; maxPages?: number } = {}): AsyncGenerator<T[]> {
    const perPage = options.perPage ?? 50;
    let page = 1;
    let totalPages = 1;
    do {
      const response = await this.request<T[]>("GET", path, { query: { ...options.query, page, per_page: perPage } });
      yield response.result ?? [];
      totalPages = response.resultInfo?.totalPages ?? 1;
      page += 1;
      if (options.maxPages !== undefined && page > options.maxPages) return;
    } while (page <= totalPages);
  }

  // ------------------------------------------------------------------ zones

  readonly zones = {
    list: async (query: { name?: string; status?: string; page?: number; perPage?: number } = {}) =>
      (await this.request<Zone[]>("GET", "/zones", { query: { name: query.name, status: query.status, page: query.page, per_page: query.perPage } })).result,
    get: async (zoneId: string) => (await this.request<Zone>("GET", `/zones/${zoneId}`)).result,
    iterate: (query: { name?: string; status?: string } = {}) => this.paginate<Zone>("/zones", { query }),
    purgeCache: async (zoneId: string, files?: string[]) =>
      (await this.request<{ id: string }>("POST", `/zones/${zoneId}/purge_cache`, { body: files ? { files } : { purge_everything: true } })).result,
  };

  // -------------------------------------------------------------------- DNS

  dnsRecords(zoneId: string) {
    return {
      list: async (query: { type?: string; name?: string; content?: string; page?: number; perPage?: number } = {}) =>
        (
          await this.request<DnsRecord[]>("GET", `/zones/${zoneId}/dns_records`, {
            query: { type: query.type, name: query.name, content: query.content, page: query.page, per_page: query.perPage },
          })
        ).result,
      iterate: (query: { type?: string; name?: string } = {}) => this.paginate<DnsRecord>(`/zones/${zoneId}/dns_records`, { query }),
      get: async (recordId: string) => (await this.request<DnsRecord>("GET", `/zones/${zoneId}/dns_records/${recordId}`)).result,
      create: async (record: CreateDnsRecord) => (await this.request<DnsRecord>("POST", `/zones/${zoneId}/dns_records`, { body: record })).result,
      update: async (recordId: string, record: Partial<CreateDnsRecord>) =>
        (await this.request<DnsRecord>("PUT", `/zones/${zoneId}/dns_records/${recordId}`, { body: record })).result,
      patch: async (recordId: string, record: Partial<CreateDnsRecord>) =>
        (await this.request<DnsRecord>("PATCH", `/zones/${zoneId}/dns_records/${recordId}`, { body: record })).result,
      delete: async (recordId: string) => (await this.request<{ id: string }>("DELETE", `/zones/${zoneId}/dns_records/${recordId}`)).result,
      batch: async (batch: DnsBatch) =>
        (
          await this.request<{ deletes?: Array<{ id: string }>; posts?: DnsRecord[]; patches?: DnsRecord[]; puts?: DnsRecord[] }>(
            "POST",
            `/zones/${zoneId}/dns_records/batch`,
            { body: batch },
          )
        ).result,
    };
  }

  // ---------------------------------------------------------------- workers

  workers() {
    const accountId = this.requireAccount();
    return {
      list: async () => (await this.request<WorkerScript[]>("GET", `/accounts/${accountId}/workers/scripts`)).result,
      get: async (name: string) => (await this.request<WorkerScript>("GET", `/accounts/${accountId}/workers/scripts/${name}`)).result,
      delete: async (name: string, options: { force?: boolean } = {}) =>
        (await this.request<null>("DELETE", `/accounts/${accountId}/workers/scripts/${name}`, { query: { force: options.force } })).result,
      /** Multipart upload of modules plus their metadata (bindings, compat date). */
      upload: async (name: string, script: WorkerUpload) => {
        const form = new FormData();
        const metadata: Record<string, unknown> = {
          main_module: script.mainModule,
          compatibility_date: script.compatibilityDate,
          compatibility_flags: script.compatibilityFlags,
          bindings: script.bindings,
          observability: script.observability,
          keep_bindings: script.keepBindings,
        };
        form.set("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
        for (const module of script.modules) {
          form.set(module.name, new Blob([module.content as BlobPart], { type: module.contentType ?? "application/javascript+module" }), module.name);
        }
        const response = await this.request<{ id?: string; etag?: string }>("PUT", `/accounts/${accountId}/workers/scripts/${name}`, {
          formData: form,
          query: { include_subdomain_availability: true },
        });
        return response.result;
      },
      routes: {
        list: async (query: { zoneId?: string } = {}) =>
          (await this.request<WorkerRoute[]>("GET", `/accounts/${accountId}/workers/routes`, { query: { zone_id: query.zoneId } })).result,
        create: async (route: { pattern: string; script?: string }) =>
          (await this.request<WorkerRoute>("POST", `/accounts/${accountId}/workers/routes`, { body: route })).result,
        update: async (routeId: string, route: { pattern: string; script?: string }) =>
          (await this.request<WorkerRoute>("PUT", `/accounts/${accountId}/workers/routes/${routeId}`, { body: route })).result,
        delete: async (routeId: string) => (await this.request<{ id: string }>("DELETE", `/accounts/${accountId}/workers/routes/${routeId}`)).result,
      },
      subdomain: {
        get: async () => (await this.request<{ subdomain: string }>("GET", `/accounts/${accountId}/workers/subdomain`)).result,
        enable: async (name: string) => (await this.request<{ subdomain: string }>("PUT", `/accounts/${accountId}/workers/subdomain`, { body: { subdomain: name } })).result,
      },
      settings: {
        get: async (name: string) => (await this.request<Record<string, unknown>>("GET", `/accounts/${accountId}/workers/scripts/${name}/settings`)).result,
        patch: async (name: string, settings: Record<string, unknown>) =>
          (await this.request<Record<string, unknown>>("PATCH", `/accounts/${accountId}/workers/scripts/${name}/settings`, { body: settings })).result,
      },
    };
  }

  // --------------------------------------------------------------------- KV

  kv() {
    const accountId = this.requireAccount();
    return {
      namespaces: {
        list: async () => (await this.request<KvNamespace[]>("GET", `/accounts/${accountId}/storage/kv/namespaces`)).result,
        create: async (title: string) => (await this.request<KvNamespace>("POST", `/accounts/${accountId}/storage/kv/namespaces`, { body: { title } })).result,
        delete: async (namespaceId: string) => (await this.request<null>("DELETE", `/accounts/${accountId}/storage/kv/namespaces/${namespaceId}`)).result,
        rename: async (namespaceId: string, title: string) =>
          (await this.request<KvNamespace>("PUT", `/accounts/${accountId}/storage/kv/namespaces/${namespaceId}`, { body: { title } })).result,
      },
      keys: {
        list: async (namespaceId: string, query: { prefix?: string; limit?: number; cursor?: string } = {}) =>
          (
            await this.request<Array<{ name: string; expiration?: number; metadata?: unknown }>>(
              "GET",
              `/accounts/${accountId}/storage/kv/namespaces/${namespaceId}/keys`,
              { query: { prefix: query.prefix, limit: query.limit, cursor: query.cursor } },
            )
          ).result,
        get: async (namespaceId: string, key: string) => {
          const response = await this.request<string | null>("GET", `/accounts/${accountId}/storage/kv/namespaces/${namespaceId}/values/${encodeURIComponent(key)}`, {
            responseType: "text",
          });
          return response.result;
        },
        put: async (namespaceId: string, key: string, value: string, options: { expirationTtl?: number; metadata?: unknown } = {}) =>
          (
            await this.request<{ success: boolean }>(
              "PUT",
              `/accounts/${accountId}/storage/kv/namespaces/${namespaceId}/values/${encodeURIComponent(key)}`,
              { body: value, headers: { "content-type": "text/plain" }, query: { expiration_ttl: options.expirationTtl } },
            )
          ).result,
        delete: async (namespaceId: string, key: string) =>
          (await this.request<null>("DELETE", `/accounts/${accountId}/storage/kv/namespaces/${namespaceId}/values/${encodeURIComponent(key)}`)).result,
        bulkPut: async (namespaceId: string, entries: Array<{ key: string; value: string; expiration?: number; expiration_ttl?: number; metadata?: unknown }>) =>
          (
            await this.request<{ successful_key_count: number; unsuccessful_keys?: string[] }>(
              "PUT",
              `/accounts/${accountId}/storage/kv/namespaces/${namespaceId}/bulk`,
              { body: entries },
            )
          ).result,
        bulkDelete: async (namespaceId: string, keys: string[]) =>
          (
            await this.request<{ successful_key_count: number; unsuccessful_keys?: string[] }>(
              "DELETE",
              `/accounts/${accountId}/storage/kv/namespaces/${namespaceId}/bulk`,
              { body: keys },
            )
          ).result,
      },
    };
  }

  // --------------------------------------------------------------------- R2

  r2() {
    const accountId = this.requireAccount();
    return {
      buckets: {
        list: async () => (await this.request<R2Bucket[]>("GET", `/accounts/${accountId}/r2/buckets`)).result,
        create: async (name: string, locationHint?: string) =>
          (await this.request<R2Bucket>("POST", `/accounts/${accountId}/r2/buckets`, { body: { name, locationHint } })).result,
        delete: async (name: string) => (await this.request<null>("DELETE", `/accounts/${accountId}/r2/buckets/${name}`)).result,
      },
    };
  }

  // ------------------------------------------------------------------ pages

  pages() {
    const accountId = this.requireAccount();
    return {
      projects: {
        list: async () => (await this.request<PagesProject[]>("GET", `/accounts/${accountId}/pages/projects`)).result,
        get: async (name: string) => (await this.request<PagesProject>("GET", `/accounts/${accountId}/pages/projects/${name}`)).result,
        create: async (project: { name: string; productionBranch?: string; buildConfig?: Record<string, unknown> }) =>
          (await this.request<PagesProject>("POST", `/accounts/${accountId}/pages/projects`, { body: project })).result,
        delete: async (name: string) => (await this.request<null>("DELETE", `/accounts/${accountId}/pages/projects/${name}`)).result,
      },
      deployments: {
        list: async (project: string) => (await this.request<PagesDeployment[]>("GET", `/accounts/${accountId}/pages/projects/${project}/deployments`)).result,
        create: async (project: string, files: Array<{ path: string; content: string; contentType?: string }>) => {
          const form = new FormData();
          form.set("manifest", new Blob([JSON.stringify(Object.fromEntries(files.map((file) => [file.path, file.contentType ?? "text/plain"])))], { type: "application/json" }));
          for (const file of files) form.set(file.path, new Blob([file.content]), file.path);
          return (
            await this.request<PagesDeployment>("POST", `/accounts/${accountId}/pages/projects/${project}/deployments`, { formData: form })
          ).result;
        },
        retry: async (project: string, deploymentId: string) =>
          (await this.request<PagesDeployment>("POST", `/accounts/${accountId}/pages/projects/${project}/deployments/${deploymentId}/retry`)).result,
      },
    };
  }

  // --------------------------------------------------------------- accounts

  accounts() {
    return {
      list: async () => (await this.request<CloudflareAccount[]>("GET", "/accounts")).result,
      get: async (accountId: string) => (await this.request<CloudflareAccount>("GET", `/accounts/${accountId}`)).result,
      members: async (accountId: string) => (await this.request<AccountMember[]>("GET", `/accounts/${accountId}/members`)).result,
      tokens: {
        verify: async () => (await this.request<{ id: string; status: string }>("GET", "/user/tokens/verify")).result,
      },
    };
  }

  private requireAccount(): string {
    if (!this.accountId) throw new CloudflareApiError({ message: "accountId is required for this operation", status: 0 });
    return this.accountId;
  }
}

export interface Zone {
  id: string;
  name: string;
  status: string;
  paused: boolean;
  type: string;
  development_mode?: number;
  name_servers?: string[];
  account?: { id: string; name: string };
}

export interface DnsRecord {
  id: string;
  zone_id?: string;
  name: string;
  type: string;
  content: string;
  proxied?: boolean;
  ttl?: number;
  priority?: number;
  comment?: string;
  tags?: string[];
  created_on?: string;
  modified_on?: string;
}

export interface CreateDnsRecord {
  type: string;
  name: string;
  content: string;
  proxied?: boolean;
  ttl?: number;
  priority?: number;
  comment?: string;
  tags?: string[];
}

export interface DnsBatch {
  deletes?: Array<{ id: string }>;
  posts?: CreateDnsRecord[];
  patches?: Array<Partial<CreateDnsRecord> & { id: string }>;
  puts?: Array<CreateDnsRecord & { id: string }>;
}

export interface WorkerBinding {
  type: "plain_text" | "secret_text" | "kv_namespace" | "r2_bucket" | "d1" | "service" | "json" | "queue" | "durable_object_namespace" | "analytics_engine" | "assets";
  name: string;
  text?: string;
  namespace_id?: string;
  bucket_name?: string;
  database_id?: string;
  service?: string;
  environment?: string;
  json?: unknown;
  queue_name?: string;
  class_name?: string;
  script_name?: string;
}

export interface WorkerModule {
  name: string;
  content: string | Uint8Array;
  contentType?: string;
}

export interface WorkerUpload {
  modules: WorkerModule[];
  mainModule: string;
  compatibilityDate?: string;
  compatibilityFlags?: string[];
  bindings?: WorkerBinding[];
  observability?: { enabled?: boolean; headSamplingRate?: number };
  keepBindings?: string[];
}

export interface WorkerScript {
  id: string;
  etag?: string;
  created_on?: string;
  modified_on?: string;
}

export interface WorkerRoute {
  id: string;
  pattern: string;
  script?: string;
}

export interface KvNamespace {
  id: string;
  title: string;
  supports_url_encoding?: boolean;
}

export interface R2Bucket {
  name: string;
  creation_date?: string;
  location?: string;
}

export interface PagesProject {
  name: string;
  subdomain?: string;
  production_branch?: string;
  created_on?: string;
}

export interface PagesDeployment {
  id: string;
  url?: string;
  environment?: string;
  created_on?: string;
  latest_stage?: { name: string; status: string };
}

export interface CloudflareAccount {
  id: string;
  name: string;
  type?: string;
}

export interface AccountMember {
  id: string;
  status?: string;
  user?: { id: string; email: string };
  roles?: Array<{ id: string; name: string }>;
}
