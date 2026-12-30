// Copyright (c) 2026 onelpawarai. All rights reserved.

import { createSign } from "node:crypto"
import { LoadSettingError } from "@zyraxon-ai/own-provider"
import type { FetchLike } from "@zyraxon-ai/own-provider-utils"

export interface ServiceAccount {
  client_email: string
  private_key: string
  project_id?: string
  token_uri?: string
}

export interface AccessToken {
  token: string
  expiresAt: number
  scopes: string[]
}

const DEFAULT_SCOPE = "https://www.googleapis.com/auth/cloud-platform"
const DEFAULT_TOKEN_URI = "https://oauth2.googleapis.com/token"

function base64url(input: string | Uint8Array): string {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

/** Builds a signed RS256 JWT assertion for Google's OAuth2 token endpoint. */
export function buildJwtAssertion(serviceAccount: ServiceAccount, scopes: string[], now = Date.now()): string {
  const tokenUri = serviceAccount.token_uri ?? DEFAULT_TOKEN_URI
  const header = { alg: "RS256", typ: "JWT" }
  const payload = {
    iss: serviceAccount.client_email,
    scope: scopes.join(" "),
    aud: tokenUri,
    iat: Math.floor(now / 1000),
    exp: Math.floor(now / 1000) + 3600,
  }
  const unsigned = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(payload))}`
  const signer = createSign("RSA-SHA256")
  signer.update(unsigned)
  signer.end()
  const signature = signer.sign(serviceAccount.private_key)
  return `${unsigned}.${base64url(new Uint8Array(signature))}`
}

/** Caches OAuth2 access tokens until shortly before they expire. */
export class TokenProvider {
  private cached?: AccessToken
  private inflight?: Promise<AccessToken>
  private readonly fetchImpl: FetchLike
  private readonly scopes: string[]
  private readonly serviceAccount?: ServiceAccount
  private readonly staticToken?: string
  private readonly now: () => number

  constructor(options: {
    serviceAccount?: ServiceAccount
    accessToken?: string
    scopes?: string[]
    fetch?: FetchLike
    now?: () => number
  }) {
    this.serviceAccount = options.serviceAccount
    this.staticToken = options.accessToken
    this.scopes = options.scopes ?? [DEFAULT_SCOPE]
    this.fetchImpl = options.fetch ?? ((input, init) => fetch(input, init))
    this.now = options.now ?? Date.now
  }

  async getToken(): Promise<string> {
    if (this.staticToken) return this.staticToken
    if (this.cached && this.cached.expiresAt - 60_000 > this.now()) return this.cached.token
    if (this.inflight) return (await this.inflight).token
    this.inflight = this.fetchToken()
    try {
      this.cached = await this.inflight
      return this.cached.token
    } finally {
      this.inflight = undefined
    }
  }

  private async fetchToken(): Promise<AccessToken> {
    if (!this.serviceAccount) throw new LoadSettingError("Vertex AI requires a service account, access token or API key")
    const assertion = buildJwtAssertion(this.serviceAccount, this.scopes, this.now())
    const response = await this.fetchImpl(this.serviceAccount.token_uri ?? DEFAULT_TOKEN_URI, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }).toString(),
    })
    if (!response.ok) {
      throw new LoadSettingError(`Google token exchange failed with ${response.status}: ${await response.text().catch(() => "")}`)
    }
    const data = (await response.json()) as { access_token?: string; expires_in?: number }
    if (!data.access_token) throw new LoadSettingError("Google token exchange returned no access_token")
    return {
      token: data.access_token,
      expiresAt: this.now() + (data.expires_in ?? 3600) * 1000,
      scopes: this.scopes,
    }
  }

  invalidate(): void {
    this.cached = undefined
  }
}

/** Resolves credentials from env: service-account JSON, ADC file, or the metadata server. */
export async function resolveCredentials(options: {
  serviceAccount?: ServiceAccount | string
  accessToken?: string
  fetch?: FetchLike
} = {}): Promise<{ tokenProvider?: TokenProvider; serviceAccount?: ServiceAccount }> {
  if (options.accessToken) return { tokenProvider: new TokenProvider({ accessToken: options.accessToken, fetch: options.fetch }) }

  let serviceAccount: ServiceAccount | undefined
  if (options.serviceAccount) {
    serviceAccount = typeof options.serviceAccount === "string" ? (JSON.parse(options.serviceAccount) as ServiceAccount) : options.serviceAccount
  } else if (process.env.GOOGLE_VERTEX_CREDENTIALS) {
    serviceAccount = JSON.parse(process.env.GOOGLE_VERTEX_CREDENTIALS) as ServiceAccount
  } else if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    const file = Bun.file(process.env.GOOGLE_APPLICATION_CREDENTIALS)
    serviceAccount = (await file.json()) as ServiceAccount
  }
  if (serviceAccount) {
    return { serviceAccount, tokenProvider: new TokenProvider({ serviceAccount, fetch: options.fetch }) }
  }
  return {}
}

/** Fetches an access token from the GCE/GKE metadata server (last-resort ADC). */
export async function metadataServerToken(fetchImpl: FetchLike = (input, init) => fetch(input, init)): Promise<string> {
  const response = await fetchImpl("http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token", {
    headers: { "metadata-flavor": "Google" },
  })
  if (!response.ok) throw new LoadSettingError(`Metadata server token request failed: ${response.status}`)
  const data = (await response.json()) as { access_token?: string }
  if (!data.access_token) throw new LoadSettingError("Metadata server returned no access token")
  return data.access_token
}
