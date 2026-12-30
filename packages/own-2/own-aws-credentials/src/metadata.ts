// Copyright (c) 2026 onelpawarai. All rights reserved.

import { CredentialsError, type AwsCredentials, type CredentialProvider } from "./types.ts"

const DEFAULT_ECS_HOST = "http://169.254.170.2"
const DEFAULT_IMDS_HOST = "http://169.254.169.254"

async function fetchJson(url: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<unknown> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), init.timeoutMs ?? 1_000)
  try {
    const response = await fetch(url, { ...init, signal: init.signal ?? controller.signal })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return await response.json()
  } finally {
    clearTimeout(timer)
  }
}

/** ECS/EC2 container task-role credentials from `AWS_CONTAINER_CREDENTIALS_*`. */
export function fromContainerMetadata(env: NodeJS.ProcessEnv = process.env): CredentialProvider {
  return async () => {
    const relative = env.AWS_CONTAINER_CREDENTIALS_RELATIVE_URI
    const full = env.AWS_CONTAINER_CREDENTIALS_FULL_URI
    const url = relative ? `${DEFAULT_ECS_HOST}${relative}` : full
    if (!url) throw new CredentialsError("fromContainerMetadata", "no container credentials URI configured")
    const headers: Record<string, string> = {}
    if (env.AWS_CONTAINER_AUTHORIZATION_TOKEN) headers.authorization = env.AWS_CONTAINER_AUTHORIZATION_TOKEN
    const data = (await fetchJson(url, { headers, timeoutMs: 2_000 })) as {
      AccessKeyId: string
      SecretAccessKey: string
      Token?: string
      Expiration?: string
    }
    if (!data.AccessKeyId || !data.SecretAccessKey)
      throw new CredentialsError("fromContainerMetadata", "container metadata returned no credentials")
    return {
      accessKeyId: data.AccessKeyId,
      secretAccessKey: data.SecretAccessKey,
      sessionToken: data.Token,
      expiration: data.Expiration ? Date.parse(data.Expiration) : undefined,
    }
  }
}

/** EC2 instance role credentials via IMDSv2 (token-first, IMDSv1 fallback). */
export function fromInstanceMetadata(options: {
  host?: string
  roleName?: string
  fetch?: typeof globalThis.fetch
} = {}): CredentialProvider {
  const host = options.host ?? DEFAULT_IMDS_HOST
  return async (callOptions) => {
    const doFetch = options.fetch ?? fetch
    const headers: Record<string, string> = {}
    let token: string | undefined
    try {
      const tokenResponse = await doFetch(`${host}/latest/api/token`, {
        method: "PUT",
        headers: { "x-aws-ec2-metadata-token-ttl-seconds": "21600" },
        signal: callOptions?.abortSignal ?? AbortSignal.timeout(1_000),
      })
      if (tokenResponse.ok) token = await tokenResponse.text()
    } catch {
      token = undefined
    }
    if (token) headers["x-aws-ec2-metadata-token"] = token

    const roleName =
      options.roleName ??
      (await (async () => {
        const response = await doFetch(`${host}/latest/meta-data/iam/security-credentials/`, {
          headers,
          signal: callOptions?.abortSignal ?? AbortSignal.timeout(1_000),
        })
        if (!response.ok) throw new CredentialsError("fromInstanceMetadata", `role listing failed: HTTP ${response.status}`)
        const text = (await response.text()).trim().split("\n")[0]
        if (!text) throw new CredentialsError("fromInstanceMetadata", "no instance role attached")
        return text
      })())

    const response = await doFetch(`${host}/latest/meta-data/iam/security-credentials/${roleName}`, {
      headers,
      signal: callOptions?.abortSignal ?? AbortSignal.timeout(1_000),
    })
    if (!response.ok) throw new CredentialsError("fromInstanceMetadata", `credentials failed: HTTP ${response.status}`)
    const data = (await response.json()) as {
      AccessKeyId: string
      SecretAccessKey: string
      Token?: string
      Expiration?: string
    }
    return {
      accessKeyId: data.AccessKeyId,
      secretAccessKey: data.SecretAccessKey,
      sessionToken: data.Token,
      expiration: data.Expiration ? Date.parse(data.Expiration) : undefined,
    }
  }
}

/** Region lookup from IMDS when `AWS_REGION` is not set. */
export async function regionFromInstanceMetadata(host = DEFAULT_IMDS_HOST): Promise<string | undefined> {
  try {
    const response = await fetch(`${host}/latest/meta-data/placement/region`, { signal: AbortSignal.timeout(1_000) })
    if (!response.ok) return undefined
    return (await response.text()).trim() || undefined
  } catch {
    return undefined
  }
}

export interface StsAssumeRoleOptions {
  roleArn: string
  roleSessionName?: string
  externalId?: string
  durationSeconds?: number
  endpoint?: string
  region?: string
  sts?: (request: {
    url: string
    body: string
    headers: Record<string, string>
  }) => Promise<{ status: number; body: string }>
  fetch?: typeof globalThis.fetch
}

export function parseAssumeRoleXml(xml: string): AwsCredentials & { assumedRoleId?: string } {
  const pick = (tag: string): string | undefined => {
    const match = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(xml)
    return match?.[1]
  }
  const accessKeyId = pick("AccessKeyId")
  const secretAccessKey = pick("SecretAccessKey")
  if (!accessKeyId || !secretAccessKey) throw new CredentialsError("assumeRole", "STS response did not include credentials")
  const expiration = pick("Expiration")
  return {
    accessKeyId,
    secretAccessKey,
    sessionToken: pick("SessionToken"),
    expiration: expiration ? Date.parse(expiration) : undefined,
    assumedRoleId: pick("AssumedRoleId"),
  }
}

/**
 * Exchanges long-lived credentials for temporary role credentials using a
 * SigV4-signed `AssumeRole` call (no SDK).
 */
export function assumeRole(
  options: StsAssumeRoleOptions & { source: CredentialProvider },
): CredentialProvider {
  return async (callOptions) => {
    const source = await options.source(callOptions)
    const region = options.region ?? source.region ?? process.env.AWS_REGION ?? "us-east-1"
    const endpoint = options.endpoint ?? `https://sts.${region}.amazonaws.com`
    const body = new URLSearchParams({
      Action: "AssumeRole",
      Version: "2011-06-15",
      RoleArn: options.roleArn,
      RoleSessionName: options.roleSessionName ?? `zyraxon-${Date.now()}`,
      ...(options.externalId ? { ExternalId: options.externalId } : {}),
      ...(options.durationSeconds ? { DurationSeconds: String(options.durationSeconds) } : {}),
    }).toString()

    const request = options.sts
      ? await options.sts({ url: endpoint, body, headers: { "content-type": "application/x-www-form-urlencoded" } })
      : await signedStsRequest({
          url: endpoint,
          body,
          region,
          credentials: source,
          fetch: options.fetch ?? fetch,
          abortSignal: callOptions?.abortSignal,
        })

    if (request.status >= 400)
      throw new CredentialsError("assumeRole", `STS AssumeRole failed: HTTP ${request.status} ${request.body.slice(0, 400)}`)
    const parsed = parseAssumeRoleXml(request.body)
    return { ...parsed, region }
  }
}

async function signedStsRequest(options: {
  url: string
  body: string
  region: string
  credentials: AwsCredentials
  fetch: typeof globalThis.fetch
  abortSignal?: AbortSignal
}): Promise<{ status: number; body: string }> {
  const { AwsV4Signer } = await import("@zyraxon-ai/own-aws4fetch")
  const signer = await AwsV4Signer.create({
    accessKeyId: options.credentials.accessKeyId,
    secretAccessKey: options.credentials.secretAccessKey,
    sessionToken: options.credentials.sessionToken,
    service: "sts",
    region: options.region,
    method: "POST",
    url: options.url,
    headers: { "content-type": "application/x-www-form-urlencoded; charset=utf-8" },
    body: options.body,
  })
  const signed = await signer.sign()
  const response = await options.fetch(signed.url, {
    method: "POST",
    headers: signed.headers,
    body: options.body,
    signal: options.abortSignal,
  })
  return { status: response.status, body: await response.text() }
}
