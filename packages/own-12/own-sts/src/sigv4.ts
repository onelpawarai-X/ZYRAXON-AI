// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * AWS Signature Version 4.
 *
 * Implements header signing, presigned URLs and the canonicalisation rules the
 * AWS documentation defines (RFC 3986 URI encoding, sorted canonical query,
 * lowercased/collapsed canonical headers, derived signing keys). S3 uses the
 * "escape path" opt-out because object keys are already encoded on the wire.
 */
import { createHash, createHmac } from "node:crypto";
import { AwsValidationError } from "./errors";

export type BinaryLike = string | Uint8Array | ArrayBuffer;

export interface AwsCredentials {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
  expiration?: Date;
}

export interface SignOptions {
  region: string;
  service: string;
  credentials: AwsCredentials;
  /** Overrides the signing timestamp; defaults to `new Date()`. */
  date?: Date;
  /** Skip hashing the body and sign `UNSIGNED-PAYLOAD` (streaming uploads). */
  unsignedPayload?: boolean;
  /** S3-style: path is used verbatim, without normalisation or escaping. */
  escapePath?: boolean;
  /** Collapse `.`/`..` segments before escaping (default true). */
  normalizePath?: boolean;
  /** Headers excluded from the signature (defaults to the transport set). */
  excludeHeaders?: Iterable<string>;
  /** Adds `x-amz-content-sha256` (S3 requires it). */
  includeContentSha256?: boolean;
}

export interface SignedRequest {
  headers: Record<string, string>;
  authorization: string;
  canonicalRequest: string;
  stringToSign: string;
  signature: string;
  signedHeaders: string;
  payloadHash: string;
  amzDate: string;
  scope: string;
}

export interface PresignOptions extends Omit<SignOptions, "unsignedPayload"> {
  expiresIn: number;
  /** Extra headers that must be present in the presigned request. */
  signedHeaders?: string[];
  /** Additional query parameters covered by the signature. */
  extraQuery?: QueryInput;
}

export interface PresignedUrl {
  url: string;
  signature: string;
  canonicalRequest: string;
  stringToSign: string;
  amzDate: string;
  scope: string;
  expiresIn: number;
}

const DEFAULT_EXCLUDED_HEADERS = ["authorization", "user-agent", "x-amzn-trace-id", "expect", "connection"];

export function toBytes(data: BinaryLike | undefined): Uint8Array {
  if (data === undefined) return new Uint8Array(0);
  if (typeof data === "string") return new TextEncoder().encode(data);
  if (data instanceof Uint8Array) return data;
  return new Uint8Array(data);
}

export function hexEncode(bytes: Uint8Array): string {
  let out = "";
  for (const byte of bytes) out += byte.toString(16).padStart(2, "0");
  return out;
}

export function sha256Hex(data: BinaryLike | undefined): string {
  return createHash("sha256").update(toBytes(data)).digest("hex");
}

export function hmacSha256(key: BinaryLike, data: BinaryLike): Uint8Array {
  return new Uint8Array(createHmac("sha256", toBytes(key)).update(toBytes(data)).digest());
}

/** RFC 3986 encoding: unreserved characters stay, everything else is escaped. */
export function uriEncode(value: string, encodeSlash = true): string {
  let out = "";
  for (const char of value) {
    if (/[A-Za-z0-9\-._~]/.test(char)) out += char;
    else if (char === "/" && !encodeSlash) out += char;
    else out += encodeChar(char);
  }
  return out;
}

function encodeChar(char: string): string {
  let out = "";
  for (const byte of new TextEncoder().encode(char)) out += `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;
  return out;
}

/** Encodes a single path segment the way the AWS SDK does (`escapeUri`). */
export function escapeUriSegment(segment: string): string {
  return encodeURIComponent(segment).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

export function normalizePathSegments(path: string): string {
  const segments = path.split("/");
  const out: string[] = [];
  const last = segments.length - 1;
  for (let i = 0; i <= last; i++) {
    let segment = segments[i]!;
    try {
      segment = decodeURIComponent(segment);
    } catch {
      // Leave malformed escapes untouched rather than throwing mid-signature.
    }
    if (segment === ".") {
      if (i === last) out.push("");
      continue;
    }
    if (segment === "..") {
      if (out.length > 1) out.pop();
      if (i === last) out.push("");
      continue;
    }
    if (segment === "" && i !== 0 && i !== last) continue;
    out.push(segment);
  }
  const normalized = out.join("/");
  return normalized.startsWith("/") ? normalized : `/${normalized}`;
}

export function canonicalPath(path: string, escapePath = true, normalize = escapePath): string {
  const normalized = normalize ? normalizePathSegments(path) : path;
  if (!escapePath) return normalized;
  return normalized
    .split("/")
    .map((segment) => (segment === "" ? "" : escapeUriSegment(segment)))
    .join("/");
}

export type QueryInput =
  | URLSearchParams
  | string
  | Record<string, string | number | boolean | null | undefined | Array<string | number | boolean>>;

export function toQueryPairs(query: QueryInput | undefined): Array<[string, string]> {
  const pairs: Array<[string, string]> = [];
  if (!query) return pairs;
  if (query instanceof URLSearchParams) {
    for (const [key, value] of query) pairs.push([key, value]);
    return pairs;
  }
  if (typeof query === "string") {
    const params = new URLSearchParams(query.startsWith("?") ? query.slice(1) : query);
    for (const [key, value] of params) pairs.push([key, value]);
    return pairs;
  }
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null) continue;
    if (Array.isArray(value)) for (const item of value) pairs.push([key, String(item)]);
    else pairs.push([key, String(value)]);
  }
  return pairs;
}

export function canonicalQueryString(query: QueryInput | undefined): string {
  return toQueryPairs(query)
    .map(([key, value]) => [uriEncode(key), uriEncode(value)] as [string, string])
    .sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) : a[0] < b[0] ? -1 : 1))
    .map(([key, value]) => `${key}=${value}`)
    .join("&");
}

export function canonicalHeaders(
  headers: Record<string, string>,
  exclude: Iterable<string> = DEFAULT_EXCLUDED_HEADERS,
): { canonical: string; signedHeaders: string } {
  const excluded = new Set(Array.from(exclude, (name) => name.toLowerCase()));
  const normalized = new Map<string, string>();
  for (const [rawName, rawValue] of Object.entries(headers)) {
    const name = rawName.toLowerCase();
    if (excluded.has(name)) continue;
    const value = String(rawValue).trim().replace(/\s+/g, " ");
    const existing = normalized.get(name);
    normalized.set(name, existing === undefined ? value : `${existing},${value}`);
  }
  const names = [...normalized.keys()].sort();
  const canonical = names.map((name) => `${name}:${normalized.get(name)}\n`).join("");
  return { canonical, signedHeaders: names.join(";") };
}

export function formatAmzDate(date: Date): string {
  return `${date.toISOString().replace(/[-:]/g, "").split(".")[0]}Z`;
}

export function createCanonicalRequest(input: {
  method: string;
  path: string;
  query?: QueryInput;
  headers: Record<string, string>;
  payloadHash: string;
  escapePath?: boolean;
  normalizePath?: boolean;
  excludeHeaders?: Iterable<string>;
}): { canonicalRequest: string; signedHeaders: string } {
  const { canonical, signedHeaders } = canonicalHeaders(input.headers, input.excludeHeaders);
  const canonicalRequest = [
    input.method.toUpperCase(),
    canonicalPath(input.path, input.escapePath ?? true, input.normalizePath ?? true),
    canonicalQueryString(input.query),
    canonical,
    signedHeaders,
    input.payloadHash,
  ].join("\n");
  return { canonicalRequest, signedHeaders };
}

export function deriveSigningKey(secretAccessKey: string, dateStamp: string, region: string, service: string): Uint8Array {
  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  return hmacSha256(kService, "aws4_request");
}

export function createStringToSign(amzDate: string, scope: string, canonicalRequest: string): string {
  return ["AWS4-HMAC-SHA256", amzDate, scope, sha256Hex(canonicalRequest)].join("\n");
}

function splitUrl(url: string, headers: Record<string, string>): URL {
  const absolute = /^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `https://${headers.host ?? headers.Host ?? "localhost"}${url.startsWith("/") ? "" : "/"}${url}`;
  return new URL(absolute);
}

export function signRequest(input: {
  method: string;
  url: string;
  headers?: Record<string, string>;
  body?: BinaryLike;
  options: SignOptions;
}): SignedRequest {
  const options = input.options;
  if (!options.credentials?.accessKeyId || !options.credentials?.secretAccessKey) {
    throw new AwsValidationError({ message: "SigV4 requires an access key id and secret access key" });
  }
  const date = options.date ?? new Date();
  const amzDate = formatAmzDate(date);
  const dateStamp = amzDate.slice(0, 8);
  const url = splitUrl(input.url, input.headers ?? {});

  const headers: Record<string, string> = { ...(input.headers ?? {}) };
  const hasHeader = (name: string) => Object.keys(headers).some((key) => key.toLowerCase() === name);
  if (!hasHeader("host")) headers.host = url.host;
  if (!hasHeader("x-amz-date")) headers["x-amz-date"] = amzDate;
  if (options.credentials.sessionToken && !hasHeader("x-amz-security-token")) {
    headers["x-amz-security-token"] = options.credentials.sessionToken;
  }

  const payloadHash = options.unsignedPayload ? "UNSIGNED-PAYLOAD" : sha256Hex(input.body);
  const includeContentSha256 = options.includeContentSha256 ?? options.service === "s3";
  if (includeContentSha256 && !hasHeader("x-amz-content-sha256")) headers["x-amz-content-sha256"] = payloadHash;

  const { canonicalRequest, signedHeaders } = createCanonicalRequest({
    method: input.method,
    path: url.pathname || "/",
    query: url.search,
    headers,
    payloadHash,
    escapePath: options.escapePath,
    normalizePath: options.normalizePath ?? (options.escapePath ?? true),
    excludeHeaders: options.excludeHeaders,
  });

  const scope = `${dateStamp}/${options.region}/${options.service}/aws4_request`;
  const stringToSign = createStringToSign(amzDate, scope, canonicalRequest);
  const signingKey = deriveSigningKey(options.credentials.secretAccessKey, dateStamp, options.region, options.service);
  const signature = hexEncode(hmacSha256(signingKey, stringToSign));
  const authorization =
    `AWS4-HMAC-SHA256 Credential=${options.credentials.accessKeyId}/${scope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return { headers: { ...headers, authorization }, authorization, canonicalRequest, stringToSign, signature, signedHeaders, payloadHash, amzDate, scope };
}

export function presignUrl(input: { method: string; url: string; headers?: Record<string, string>; options: PresignOptions }): PresignedUrl {
  const options = input.options;
  if (!Number.isFinite(options.expiresIn) || options.expiresIn <= 0 || options.expiresIn > 604800) {
    throw new AwsValidationError({ message: "expiresIn must be between 1 and 604800 seconds" });
  }
  const date = options.date ?? new Date();
  const amzDate = formatAmzDate(date);
  const dateStamp = amzDate.slice(0, 8);
  const scope = `${dateStamp}/${options.region}/${options.service}/aws4_request`;
  const url = splitUrl(input.url, input.headers ?? {});

  const query = new URLSearchParams(url.search);
  query.set("X-Amz-Algorithm", "AWS4-HMAC-SHA256");
  query.set("X-Amz-Credential", `${options.credentials.accessKeyId}/${scope}`);
  query.set("X-Amz-Date", amzDate);
  query.set("X-Amz-Expires", String(options.expiresIn));
  if (options.credentials.sessionToken) query.set("X-Amz-Security-Token", options.credentials.sessionToken);
  for (const [key, value] of toQueryPairs(options.extraQuery)) query.set(key, value);

  const headers: Record<string, string> = { host: url.host };
  for (const name of options.signedHeaders ?? []) {
    const match = Object.entries(input.headers ?? {}).find(([key]) => key.toLowerCase() === name.toLowerCase());
    if (match) headers[name.toLowerCase()] = match[1];
  }
  const { signedHeaders } = canonicalHeaders(headers, options.excludeHeaders);
  query.set("X-Amz-SignedHeaders", signedHeaders);
  const payloadHash = "UNSIGNED-PAYLOAD";
  const { canonicalRequest } = createCanonicalRequest({
    method: input.method,
    path: url.pathname || "/",
    query,
    headers,
    payloadHash,
    escapePath: options.escapePath,
    normalizePath: options.normalizePath ?? (options.escapePath ?? true),
    excludeHeaders: options.excludeHeaders,
  });
  const stringToSign = createStringToSign(amzDate, scope, canonicalRequest);
  const signingKey = deriveSigningKey(options.credentials.secretAccessKey, dateStamp, options.region, options.service);
  const signature = hexEncode(hmacSha256(signingKey, stringToSign));
  query.set("X-Amz-Signature", signature);

  const finalUrl = new URL(url.toString());
  finalUrl.search = query.toString();
  return { url: finalUrl.toString(), signature, canonicalRequest, stringToSign, amzDate, scope, expiresIn: options.expiresIn };
}
