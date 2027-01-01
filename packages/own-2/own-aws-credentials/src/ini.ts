// Copyright (c) 2027 onelpawarai. All rights reserved.

import { readFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"
import { CredentialsError, type AwsCredentials, type CredentialProvider } from "./types.ts"

export interface IniProfile {
  name: string
  values: Record<string, string>
}

/** Parses AWS config/credentials ini files (profiles, comments, nested sections). */
export function parseIni(text: string): IniProfile[] {
  const profiles: IniProfile[] = []
  let current: IniProfile | undefined
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (line === "" || line.startsWith("#") || line.startsWith(";")) continue
    const section = /^\[(.+)\]$/.exec(line)
    if (section) {
      const name = section[1]!.trim().replace(/^profile\s+/, "")
      current = { name, values: {} }
      profiles.push(current)
      continue
    }
    if (!current) continue
    const separator = line.indexOf("=")
    if (separator === -1) continue
    const key = line.slice(0, separator).trim()
    const value = line.slice(separator + 1).trim()
    current.values[key] = value
  }
  return profiles
}

export function defaultConfigPaths(env: NodeJS.ProcessEnv = process.env): { config: string; credentials: string } {
  const home = env.HOME ?? env.USERPROFILE ?? homedir()
  return {
    config: env.AWS_CONFIG_FILE ?? join(home, ".aws", "config"),
    credentials: env.AWS_SHARED_CREDENTIALS_FILE ?? join(home, ".aws", "credentials"),
  }
}

async function readIfExists(path: string): Promise<string> {
  try {
    return await readFile(path, "utf8")
  } catch {
    return ""
  }
}

/** Merges credentials + config profiles, config first for non-key settings. */
export async function loadProfiles(
  paths: { config: string; credentials: string } = defaultConfigPaths(),
): Promise<Map<string, Record<string, string>>> {
  const merged = new Map<string, Record<string, string>>()
  for (const path of [paths.config, paths.credentials]) {
    const text = await readIfExists(path)
    for (const profile of parseIni(text)) {
      merged.set(profile.name, { ...(merged.get(profile.name) ?? {}), ...profile.values })
    }
  }
  return merged
}

export function fromIni(options: {
  profile?: string
  env?: NodeJS.ProcessEnv
  paths?: { config: string; credentials: string }
} = {}): CredentialProvider {
  return async () => {
    const env = options.env ?? process.env
    const profileName = options.profile ?? env.AWS_PROFILE ?? env.AWS_DEFAULT_PROFILE ?? "default"
    const paths = options.paths ?? defaultConfigPaths(env)
    const profiles = await loadProfiles(paths)
    const profile = profiles.get(profileName)
    if (!profile) throw new CredentialsError("fromIni", `profile "${profileName}" not found in ${paths.config} or ${paths.credentials}`)
    if (!profile.aws_access_key_id || !profile.aws_secret_access_key)
      throw new CredentialsError("fromIni", `profile "${profileName}" has no access key`)
    return {
      accessKeyId: profile.aws_access_key_id,
      secretAccessKey: profile.aws_secret_access_key,
      sessionToken: profile.aws_session_token,
      region: profile.region,
    }
  }
}

export function fromEnv(env: NodeJS.ProcessEnv = process.env): CredentialProvider {
  return async () => {
    const accessKeyId = env.AWS_ACCESS_KEY_ID
    const secretAccessKey = env.AWS_SECRET_ACCESS_KEY
    if (!accessKeyId || !secretAccessKey)
      throw new CredentialsError("fromEnv", "AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY must be set")
    return {
      accessKeyId,
      secretAccessKey,
      sessionToken: env.AWS_SESSION_TOKEN,
      region: env.AWS_REGION ?? env.AWS_DEFAULT_REGION,
    }
  }
}
