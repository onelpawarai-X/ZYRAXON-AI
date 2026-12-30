// Copyright (c) 2026 onelpawarai. All rights reserved.

import { createSign, createVerify } from "node:crypto"

export class GoogleAuthError extends Error {
  readonly code?: string | number
  readonly status?: number
  constructor(message: string, options: { code?: string | number; status?: number; cause?: unknown } = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = "GoogleAuthError"
    this.code = options.code
    this.status = options.status
  }
}

export interface ServiceAccountCredentials {
  client_email: string
  private_key: string
  private_key_id?: string
  project_id?: string
  type?: string
  client_id?: string
  token_uri?: string
}

export interface UserCredentials {
  client_id: string
  client_secret: string
  refresh_token?: string
  access_token?: string
  expiry_date?: number
  redirect_uris?: string[]
}

export type GoogleCredentials = ServiceAccountCredentials | UserCredentials | { type: "authorized_user" } & UserCredentials

export function base64UrlEncode(input: string | Uint8Array): string {
  const buffer = typeof input === "string" ? Buffer.from(input, "utf8") : Buffer.from(input)
  return buffer.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

export function base64UrlDecode(input: string): string {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/")
  return Buffer.from(padded, "base64").toString("utf8")
}

export interface JwtPayload {
  iss?: string
  sub?: string
  aud?: string
  iat?: number
  exp?: number
  scope?: string
  [key: string]: unknown
}

export function decodeJwt(token: string): { header: Record<string, unknown>; payload: JwtPayload; signature: string; signingInput: string } {
  const parts = token.split(".")
  if (parts.length !== 3) throw new GoogleAuthError("malformed JWT: expected 3 segments")
  return {
    header: JSON.parse(base64UrlDecode(parts[0]!)) as Record<string, unknown>,
    payload: JSON.parse(base64UrlDecode(parts[1]!)) as JwtPayload,
    signature: parts[2]!,
    signingInput: `${parts[0]}.${parts[1]}`,
  }
}

/** RS256-signed service-account assertion used for the OAuth2 JWT grant. */
export function signJwt(payload: JwtPayload, privateKey: string, keyId?: string, algorithm = "RS256"): string {
  const header = { alg: algorithm, typ: "JWT", ...(keyId ? { kid: keyId } : {}) }
  const signingInput = `${base64UrlEncode(JSON.stringify(header))}.${base64UrlEncode(JSON.stringify(payload))}`
  const signer = createSign("RSA-SHA256")
  signer.update(signingInput)
  signer.end()
  const signature = signer.sign(privateKey)
  return `${signingInput}.${base64UrlEncode(signature)}`
}

export function verifyJwtSignature(token: string, publicKey: string): boolean {
  const { signingInput, signature } = decodeJwt(token)
  const verifier = createVerify("RSA-SHA256")
  verifier.update(signingInput)
  verifier.end()
  return verifier.verify(publicKey, Buffer.from(signature.replace(/-/g, "+").replace(/_/g, "/"), "base64"))
}

/** Verifies claims (audience, issuer, expiry) on a decoded ID token payload. */
export function verifyClaims(
  payload: JwtPayload,
  options: { audience?: string | string[]; issuer?: string | string[]; clockSkewSeconds?: number } = {},
): void {
  const now = Math.floor(Date.now() / 1000)
  const skew = options.clockSkewSeconds ?? 60
  if (payload.exp !== undefined && payload.exp + skew < now) throw new GoogleAuthError("id token has expired")
  if (payload.iat !== undefined && payload.iat - skew > now) throw new GoogleAuthError("id token was issued in the future")
  if (payload.nbf !== undefined && (payload.nbf as number) - skew > now) throw new GoogleAuthError("id token is not valid yet")
  if (options.audience) {
    const audiences = Array.isArray(options.audience) ? options.audience : [options.audience]
    if (!audiences.includes(String(payload.aud))) throw new GoogleAuthError(`id token audience mismatch: ${payload.aud}`)
  }
  if (options.issuer) {
    const issuers = Array.isArray(options.issuer) ? options.issuer : [options.issuer]
    if (!issuers.includes(String(payload.iss))) throw new GoogleAuthError(`id token issuer mismatch: ${payload.iss}`)
  }
}

export interface AccessToken {
  access_token: string
  expires_in?: number
  token_type?: string
  scope?: string
  id_token?: string
  refresh_token?: string
}

export interface TokenResponse extends AccessToken {
  expiry_date?: number
}

/** Adds an absolute expiry timestamp so tokens can be cached safely. */
export function withExpiry(token: AccessToken): TokenResponse {
  return { ...token, expiry_date: token.expires_in ? Date.now() + token.expires_in * 1000 : undefined }
}
