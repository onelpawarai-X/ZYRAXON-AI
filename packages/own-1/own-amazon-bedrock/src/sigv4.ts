// Copyright (c) 2026 onelpawarai. All rights reserved.

import { createHash, createHmac } from "node:crypto"

export interface AwsCredentials {
  accessKeyId: string
  secretAccessKey: string
  sessionToken?: string
}

export interface SignOptions {
  method: string
  url: string
  headers: Record<string, string>
  body?: string
  region: string
  service?: string
  credentials: AwsCredentials
  now?: Date
}

function sha256Hex(data: string): string {
  return createHash("sha256").update(data, "utf8").digest("hex")
}

function hmac(key: string | Buffer, data: string): Buffer {
  return createHmac("sha256", key).update(data, "utf8").digest()
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
}

function canonicalQuery(url: URL): string {
  const entries: Array<[string, string]> = []
  url.searchParams.forEach((value, key) => entries.push([key, value]))
  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return entries.map(([key, value]) => `${encodeRfc3986(key)}=${encodeRfc3986(value)}`).join("&")
}

function canonicalUri(url: URL): string {
  if (!url.pathname || url.pathname === "/") return "/"
  return url.pathname
    .split("/")
    .map((segment) => encodeRfc3986(decodeURIComponent(segment)))
    .join("/")
}

function amzDate(now: Date): { date: string; timestamp: string } {
  const iso = now.toISOString().replace(/[:-]|\.\d{3}/g, "")
  return { date: iso.slice(0, 8), timestamp: iso }
}

/**
 * AWS Signature Version 4 for arbitrary HTTP requests, implemented with
 * node:crypto only. Returns the headers that must be added to the request.
 */
export function signRequest(options: SignOptions): Record<string, string> {
  const service = options.service ?? "bedrock"
  const now = options.now ?? new Date()
  const { date, timestamp } = amzDate(now)
  const url = new URL(options.url)
  const payloadHash = sha256Hex(options.body ?? "")

  const headers: Record<string, string> = { ...options.headers, host: url.host }
  headers["x-amz-date"] = timestamp
  headers["x-amz-content-sha256"] = payloadHash
  if (options.credentials.sessionToken) headers["x-amz-security-token"] = options.credentials.sessionToken

  const sortedHeaderNames = Object.keys(headers)
    .map((name) => name.toLowerCase())
    .sort()
  const canonicalHeaders = sortedHeaderNames
    .map((name) => {
      const original = Object.keys(headers).find((key) => key.toLowerCase() === name) ?? name
      return `${name}:${String(headers[original]).trim().replace(/\s+/g, " ")}\n`
    })
    .join("")
  const signedHeaders = sortedHeaderNames.join(";")

  const canonicalRequest = [
    options.method.toUpperCase(),
    canonicalUri(url),
    canonicalQuery(url),
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n")

  const credentialScope = `${date}/${options.region}/${service}/aws4_request`
  const stringToSign = ["AWS4-HMAC-SHA256", timestamp, credentialScope, sha256Hex(canonicalRequest)].join("\n")

  const kDate = hmac(`AWS4${options.credentials.secretAccessKey}`, date)
  const kRegion = hmac(kDate, options.region)
  const kService = hmac(kRegion, service)
  const kSigning = hmac(kService, "aws4_request")
  const signature = createHmac("sha256", kSigning).update(stringToSign, "utf8").digest("hex")

  return {
    ...headers,
    authorization: `AWS4-HMAC-SHA256 Credential=${options.credentials.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  }
}

/** Reads credentials from the standard AWS environment variables. */
export function credentialsFromEnv(env: Record<string, string | undefined> = process.env): AwsCredentials | undefined {
  const accessKeyId = env.AWS_ACCESS_KEY_ID
  const secretAccessKey = env.AWS_SECRET_ACCESS_KEY
  if (!accessKeyId || !secretAccessKey) return undefined
  return { accessKeyId, secretAccessKey, sessionToken: env.AWS_SESSION_TOKEN }
}
