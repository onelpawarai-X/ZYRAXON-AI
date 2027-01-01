// Copyright (c) 2027 onelpawarai. All rights reserved.

import { fromEnv, fromIni } from "./ini.ts"
import { assumeRole, fromContainerMetadata, fromInstanceMetadata, regionFromInstanceMetadata } from "./metadata.ts"
import { CredentialsError, memoizeProvider, type AwsCredentials, type CredentialProvider } from "./types.ts"

export * from "./types.ts"
export * from "./ini.ts"
export * from "./metadata.ts"

export interface DefaultProviderOptions {
  profile?: string
  env?: NodeJS.ProcessEnv
  roleArn?: string
  roleSessionName?: string
  externalId?: string
  /** Disable network-based providers (deterministic tests, air-gapped runs). */
  disableMetadata?: boolean
  metadataHost?: string
  paths?: { config: string; credentials: string }
}

/** Standard AWS chain: env → shared profile → web identity → ECS → IMDS. */
export function defaultProvider(options: DefaultProviderOptions = {}): CredentialProvider {
  const env = options.env ?? process.env
  const providers: Array<{ name: string; provider: CredentialProvider }> = [
    { name: "fromEnv", provider: fromEnv(env) },
    { name: "fromIni", provider: fromIni({ profile: options.profile, env, paths: options.paths }) },
  ]
  if (!options.disableMetadata) {
    if (env.AWS_CONTAINER_CREDENTIALS_RELATIVE_URI || env.AWS_CONTAINER_CREDENTIALS_FULL_URI)
      providers.push({ name: "fromContainerMetadata", provider: fromContainerMetadata(env) })
    providers.push({ name: "fromInstanceMetadata", provider: fromInstanceMetadata({ host: options.metadataHost }) })
  }

  const base: CredentialProvider = async (callOptions) => {
    const errors: string[] = []
    for (const { name, provider } of providers) {
      try {
        const credentials = await provider(callOptions)
        if (credentials.region) return credentials
        const region = env.AWS_REGION ?? env.AWS_DEFAULT_REGION ?? (options.disableMetadata ? undefined : await regionFromInstanceMetadata(options.metadataHost))
        return { ...credentials, region }
      } catch (error) {
        errors.push(`${name}: ${(error as Error).message}`)
      }
    }
    throw new CredentialsError("defaultProvider", `no credentials found (${errors.join(" | ")})`)
  }

  const cached = memoizeProvider(base)
  if (!options.roleArn) return cached
  return memoizeProvider(
    assumeRole({
      roleArn: options.roleArn,
      roleSessionName: options.roleSessionName,
      externalId: options.externalId,
      source: cached,
      region: env.AWS_REGION ?? env.AWS_DEFAULT_REGION,
    }),
  )
}

/** Validates that credentials carry a usable key pair. */
export function assertCredentials(credentials: AwsCredentials): AwsCredentials {
  if (!credentials.accessKeyId || !credentials.secretAccessKey)
    throw new CredentialsError("assertCredentials", "credentials are missing accessKeyId/secretAccessKey")
  return credentials
}
