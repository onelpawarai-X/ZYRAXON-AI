// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Signing, retrying HTTP transport for AWS services.
 *
 * One client per service+region. It resolves the endpoint, signs with SigV4,
 * retries the retryable subset (throttling, 5xx, transport failures) with full
 * jitter and `Retry-After` support, maps service errors into typed errors, and
 * records counters/timers so callers can diagnose the pipeline.
 */
import {
  AwsNetworkError,
  AwsServiceError,
  AwsTimeoutError,
  AwsValidationError,
  isRetryableCode,
  isRetryableError,
  isRetryableStatus,
} from "./errors";
import { Metrics } from "./metrics";
import { type AwsCredentials, type BinaryLike, type QueryInput, type SignOptions, signRequest, toBytes } from "./sigv4";
import { type XmlValue, childText, findChild, parseXml, parseXmlToObject } from "./xml";

export type CredentialsProvider = () => Promise<AwsCredentials>;

export interface AwsHttpClientOptions {
  region: string;
  service: string;
  /** Full base URL; defaults to the regional AWS endpoint (or `AWS_ENDPOINT_URL`). */
  endpoint?: string;
  credentials: AwsCredentials | CredentialsProvider;
  fetch?: typeof fetch;
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  requestTimeoutMs?: number;
  clock?: () => Date;
  random?: () => number;
  metrics?: Metrics;
  userAgent?: string;
  /** S3-style paths are signed verbatim. */
  escapePath?: boolean;
  includeContentSha256?: boolean;
  defaultHeaders?: Record<string, string>;
  /** Signs only when true (default). Useful for public buckets or local stubs. */
  signRequests?: boolean;
  onRetry?: (info: { attempt: number; delayMs: number; error: unknown; operation: string }) => void;
}

export type ResponseType = "text" | "bytes" | "stream" | "none";

export interface AwsRequest {
  method?: string;
  path?: string;
  query?: QueryInput;
  headers?: Record<string, string>;
  body?: BinaryLike;
  contentType?: string;
  operation?: string;
  responseType?: ResponseType;
  unsignedPayload?: boolean;
  timeoutMs?: number;
  maxAttempts?: number;
  signal?: AbortSignal;
}

export interface AwsResponse {
  status: number;
  headers: Headers;
  body: Uint8Array;
  text: string;
  stream?: ReadableStream<Uint8Array>;
  requestId: string | undefined;
  attempts: number;
  durationMs: number;
}

const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_BASE_DELAY = 50;
const DEFAULT_MAX_DELAY = 5_000;
const DEFAULT_TIMEOUT = 30_000;

export function defaultEndpoint(service: string, region: string): string {
  return `https://${service}.${region}.amazonaws.com`;
}

export function resolveEndpoint(options: {
  service: string;
  region: string;
  endpoint?: string;
  env?: Record<string, string | undefined>;
}): string {
  if (options.endpoint) return options.endpoint.replace(/\/+$/, "");
  const env = options.env ?? (globalThis.process?.env as Record<string, string | undefined> | undefined) ?? {};
  const specific = env[`AWS_ENDPOINT_URL_${options.service.toUpperCase().replace(/-/g, "_")}`];
  const global = env.AWS_ENDPOINT_URL;
  const candidate = specific ?? global;
  if (candidate) return candidate.replace(/\/+$/, "");
  return defaultEndpoint(options.service, options.region);
}

function parseRetryAfter(headers: Headers): number | undefined {
  const value = headers.get("retry-after") ?? headers.get("x-amz-retry-after");
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(value);
  if (Number.isFinite(date)) return Math.max(0, date - Date.now());
  return undefined;
}

function normalizeErrorCode(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const cut = Math.max(raw.lastIndexOf("#"), raw.lastIndexOf(":"));
  return cut === -1 ? raw : raw.slice(cut + 1);
}

export interface ParsedServiceError {
  code?: string;
  message?: string;
  requestId?: string;
  details?: unknown;
}

export function parseServiceErrorBody(status: number, headers: Headers, text: string): ParsedServiceError {
  const requestId = headers.get("x-amz-request-id") ?? headers.get("x-amz-id-2") ?? undefined;
  const trimmed = text.trim();
  if (!trimmed) return { requestId, message: `HTTP ${status}` };

  if (trimmed.startsWith("{")) {
    try {
      const json = JSON.parse(trimmed) as Record<string, unknown>;
      const nested = json.Error as Record<string, unknown> | undefined;
      return {
        code: normalizeErrorCode((json.__type ?? json.code ?? json.Code ?? nested?.Code) as string | undefined),
        message: (nested?.Message as string | undefined) ?? ((json.message ?? json.Message ?? json.error_description) as string | undefined) ?? `HTTP ${status}`,
        requestId: (json.requestId as string | undefined) ?? requestId,
        details: json,
      };
    } catch {
      return { requestId, message: trimmed.slice(0, 512) };
    }
  }

  if (trimmed.startsWith("<")) {
    try {
      const root = parseXml(trimmed);
      const errorNode = findChild(root, "Error") ?? root;
      const metadata = findChild(root, "ResponseMetadata");
      return {
        code: normalizeErrorCode(childText(errorNode, "Code")),
        message: childText(errorNode, "Message") ?? `HTTP ${status}`,
        requestId:
          childText(errorNode, "RequestId") ??
          childText(root, "RequestId") ??
          (metadata ? childText(metadata, "RequestId") : undefined) ??
          requestId,
        details: trimmed,
      };
    } catch {
      return { requestId, message: trimmed.slice(0, 512) };
    }
  }

  return { requestId, message: trimmed.slice(0, 512) };
}

export class AwsHttpClient {
  readonly region: string;
  readonly service: string;
  readonly endpoint: string;
  readonly metrics: Metrics;
  private readonly options: AwsHttpClientOptions;
  private readonly fetchImpl: typeof fetch;

  constructor(options: AwsHttpClientOptions) {
    if (!options.region) throw new AwsValidationError({ message: "region is required" });
    if (!options.service) throw new AwsValidationError({ message: "service is required" });
    this.options = options;
    this.region = options.region;
    this.service = options.service;
    this.endpoint = resolveEndpoint({ service: options.service, region: options.region, endpoint: options.endpoint });
    this.metrics = options.metrics ?? new Metrics();
    this.fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
  }

  async resolveCredentials(): Promise<AwsCredentials> {
    const source = this.options.credentials;
    const credentials = typeof source === "function" ? await source() : source;
    if (!credentials?.accessKeyId || !credentials?.secretAccessKey) {
      throw new AwsValidationError({ message: "credentials must include accessKeyId and secretAccessKey" });
    }
    return credentials;
  }

  buildUrl(request: AwsRequest): string {
    const path = request.path ?? "/";
    const url = new URL(`${this.endpoint}${path.startsWith("/") ? path : `/${path}`}`);
    for (const [key, value] of toQueryPairsLocal(request.query)) url.searchParams.append(key, value);
    return url.toString();
  }

  async request(request: AwsRequest): Promise<AwsResponse> {
    const method = (request.method ?? "GET").toUpperCase();
    const operation = request.operation ?? `${this.service}:${method}`;
    const maxAttempts = Math.max(1, request.maxAttempts ?? this.options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS);
    const timeoutMs = request.timeoutMs ?? this.options.requestTimeoutMs ?? DEFAULT_TIMEOUT;
    const bodyBytes = toBytes(request.body);

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const started = performance.now();
      let response: AwsResponse;
      try {
        response = await this.execute({ request, method, operation, bodyBytes, timeoutMs });
      } catch (error) {
        const wrapped =
          error instanceof AwsNetworkError || error instanceof AwsTimeoutError
            ? error
            : new AwsNetworkError({ message: (error as Error)?.message ?? "network failure", cause: error });
        this.metrics.increment(`${this.service}.transport_errors`);
        if (attempt >= maxAttempts || !isRetryableError(wrapped)) throw wrapped;
        await this.sleep(this.backoff(attempt, undefined), { attempt, error: wrapped, operation });
        continue;
      }

      const durationMs = Math.round(performance.now() - started);
      this.metrics.increment(`${this.service}.requests`);
      this.metrics.observe(`${this.service}.request.duration`, durationMs);

      if (response.status >= 200 && response.status < 300) {
        this.metrics.increment(`${this.service}.success`);
        return { ...response, attempts: attempt, durationMs };
      }

      const parsed = parseServiceErrorBody(response.status, response.headers, response.text);
      const error = new AwsServiceError({
        message: parsed.message ?? `HTTP ${response.status}`,
        code: parsed.code,
        httpStatus: response.status,
        requestId: parsed.requestId ?? response.requestId,
        retryable: isRetryableStatus(response.status) || isRetryableCode(parsed.code),
        details: parsed.details ?? response.text.slice(0, 2048),
      });
      this.metrics.increment(`${this.service}.errors`);
      if (attempt >= maxAttempts || !isRetryableError(error)) throw error;
      await this.sleep(this.backoff(attempt, parseRetryAfter(response.headers)), { attempt, error, operation });
    }

    throw new AwsNetworkError({ message: `${operation} exhausted ${maxAttempts} attempts` });
  }

  private async execute(input: {
    request: AwsRequest;
    method: string;
    operation: string;
    bodyBytes: Uint8Array;
    timeoutMs: number;
  }): Promise<AwsResponse> {
    const { request, method, operation, bodyBytes, timeoutMs } = input;
    const url = this.buildUrl(request);
    const headers: Record<string, string> = { ...(this.options.defaultHeaders ?? {}), ...(request.headers ?? {}) };
    const hasHeader = (name: string) => Object.keys(headers).some((key) => key.toLowerCase() === name);

    if (request.contentType && !hasHeader("content-type")) headers["content-type"] = request.contentType;
    if (!hasHeader("user-agent")) headers["user-agent"] = this.options.userAgent ?? "zyraxon-own-aws/1.0";
    if (bodyBytes.byteLength > 0 && !hasHeader("content-length")) headers["content-length"] = String(bodyBytes.byteLength);

    if (this.options.signRequests ?? true) {
      const credentials = await this.resolveCredentials();
      const signOptions: SignOptions = {
        region: this.region,
        service: this.service,
        credentials,
        date: this.options.clock?.(),
        unsignedPayload: request.unsignedPayload,
        escapePath: this.options.escapePath,
        includeContentSha256: this.options.includeContentSha256,
      };
      const signed = signRequest({ method, url, headers, body: bodyBytes, options: signOptions });
      for (const [key, value] of Object.entries(signed.headers)) headers[key] = value;
    }

    const signals: AbortSignal[] = [AbortSignal.timeout(timeoutMs)];
    if (request.signal) signals.push(request.signal);
    const signal = signals.length === 1 ? signals[0]! : AbortSignal.any(signals);

    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method,
        headers,
        body: method === "GET" || method === "HEAD" ? undefined : (bodyBytes as unknown as BodyInit),
        signal,
        redirect: "follow",
      });
    } catch (error) {
      const name = (error as Error)?.name;
      if (name === "TimeoutError" || name === "AbortError") {
        throw new AwsTimeoutError({ message: `${operation} timed out after ${timeoutMs}ms`, cause: error });
      }
      throw new AwsNetworkError({ message: `${operation} failed: ${(error as Error)?.message ?? "network error"}`, cause: error });
    }

    const requestId = response.headers.get("x-amz-request-id") ?? response.headers.get("x-amz-id-2") ?? undefined;
    const responseType = request.responseType ?? "bytes";

    if (responseType === "stream") {
      return {
        status: response.status,
        headers: response.headers,
        body: new Uint8Array(0),
        text: "",
        stream: response.body ?? undefined,
        requestId,
        attempts: 1,
        durationMs: 0,
      };
    }
    if (responseType === "none") {
      await response.body?.cancel();
      return { status: response.status, headers: response.headers, body: new Uint8Array(0), text: "", requestId, attempts: 1, durationMs: 0 };
    }

    const bytes = new Uint8Array(await response.arrayBuffer());
    return {
      status: response.status,
      headers: response.headers,
      body: bytes,
      text: new TextDecoder().decode(bytes),
      requestId,
      attempts: 1,
      durationMs: 0,
    };
  }

  private backoff(attempt: number, retryAfterMs: number | undefined): number {
    const base = this.options.baseDelayMs ?? DEFAULT_BASE_DELAY;
    const maxDelay = this.options.maxDelayMs ?? DEFAULT_MAX_DELAY;
    const cap = Math.min(maxDelay, base * 2 ** (attempt - 1));
    const random = this.options.random ?? Math.random;
    const jittered = Math.floor(random() * cap);
    if (retryAfterMs !== undefined) return Math.max(jittered, Math.min(retryAfterMs, maxDelay));
    return jittered;
  }

  private async sleep(ms: number, info: { attempt: number; error: unknown; operation: string }): Promise<void> {
    this.metrics.increment(`${this.service}.retries`);
    this.options.onRetry?.({ attempt: info.attempt, delayMs: ms, error: info.error, operation: info.operation });
    if (ms > 0) await new Promise((resolve) => setTimeout(resolve, ms));
  }

  /** Convenience wrapper that parses a JSON response. */
  async requestJson<T>(request: AwsRequest): Promise<T> {
    const response = await this.request({ ...request, responseType: "bytes" });
    if (!response.text) return {} as T;
    try {
      return JSON.parse(response.text) as T;
    } catch (error) {
      throw new AwsServiceError({
        message: `invalid JSON from ${this.service}`,
        httpStatus: response.status,
        details: response.text.slice(0, 512),
        cause: error,
      });
    }
  }

  /** Convenience wrapper that parses an XML response into plain data. */
  async requestXml<T = XmlValue>(request: AwsRequest): Promise<T> {
    const response = await this.request({ ...request, responseType: "bytes" });
    return parseXmlToObject(response.text) as T;
  }
}

function toQueryPairsLocal(query: QueryInput | undefined): Array<[string, string]> {
  if (!query) return [];
  if (query instanceof URLSearchParams) return [...query];
  if (typeof query === "string") return [...new URLSearchParams(query.startsWith("?") ? query.slice(1) : query)];
  const pairs: Array<[string, string]> = [];
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null) continue;
    if (Array.isArray(value)) for (const item of value) pairs.push([key, String(item)]);
    else pairs.push([key, String(value)]);
  }
  return pairs;
}

export interface PaginateOptions<TInput, TOutput, TToken> {
  input: TInput;
  call: (input: TInput) => Promise<TOutput>;
  getToken: (output: TOutput) => TToken | undefined;
  setToken: (input: TInput, token: TToken) => TInput;
  maxPages?: number;
}

/** Async iterator over a paginated AWS operation. */
export async function* paginate<TInput, TOutput, TToken>(
  options: PaginateOptions<TInput, TOutput, TToken>,
): AsyncGenerator<TOutput> {
  let input = options.input;
  let pages = 0;
  for (;;) {
    const output = await options.call(input);
    yield output;
    pages += 1;
    const token = options.getToken(output);
    if (token === undefined || token === null || token === "") return;
    if (options.maxPages !== undefined && pages >= options.maxPages) return;
    input = options.setToken(input, token);
  }
}

export async function paginateAll<TInput, TOutput, TToken>(
  options: PaginateOptions<TInput, TOutput, TToken>,
): Promise<TOutput[]> {
  const out: TOutput[] = [];
  for await (const page of paginate(options)) out.push(page);
  return out;
}
