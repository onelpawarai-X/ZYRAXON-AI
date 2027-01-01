// Copyright (c) 2027 onelpawarai. All rights reserved.

import { readFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"
import {
  GoogleAuthError,
  decodeJwt,
  signJwt,
  verifyClaims,
  verifyJwtSignature,
  withExpiry,
  type GoogleCredentials,
  type ServiceAccountCredentials,
  type TokenResponse,
  type UserCredentials,
} from "./jwt.ts"

export * from "./jwt.ts"

export interface GoogleAuthOptions {
  scopes?: string | string[]
  keyFile?: string
  credentials?: GoogleCredentials
  projectId?: string
  /** Custom token endpoint (tests, private gateways). */
  tokenUrl?: string
  metadataHost?: string
  fetch?: typeof globalThis.fetch
  /** Skip the metadata server step (deterministic environments). */
  disableMetadata?: boolean
}

export interface RequestOptions {
  url: string
  method?: string
  headers?: Record<string, string>
  body?: BodyInit | null
  /** Overrides `scopes` for this call. */
  scopes?: string | string[]
  responseType?: "json" | "text" | "arraybuffer"
  retry?: boolean
  timeoutMs?: number
}

const DEFAULT_METADATA_HOST = "http://metadata.google.internal"
const DEFAULT_TOKEN_URL = "https://oauth2.googleapis.com/token"

function isServiceAccount(credentials: GoogleCredentials): credentials is ServiceAccountCredentials {
  return Boolean((credentials as ServiceAccountCredentials).client_email && (credentials as ServiceAccountCredentials).private_key)
}

/**
 * Google Application Default Credentials client: service accounts (JWT grant),
 * authorized user refresh tokens and the GCE metadata server, with token caching.
 */
export class GoogleAuth {
  readonly scopes: string[]
  readonly projectId?: string
  private credentials?: GoogleCredentials
  private cachedToken?: TokenResponse
  private readonly options: GoogleAuthOptions
  private readonly fetchImpl: typeof globalThis.fetch

  constructor(options: GoogleAuthOptions = {}) {
    this.options = options
    this.scopes = options.scopes ? (Array.isArray(options.scopes) ? options.scopes : [options.scopes]) : []
    this.projectId = options.projectId
    this.credentials = options.credentials
    this.fetchImpl = options.fetch ?? fetch
  }

  get tokenUrl(): string {
    if (this.options.tokenUrl) return this.options.tokenUrl
    if (this.credentials && isServiceAccount(this.credentials) && this.credentials.token_uri) return this.credentials.token_uri
    return DEFAULT_TOKEN_URL
  }

  /** Resolves credentials from options → key file → ADC env → well-known file. */
  async getCredentials(): Promise<GoogleCredentials> {
    if (this.credentials) return this.credentials
    const env = process.env
    if (env.GOOGLE_APPLICATION_CREDENTIALS) {
      this.credentials = await readCredentialsFile(env.GOOGLE_APPLICATION_CREDENTIALS)
      return this.credentials
    }
    if (this.options.keyFile) {
      this.credentials = await readCredentialsFile(this.options.keyFile)
      return this.credentials
    }
    if (env.GOOGLE_CLOUD_PROJECT && env.GOOGLE_APPLICATION_CREDENTIALS_JSON) {
      this.credentials = JSON.parse(env.GOOGLE_APPLICATION_CREDENTIALS_JSON) as GoogleCredentials
      return this.credentials
    }
    const wellKnown = join(env.HOME ?? homedir(), ".config", "gcloud", "application_default_credentials.json")
    try {
      this.credentials = await readCredentialsFile(wellKnown)
      return this.credentials
    } catch {
      // fall through to metadata
    }
    if (!this.options.disableMetadata) {
      const onGce = await this.detectGce()
      if (onGce) return { type: "metadata" } as unknown as GoogleCredentials
    }
    throw new GoogleAuthError("could not load the default credentials")
  }

  private async detectGce(): Promise<boolean> {
    try {
      const response = await this.fetchImpl(`${this.options.metadataHost ?? DEFAULT_METADATA_HOST}/computeMetadata/v1/project/project-id`, {
        headers: { "metadata-flavor": "Google" },
        signal: AbortSignal.timeout(1_000),
      })
      return response.ok
    } catch {
      return false
    }
  }

  async getProjectId(): Promise<string | undefined> {
    if (this.projectId) return this.projectId
    if (process.env.GOOGLE_CLOUD_PROJECT) return process.env.GOOGLE_CLOUD_PROJECT
    const credentials = await this.getCredentials().catch(() => undefined)
    if (credentials && "project_id" in credentials && credentials.project_id) return credentials.project_id
    if (this.options.disableMetadata) return undefined
    try {
      const response = await this.fetchImpl(`${this.options.metadataHost ?? DEFAULT_METADATA_HOST}/computeMetadata/v1/project/project-id`, {
        headers: { "metadata-flavor": "Google" },
        signal: AbortSignal.timeout(1_000),
      })
      return response.ok ? (await response.text()).trim() : undefined
    } catch {
      return undefined
    }
  }

  private tokenIsValid(): boolean {
    return Boolean(this.cachedToken?.access_token && (this.cachedToken.expiry_date ?? 0) - 60_000 > Date.now())
  }

  async getAccessToken(scopes?: string | string[]): Promise<TokenResponse> {
    if (this.tokenIsValid()) return this.cachedToken!
    const credentials = await this.getCredentials()
    const requestedScopes = scopes ? (Array.isArray(scopes) ? scopes : [scopes]) : this.scopes
    let token: TokenResponse
    if (isServiceAccount(credentials)) token = await this.serviceAccountToken(credentials, requestedScopes)
    else if ((credentials as UserCredentials).refresh_token) token = await this.refreshUserToken(credentials as UserCredentials)
    else if ((credentials as { type?: string }).type === "metadata") token = await this.metadataToken()
    else throw new GoogleAuthError("unsupported credentials type")
    this.cachedToken = token
    return token
  }

  private async serviceAccountToken(credentials: ServiceAccountCredentials, scopes: string[]): Promise<TokenResponse> {
    const now = Math.floor(Date.now() / 1000)
    const assertion = signJwt(
      {
        iss: credentials.client_email,
        scope: scopes.join(" "),
        aud: this.tokenUrl,
        iat: now,
        exp: now + 3600,
      },
      credentials.private_key,
      credentials.private_key_id,
    )
    const response = await this.fetchImpl(this.tokenUrl, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }).toString(),
    })
    if (!response.ok) throw new GoogleAuthError(`token exchange failed: HTTP ${response.status} ${await response.text()}`, { status: response.status })
    return withExpiry((await response.json()) as TokenResponse)
  }

  private async refreshUserToken(credentials: UserCredentials): Promise<TokenResponse> {
    const response = await this.fetchImpl(this.tokenUrl, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        client_id: credentials.client_id,
        client_secret: credentials.client_secret,
        refresh_token: credentials.refresh_token!,
      }).toString(),
    })
    if (!response.ok) throw new GoogleAuthError(`refresh failed: HTTP ${response.status}`, { status: response.status })
    return withExpiry((await response.json()) as TokenResponse)
  }

  private async metadataToken(): Promise<TokenResponse> {
    const response = await this.fetchImpl(
      `${this.options.metadataHost ?? DEFAULT_METADATA_HOST}/computeMetadata/v1/instance/service-accounts/default/token`,
      { headers: { "metadata-flavor": "Google" }, signal: AbortSignal.timeout(2_000) },
    )
    if (!response.ok) throw new GoogleAuthError(`metadata token failed: HTTP ${response.status}`, { status: response.status })
    return withExpiry((await response.json()) as TokenResponse)
  }

  /** Performs an authenticated request, refreshing the token once on 401. */
  async request<T = unknown>(options: RequestOptions): Promise<{ status: number; headers: Headers; data: T }> {
    const send = async (token: string) => {
      const controller = new AbortController()
      const timer = options.timeoutMs ? setTimeout(() => controller.abort(), options.timeoutMs) : undefined
      try {
        return await this.fetchImpl(options.url, {
          method: options.method ?? "GET",
          headers: { ...(options.headers ?? {}), authorization: `Bearer ${token}` },
          body: options.body,
          signal: controller.signal,
        })
      } finally {
        if (timer) clearTimeout(timer)
      }
    }
    let response = await send((await this.getAccessToken(options.scopes)).access_token)
    if (response.status === 401 && options.retry !== false) {
      this.cachedToken = undefined
      response = await send((await this.getAccessToken(options.scopes)).access_token)
    }
    const data =
      options.responseType === "text"
        ? ((await response.text()) as unknown as T)
        : options.responseType === "arraybuffer"
          ? ((await response.arrayBuffer()) as unknown as T)
          : response.status === 204
            ? (undefined as T)
            : ((await response.json()) as T)
    return { status: response.status, headers: response.headers, data }
  }

  /** Verifies a Google-issued ID token signature and claims. */
  async verifyIdToken(
    idToken: string,
    options: { audience?: string; jwksUrl?: string; fetch?: typeof globalThis.fetch } = {},
  ): Promise<ReturnType<typeof decodeJwt>["payload"]> {
    const decoded = decodeJwt(idToken)
    const jwksUrl = options.jwksUrl ?? "https://www.googleapis.com/oauth2/v3/certs"
    const doFetch = options.fetch ?? this.fetchImpl
    const response = await doFetch(jwksUrl)
    if (!response.ok) throw new GoogleAuthError(`failed to load JWKS: HTTP ${response.status}`)
    const jwks = (await response.json()) as { keys: Array<{ kid: string; n: string; e: string; alg?: string }> }
    const key = jwks.keys.find((candidate) => candidate.kid === decoded.header.kid) ?? jwks.keys[0]
    if (!key) throw new GoogleAuthError("no matching JWKS key")
    const publicKey = rsaPublicKeyFromJwk(key.n, key.e)
    if (!verifyJwtSignature(idToken, publicKey)) throw new GoogleAuthError("id token signature is invalid")
    verifyClaims(decoded.payload, {
      audience: options.audience,
      issuer: ["accounts.google.com", "https://accounts.google.com"],
    })
    return decoded.payload
  }
}

function rsaPublicKeyFromJwk(n: string, e: string): string {
  const rawModulus = Buffer.from(n.replace(/-/g, "+").replace(/_/g, "/"), "base64")
  // DER INTEGERs are signed: prefix 0x00 when the high bit is set.
  const modulus = rawModulus[0]! & 0x80 ? Buffer.concat([Buffer.from([0]), rawModulus]) : rawModulus
  const rawExponent = Buffer.from(e.replace(/-/g, "+").replace(/_/g, "/"), "base64")
  const exponent = rawExponent[0]! & 0x80 ? Buffer.concat([Buffer.from([0]), rawExponent]) : rawExponent
  const encodeLength = (length: number): Buffer => {
    if (length < 0x80) return Buffer.from([length])
    const bytes: number[] = []
    let value = length
    while (value > 0) {
      bytes.unshift(value & 0xff)
      value >>= 8
    }
    return Buffer.from([0x80 | bytes.length, ...bytes])
  }
  const der = (tag: number, content: Buffer): Buffer => Buffer.concat([Buffer.from([tag]), encodeLength(content.length), content])
  const rsaPublicKey = der(0x30, Buffer.concat([der(0x02, modulus), der(0x02, exponent)]))
  const algorithmIdentifier = der(
    0x30,
    Buffer.concat([der(0x06, Buffer.from([0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01])), der(0x05, Buffer.alloc(0))]),
  )
  const bitString = der(0x03, Buffer.concat([Buffer.from([0x00]), rsaPublicKey]))
  const spki = der(0x30, Buffer.concat([algorithmIdentifier, bitString]))
  return `-----BEGIN PUBLIC KEY-----\n${spki.toString("base64").match(/.{1,64}/g)!.join("\n")}\n-----END PUBLIC KEY-----\n`
}

export async function readCredentialsFile(path: string): Promise<GoogleCredentials> {
  try {
    const text = await readFile(path, "utf8")
    const parsed = JSON.parse(text) as GoogleCredentials
    if (isServiceAccount(parsed) && parsed.private_key.includes("\\n")) parsed.private_key = parsed.private_key.replace(/\\n/g, "\n")
    return parsed
  } catch (error) {
    throw new GoogleAuthError(`failed to read credentials file ${path}`, { cause: error })
  }
}

export class OAuth2Client {
  readonly clientId: string
  readonly clientSecret: string
  readonly redirectUri?: string
  private tokens?: TokenResponse

  constructor(options: { clientId: string; clientSecret: string; redirectUri?: string; tokens?: TokenResponse; tokenUrl?: string; fetch?: typeof globalThis.fetch }) {
    this.clientId = options.clientId
    this.clientSecret = options.clientSecret
    this.redirectUri = options.redirectUri
    this.tokens = options.tokens
    this.tokenUrl = options.tokenUrl ?? DEFAULT_TOKEN_URL
    this.fetchImpl = options.fetch ?? fetch
  }

  private readonly tokenUrl: string
  private readonly fetchImpl: typeof globalThis.fetch

  generateAuthUrl(options: { scopes: string[]; state?: string; accessType?: "offline" | "online"; prompt?: string; codeChallenge?: string }): string {
    const params = new URLSearchParams({
      client_id: this.clientId,
      redirect_uri: this.redirectUri ?? "urn:ietf:wg:oauth:2.0:oob",
      response_type: "code",
      scope: options.scopes.join(" "),
      access_type: options.accessType ?? "offline",
      ...(options.state ? { state: options.state } : {}),
      ...(options.prompt ? { prompt: options.prompt } : {}),
      ...(options.codeChallenge ? { code_challenge: options.codeChallenge, code_challenge_method: "S256" } : {}),
    })
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`
  }

  setCredentials(tokens: TokenResponse): void {
    this.tokens = tokens
  }

  getCredentials(): TokenResponse | undefined {
    return this.tokens
  }

  async getToken(code: string): Promise<TokenResponse> {
    const response = await this.fetchImpl(this.tokenUrl, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: this.clientId,
        client_secret: this.clientSecret,
        redirect_uri: this.redirectUri ?? "urn:ietf:wg:oauth:2.0:oob",
        grant_type: "authorization_code",
      }).toString(),
    })
    if (!response.ok) throw new GoogleAuthError(`code exchange failed: HTTP ${response.status}`, { status: response.status })
    this.tokens = withExpiry((await response.json()) as TokenResponse)
    return this.tokens
  }

  async refreshAccessToken(): Promise<TokenResponse> {
    if (!this.tokens?.refresh_token) throw new GoogleAuthError("no refresh token available")
    const response = await this.fetchImpl(this.tokenUrl, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: this.clientId,
        client_secret: this.clientSecret,
        refresh_token: this.tokens.refresh_token,
        grant_type: "refresh_token",
      }).toString(),
    })
    if (!response.ok) throw new GoogleAuthError(`refresh failed: HTTP ${response.status}`, { status: response.status })
    this.tokens = { ...this.tokens, ...withExpiry((await response.json()) as TokenResponse) }
    return this.tokens
  }

  async revokeToken(token?: string): Promise<boolean> {
    const target = token ?? this.tokens?.access_token
    if (!target) return false
    const response = await this.fetchImpl(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(target)}`, { method: "POST" })
    return response.ok
  }
}

/** Convenience: authenticated fetch bound to a `GoogleAuth` instance. */
export function googleFetch(auth: GoogleAuth) {
  return async (url: string, init: RequestInit = {}): Promise<Response> => {
    const token = await auth.getAccessToken()
    const headers = new Headers(init.headers)
    headers.set("authorization", `Bearer ${token.access_token}`)
    return fetch(url, { ...init, headers })
  }
}
