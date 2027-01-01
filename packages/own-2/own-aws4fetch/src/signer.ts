// Copyright (c) 2027 onelpawarai. All rights reserved.

import { amzDate, canonicalHeaders, canonicalPath, canonicalQuery, parseQuery, uriEncode } from "./canonical.ts"
import { hmac, sha256Hex } from "./crypto.ts"
import { Aws4FetchError } from "./errors.ts"

export type AwsBody =
  | string
  | Uint8Array<ArrayBufferLike>
  | ArrayBuffer
  | ArrayBufferView
  | URLSearchParams
  | FormData
  | Blob
  | ReadableStream<Uint8Array<ArrayBufferLike>>
  | null

export const EMPTY_PAYLOAD_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
export const ALGORITHM = "AWS4-HMAC-SHA256"

export interface AwsCredentials {
  accessKeyId: string
  secretAccessKey: string
  sessionToken?: string
}

export interface AwsV4SignerInit extends AwsCredentials {
  url: string
  method?: string
  headers?: HeadersInit | Record<string, string>
  body?: AwsBody
  region?: string
  service?: string
  /** Fixed clock, mostly for tests and deterministic replays. */
  datetime?: Date
  /** Moves the signature into the query string (`X-Amz-Signature`). */
  signQuery?: boolean
  /** Signs every provided header instead of the default minimal set. */
  allHeaders?: boolean
  /** Set false to skip re-encoding already-encoded path segments. */
  singleEncode?: boolean
  /** `UNSIGNED-PAYLOAD` skips hashing the body (S3 streaming uploads). */
  unsignedPayload?: boolean
  expiresIn?: number
  /** Replaces the host used in the canonical request (e.g. virtual-host S3). */
  host?: string
}

export interface SignedRequest {
  method: string
  url: string
  headers: Record<string, string>
  body?: AwsBody
}

function toHeaderRecord(headers?: HeadersInit | Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  if (!headers) return out
  if (headers instanceof Headers) {
    headers.forEach((value, key) => {
      out[key] = value
    })
    return out
  }
  if (Array.isArray(headers)) {
    for (const [key, value] of headers) out[key] = value
    return out
  }
  for (const [key, value] of Object.entries(headers)) out[key] = String(value)
  return out
}

async function bodyBytes(body?: AwsBody): Promise<Uint8Array | undefined> {
  if (body === undefined || body === null) return undefined
  if (typeof body === "string") return new TextEncoder().encode(body)
  if (body instanceof Uint8Array) return body
  if (body instanceof ArrayBuffer) return new Uint8Array(body)
  if (ArrayBuffer.isView(body)) return new Uint8Array(body.buffer, body.byteOffset, body.byteLength)
  if (body instanceof URLSearchParams) return new TextEncoder().encode(body.toString())
  if (typeof Blob !== "undefined" && body instanceof Blob) return new Uint8Array(await body.arrayBuffer())
  if (typeof ReadableStream !== "undefined" && body instanceof ReadableStream)
    throw new Aws4FetchError("SIGNING_FAILED", "streaming bodies must be signed with unsignedPayload", {
      detail: { bodyType: "ReadableStream" },
    })
  return new TextEncoder().encode(String(body))
}

const DEFAULT_SIGNED_HEADERS = new Set(["content-type", "host", "x-amz-date", "x-amz-security-token", "x-amz-content-sha256"])

/**
 * AWS Signature Version 4 signer. Implements the canonical request /
 * string-to-sign / signing-key derivation from the SigV4 specification, for
 * both header signing and query-string presigning.
 */
export class AwsV4Signer {
  readonly method: string
  readonly url: URL
  readonly region: string
  readonly service: string
  readonly datetime: Date
  readonly credentials: AwsCredentials
  readonly headers: Record<string, string>
  private readonly init: AwsV4SignerInit
  private readonly body: Uint8Array | undefined
  private payloadHash: string
  private cached?: { canonicalRequest: string; stringToSign: string; signature: string; signedHeaders: string }

  private constructor(init: AwsV4SignerInit, url: URL, body: Uint8Array | undefined) {
    this.init = init
    this.method = (init.method ?? "GET").toUpperCase()
    this.url = url
    this.region = init.region ?? "us-east-1"
    this.service = init.service ?? "s3"
    this.datetime = init.datetime ?? new Date()
    this.credentials = {
      accessKeyId: init.accessKeyId,
      secretAccessKey: init.secretAccessKey,
      sessionToken: init.sessionToken,
    }
    this.body = body
    this.headers = toHeaderRecord(init.headers)
    this.payloadHash = init.unsignedPayload
      ? "UNSIGNED-PAYLOAD"
      : body && body.byteLength > 0
        ? sha256Hex(body)
        : EMPTY_PAYLOAD_SHA256
  }

  static async create(init: AwsV4SignerInit): Promise<AwsV4Signer> {
    if (!init.accessKeyId || !init.secretAccessKey)
      throw new Aws4FetchError("MISSING_CREDENTIALS", "accessKeyId and secretAccessKey are required")
    let url: URL
    try {
      url = new URL(init.url)
    } catch (cause) {
      throw new Aws4FetchError("INVALID_URL", `invalid URL: ${init.url}`, { cause })
    }
    return new AwsV4Signer(init, url, await bodyBytes(init.body))
  }

  private get timestamp() {
    return amzDate(this.datetime)
  }

  get scope(): string {
    return `${this.timestamp.short}/${this.region}/${this.service}/aws4_request`
  }

  private buildHeaders(extra: Record<string, string> = {}): Record<string, string> {
    const headers: Record<string, string> = { ...this.headers, ...extra }
    const lower = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]))
    if (!lower.has("host")) headers["host"] = this.init.host ?? this.url.host
    if (!lower.has("x-amz-date")) headers["x-amz-date"] = this.timestamp.long
    if (this.credentials.sessionToken && !lower.has("x-amz-security-token"))
      headers["x-amz-security-token"] = this.credentials.sessionToken
    if (this.service === "s3" && !lower.has("x-amz-content-sha256")) headers["x-amz-content-sha256"] = this.payloadHash
    return headers
  }

  canonicalRequest(): { canonicalRequest: string; signedHeaders: string } {
    const headers = this.buildHeaders()
    const selected: Record<string, string> = {}
    for (const [name, value] of Object.entries(headers)) {
      const lower = name.toLowerCase()
      if (this.init.allHeaders || DEFAULT_SIGNED_HEADERS.has(lower) || lower.startsWith("x-amz-")) selected[lower] = value
    }
    if (!selected["host"]) selected["host"] = this.init.host ?? this.url.host
    const { canonical, signedHeaders } = canonicalHeaders(selected)
    const query = canonicalQuery(parseQuery(this.url.search))
    const path = canonicalPath(this.url.pathname, this.init.singleEncode !== false)
    const canonicalRequest = [this.method, path, query, canonical, signedHeaders, this.payloadHash].join("\n")
    return { canonicalRequest, signedHeaders }
  }

  private compute() {
    if (this.cached) return this.cached
    const { canonicalRequest, signedHeaders } = this.canonicalRequest()
    const stringToSign = [ALGORITHM, this.timestamp.long, this.scope, sha256Hex(canonicalRequest)].join("\n")
    const dateKey = hmac(`AWS4${this.credentials.secretAccessKey}`, this.timestamp.short)
    const regionKey = hmac(dateKey, this.region)
    const serviceKey = hmac(regionKey, this.service)
    const signingKey = hmac(serviceKey, "aws4_request")
    const signature = Buffer.from(hmac(signingKey, stringToSign)).toString("hex")
    this.cached = { canonicalRequest, stringToSign, signature, signedHeaders }
    return this.cached
  }

  get signature(): string {
    return this.compute().signature
  }

  stringToSign(): string {
    return this.compute().stringToSign
  }

  /** Signs the request in place and returns the wire-ready request. */
  async sign(): Promise<SignedRequest> {
    if (this.init.signQuery) {
      const url = await this.presign(this.init.expiresIn ?? 86400)
      return { method: this.method, url, headers: { ...this.buildHeaders() }, body: this.init.body }
    }
    const { signature, signedHeaders } = this.compute()
    const headers = this.buildHeaders()
    headers["authorization"] =
      `${ALGORITHM} Credential=${this.credentials.accessKeyId}/${this.scope}, ` +
      `SignedHeaders=${signedHeaders}, Signature=${signature}`
    return { method: this.method, url: this.url.toString(), headers, body: this.init.body }
  }

  /**
   * Returns a presigned URL carrying the signature in the query string.
   *
   * Presigned requests only sign headers that the caller will actually send
   * (`host` plus any explicitly provided header), and use `UNSIGNED-PAYLOAD`
   * because the body is not part of the signed URL.
   */
  async presign(expiresIn = 86400): Promise<string> {
    if (expiresIn < 1 || expiresIn > 604800)
      throw new Aws4FetchError("SIGNING_FAILED", "presign expiry must be between 1 and 604800 seconds", {
        detail: { expiresIn },
      })
    const url = new URL(this.url.toString())
    const pairs = parseQuery(url.search)
    pairs.push({ key: "X-Amz-Algorithm", value: ALGORITHM })
    pairs.push({ key: "X-Amz-Credential", value: `${this.credentials.accessKeyId}/${this.scope}` })
    pairs.push({ key: "X-Amz-Date", value: this.timestamp.long })
    pairs.push({ key: "X-Amz-Expires", value: String(expiresIn) })
    if (this.credentials.sessionToken) pairs.push({ key: "X-Amz-Security-Token", value: this.credentials.sessionToken })

    const signable: Record<string, string> = { host: this.init.host ?? url.host }
    for (const [name, value] of Object.entries(this.headers)) {
      const lower = name.toLowerCase()
      if (lower === "host" || lower === "x-amz-date" || lower === "x-amz-content-sha256") continue
      signable[lower] = value
    }
    const { canonical, signedHeaders } = canonicalHeaders(signable)
    pairs.push({ key: "X-Amz-SignedHeaders", value: signedHeaders })

    const query = canonicalQuery(pairs)
    const path = canonicalPath(url.pathname, this.init.singleEncode !== false)
    const payloadHash = "UNSIGNED-PAYLOAD"
    const canonicalRequest = [this.method, path, query, canonical, signedHeaders, payloadHash].join("\n")
    const stringToSign = [ALGORITHM, this.timestamp.long, this.scope, sha256Hex(canonicalRequest)].join("\n")
    const dateKey = hmac(`AWS4${this.credentials.secretAccessKey}`, this.timestamp.short)
    const signingKey = hmac(hmac(hmac(dateKey, this.region), this.service), "aws4_request")
    const signature = Buffer.from(hmac(signingKey, stringToSign)).toString("hex")
    url.search = `${query}&X-Amz-Signature=${signature}`
    return url.toString()
  }

  /** Convenience wrapper used by `AwsClient.sign`. */
  async toRequest(): Promise<Request> {
    const signed = await this.sign()
    const headers = new Headers()
    for (const [key, value] of Object.entries(signed.headers)) headers.set(key, value)
    return new Request(signed.url, {
      method: signed.method,
      headers,
      body: this.method === "GET" || this.method === "HEAD" ? undefined : (signed.body as unknown as BodyInit | null),
    })
  }
}

export { uriEncode }
