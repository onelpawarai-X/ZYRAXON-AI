// Copyright (c) 2026 onelpawarai. All rights reserved.

/** AWS credential types and the shared provider contract. */

export interface AwsCredentials {
  accessKeyId: string
  secretAccessKey: string
  sessionToken?: string
  /** Epoch milliseconds. Undefined means long-lived. */
  expiration?: number
  /** Region discovered alongside the credentials (profile / IMDS). */
  region?: string
}

export type CredentialProvider = (options?: { abortSignal?: AbortSignal }) => Promise<AwsCredentials>

export class CredentialsError extends Error {
  readonly provider: string
  constructor(provider: string, message: string, options: { cause?: unknown } = {}) {
    super(`[${provider}] ${message}`, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = "CredentialsError"
    this.provider = provider
  }
}

export function isExpired(credentials: AwsCredentials, skewMs = 60_000): boolean {
  if (!credentials.expiration) return false
  return credentials.expiration - skewMs <= Date.now()
}

/** Wraps a provider with in-memory caching and expiry-aware refresh. */
export function memoizeProvider(provider: CredentialProvider, options: { refreshWindowMs?: number } = {}): CredentialProvider {
  let cached: AwsCredentials | undefined
  let inflight: Promise<AwsCredentials> | undefined
  return async (callOptions) => {
    const skew = options.refreshWindowMs ?? 60_000
    if (cached && !isExpired(cached, skew)) return cached
    if (inflight) return inflight
    inflight = provider(callOptions)
      .then((credentials) => {
        cached = credentials
        return credentials
      })
      .finally(() => {
        inflight = undefined
      })
    return inflight
  }
}
