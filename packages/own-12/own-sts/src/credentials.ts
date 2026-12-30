// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * AWS credential resolution.
 *
 * Providers are plain async functions so they compose: static, environment,
 * shared INI profiles (including `source_profile` role chains and
 * `credential_process`), ECS container credentials, EC2 IMDSv2, web identity
 * (IRSA) and assume-role. `cachedCredentials` adds expiry-aware refresh with
 * single-flight semantics, and `credentialChain` reports why every provider in
 * the chain declined.
 */
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { AwsCredentialsError, AwsValidationError } from "./errors";
import type { CredentialsProvider } from "./http";
import type { AwsCredentials } from "./sigv4";
import { StsClient, type StsClientOptions } from "./sts";

export type { CredentialsProvider };
export type Env = Record<string, string | undefined>;
export type ExecFn = (command: string) => Promise<string>;

const DEFAULT_IMDS_ENDPOINT = "http://169.254.169.254";
const DEFAULT_ECS_ENDPOINT = "http://169.254.170.2";
const DEFAULT_REFRESH_SKEW_MS = 5 * 60 * 1000;

export interface CredentialsWithExpiry extends AwsCredentials {
  expiration?: Date;
}

export interface CacheOptions {
  /** Refresh this long before the reported expiration (default 5 minutes). */
  expirationSkewMs?: number;
  /** Refresh a credential without expiry after this long. */
  refreshIntervalMs?: number;
  clock?: () => Date;
}

export interface ProviderEntry {
  name: string;
  provider: CredentialsProvider;
}

export interface DefaultChainOptions extends CacheOptions {
  env?: Env;
  profile?: string;
  region?: string;
  credentials?: AwsCredentials;
  /** Injects a STS client factory (tests, custom endpoints). */
  stsClientFactory?: (options: StsClientOptions) => StsClient;
  fetch?: typeof fetch;
  imdsEndpoint?: string;
  ecsEndpoint?: string;
  exec?: ExecFn;
  homeDir?: string;
  /** Overrides `AWS_EC2_METADATA_DISABLED`. */
  disableImds?: boolean;
}

export function normalizeCredentials(credentials: AwsCredentials): CredentialsWithExpiry {
  if (!credentials?.accessKeyId || !credentials?.secretAccessKey) {
    throw new AwsValidationError({ message: "credentials require accessKeyId and secretAccessKey" });
  }
  return {
    accessKeyId: credentials.accessKeyId,
    secretAccessKey: credentials.secretAccessKey,
    sessionToken: credentials.sessionToken,
    expiration: credentials.expiration instanceof Date ? credentials.expiration : undefined,
  };
}

export function staticCredentials(credentials: AwsCredentials): CredentialsProvider {
  const normalized = normalizeCredentials(credentials);
  return async () => ({ ...normalized });
}

export function environmentCredentials(env: Env = process.env): CredentialsProvider | undefined {
  const accessKeyId = env.AWS_ACCESS_KEY_ID ?? env.AWS_ACCESS_KEY;
  const secretAccessKey = env.AWS_SECRET_ACCESS_KEY ?? env.AWS_SECRET_KEY;
  if (!accessKeyId || !secretAccessKey) return undefined;
  const sessionToken = env.AWS_SESSION_TOKEN;
  return async () => ({ accessKeyId, secretAccessKey, sessionToken });
}

/** Parses `~/.aws/credentials`-style INI content. */
export function parseIni(content: string): Record<string, Record<string, string>> {
  const sections: Record<string, Record<string, string>> = {};
  let current: Record<string, string> | undefined;
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#") || line.startsWith(";")) continue;
    const section = /^\[(.+)]$/.exec(line);
    if (section) {
      const name = section[1]!.trim();
      current = sections[name] ?? {};
      sections[name] = current;
      continue;
    }
    if (!current) continue;
    const separator = line.indexOf("=");
    if (separator === -1) continue;
    const key = line.slice(0, separator).trim().toLowerCase();
    let value = line.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    current[key] = value;
  }
  return sections;
}

export interface ProfileConfig {
  name: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  sessionToken?: string;
  region?: string;
  roleArn?: string;
  roleSessionName?: string;
  externalId?: string;
  sourceProfile?: string;
  durationSeconds?: number;
  credentialProcess?: string;
  webIdentityTokenFile?: string;
  mfaSerial?: string;
}

function toProfile(name: string, raw: Record<string, string> | undefined): ProfileConfig {
  if (!raw) return { name };
  return {
    name,
    accessKeyId: raw.aws_access_key_id,
    secretAccessKey: raw.aws_secret_access_key,
    sessionToken: raw.aws_session_token,
    region: raw.region,
    roleArn: raw.role_arn,
    roleSessionName: raw.role_session_name,
    externalId: raw.external_id,
    sourceProfile: raw.source_profile,
    durationSeconds: raw.duration_seconds ? Number(raw.duration_seconds) : undefined,
    credentialProcess: raw.credential_process,
    webIdentityTokenFile: raw.web_identity_token_file,
    mfaSerial: raw.mfa_serial,
  };
}

export interface LoadProfilesOptions {
  env?: Env;
  homeDir?: string;
  credentialsFile?: string;
  configFile?: string;
}

/** Loads and merges the shared credentials and config files. */
export async function loadProfiles(options: LoadProfilesOptions = {}): Promise<Record<string, ProfileConfig>> {
  const env = options.env ?? process.env;
  const home = options.homeDir ?? env.HOME ?? homedir();
  const credentialsFile = options.credentialsFile ?? env.AWS_SHARED_CREDENTIALS_FILE ?? join(home, ".aws", "credentials");
  const configFile = options.configFile ?? env.AWS_CONFIG_FILE ?? join(home, ".aws", "config");

  const profiles: Record<string, ProfileConfig> = {};
  const merge = (sections: Record<string, Record<string, string>>, stripPrefix: boolean) => {
    for (const [rawName, values] of Object.entries(sections)) {
      let name = rawName;
      if (stripPrefix) {
        if (name.startsWith("profile ")) name = name.slice("profile ".length).trim();
        else if (name !== "default") continue;
      }
      profiles[name] = toProfile(name, { ...(profiles[name] ? profileToRaw(profiles[name]!) : {}), ...values });
    }
  };

  const readOptional = async (path: string) => {
    try {
      return await readFile(path, "utf8");
    } catch {
      return undefined;
    }
  };
  const credentialsContent = await readOptional(credentialsFile);
  if (credentialsContent) merge(parseIni(credentialsContent), false);
  const configContent = await readOptional(configFile);
  if (configContent) merge(parseIni(configContent), true);

  return profiles;
}

function profileToRaw(profile: ProfileConfig): Record<string, string> {
  const raw: Record<string, string> = {};
  if (profile.accessKeyId) raw.aws_access_key_id = profile.accessKeyId;
  if (profile.secretAccessKey) raw.aws_secret_access_key = profile.secretAccessKey;
  if (profile.sessionToken) raw.aws_session_token = profile.sessionToken;
  if (profile.region) raw.region = profile.region;
  if (profile.roleArn) raw.role_arn = profile.roleArn;
  if (profile.roleSessionName) raw.role_session_name = profile.roleSessionName;
  if (profile.externalId) raw.external_id = profile.externalId;
  if (profile.sourceProfile) raw.source_profile = profile.sourceProfile;
  if (profile.durationSeconds) raw.duration_seconds = String(profile.durationSeconds);
  if (profile.credentialProcess) raw.credential_process = profile.credentialProcess;
  if (profile.webIdentityTokenFile) raw.web_identity_token_file = profile.webIdentityTokenFile;
  if (profile.mfaSerial) raw.mfa_serial = profile.mfaSerial;
  return raw;
}

function defaultExec(): ExecFn {
  return (command: string) =>
    new Promise((resolve, reject) => {
      execFile("sh", ["-c", command], { maxBuffer: 1024 * 1024 }, (error, stdout) => {
        if (error) reject(new AwsCredentialsError({ message: `credential_process failed: ${error.message}`, cause: error }));
        else resolve(stdout);
      });
    });
}

export interface ProfileProviderOptions extends LoadProfilesOptions {
  profile?: string;
  region?: string;
  stsClientFactory?: (options: StsClientOptions) => StsClient;
  exec?: ExecFn;
  fetch?: typeof fetch;
  /** Guards against `source_profile` cycles. */
  visited?: Set<string>;
}

/** Builds a provider from a shared-config profile, following role chains. */
export async function profileCredentialsProvider(
  options: ProfileProviderOptions = {},
): Promise<CredentialsProvider | undefined> {
  const env = options.env ?? process.env;
  const profileName = options.profile ?? env.AWS_PROFILE ?? env.AWS_DEFAULT_PROFILE ?? "default";
  const profiles = await loadProfiles({ ...options, env });
  const profile = profiles[profileName];
  if (!profile) return undefined;
  try {
    return await providerForProfile(profile, profiles, { ...options, env, visited: options.visited ?? new Set() });
  } catch (error) {
    // Defer configuration problems to call time so a broken profile does not
    // abort chain construction; the chain can still fall through to the next
    // provider and the error text is preserved.
    return async () => {
      throw error;
    };
  }
}

async function providerForProfile(
  profile: ProfileConfig,
  profiles: Record<string, ProfileConfig>,
  options: ProfileProviderOptions,
): Promise<CredentialsProvider> {
  const visited = options.visited ?? new Set<string>();
  if (visited.has(profile.name)) {
    throw new AwsCredentialsError({ message: `source_profile cycle detected at "${profile.name}"` });
  }
  visited.add(profile.name);

  if (profile.credentialProcess) {
    const exec = options.exec ?? defaultExec();
    return async () => {
      const output = await exec(profile.credentialProcess!);
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(output) as Record<string, unknown>;
      } catch (error) {
        throw new AwsCredentialsError({ message: "credential_process returned invalid JSON", cause: error });
      }
      if (parsed.Version !== 1 && parsed.Version !== undefined) {
        throw new AwsCredentialsError({ message: `unsupported credential_process version ${String(parsed.Version)}` });
      }
      return normalizeCredentials({
        accessKeyId: String(parsed.AccessKeyId ?? ""),
        secretAccessKey: String(parsed.SecretAccessKey ?? ""),
        sessionToken: parsed.SessionToken ? String(parsed.SessionToken) : undefined,
        expiration: parsed.Expiration ? new Date(String(parsed.Expiration)) : undefined,
      });
    };
  }

  if (profile.webIdentityTokenFile && profile.roleArn) {
    const sts = (options.stsClientFactory ?? ((config) => new StsClient(config)))({
      region: options.region ?? profile.region ?? "us-east-1",
      fetch: options.fetch,
      credentials: { accessKeyId: "anonymous", secretAccessKey: "anonymous" },
      signRequests: false,
    });
    return async () => {
      const token = (await readFile(profile.webIdentityTokenFile!, "utf8")).trim();
      const result = await sts.assumeRoleWithWebIdentity({
        roleArn: profile.roleArn!,
        webIdentityToken: token,
        roleSessionName: profile.roleSessionName,
        durationSeconds: profile.durationSeconds,
      });
      return result.credentials;
    };
  }

  if (profile.roleArn) {
    if (profile.mfaSerial) {
      throw new AwsCredentialsError({
        message: `profile "${profile.name}" requires MFA (mfa_serial); provide a session token out of band`,
      });
    }
    const sourceName = profile.sourceProfile ?? "default";
    const sourceProfile = profiles[sourceName];
    if (!sourceProfile) {
      throw new AwsCredentialsError({
        message: `profile "${profile.name}" assumes a role but source_profile "${sourceName}" was not found`,
      });
    }
    const source = await providerForProfile(sourceProfile, profiles, options);
    const sts = (options.stsClientFactory ?? ((config) => new StsClient(config)))({
      region: options.region ?? profile.region ?? sourceProfile.region ?? "us-east-1",
      fetch: options.fetch,
      credentials: source,
    });
    return async () => {
      const result = await sts.assumeRole({
        roleArn: profile.roleArn!,
        roleSessionName: profile.roleSessionName ?? `zyraxon-${profile.name}`,
        externalId: profile.externalId,
        durationSeconds: profile.durationSeconds,
      });
      return result.credentials;
    };
  }

  if (profile.accessKeyId && profile.secretAccessKey) {
    return staticCredentials({
      accessKeyId: profile.accessKeyId,
      secretAccessKey: profile.secretAccessKey,
      sessionToken: profile.sessionToken,
    });
  }

  throw new AwsCredentialsError({ message: `profile "${profile.name}" does not define credentials or a role` });
}

export interface ImdsOptions {
  endpoint?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  /** Role to select when several are attached (defaults to the first). */
  roleName?: string;
}

interface MetadataCredentials {
  AccessKeyId: string;
  SecretAccessKey: string;
  Token?: string;
  Expiration?: string;
}

function parseMetadataCredentials(payload: unknown, source: string): CredentialsWithExpiry {
  const data = payload as Partial<MetadataCredentials> | null;
  if (!data?.AccessKeyId || !data?.SecretAccessKey) {
    throw new AwsCredentialsError({ message: `${source} returned incomplete credentials` });
  }
  return normalizeCredentials({
    accessKeyId: data.AccessKeyId,
    secretAccessKey: data.SecretAccessKey,
    sessionToken: data.Token,
    expiration: data.Expiration ? new Date(data.Expiration) : undefined,
  });
}

/** EC2 instance metadata (IMDSv2 with v1 fallback). */
export function imdsCredentials(options: ImdsOptions = {}): CredentialsProvider {
  const endpoint = (options.endpoint ?? DEFAULT_IMDS_ENDPOINT).replace(/\/+$/, "");
  const fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
  const timeoutMs = options.timeoutMs ?? 1000;

  const request = async (path: string, init: RequestInit = {}): Promise<Response> =>
    fetchImpl(`${endpoint}${path}`, { ...init, signal: AbortSignal.timeout(timeoutMs) });

  const token = async (): Promise<string | undefined> => {
    try {
      const response = await request("/latest/api/token", {
        method: "PUT",
        headers: { "x-aws-ec2-metadata-token-ttl-seconds": "21600" },
      });
      if (!response.ok) return undefined;
      return (await response.text()).trim() || undefined;
    } catch {
      return undefined;
    }
  };

  return async () => {
    const sessionToken = await token();
    const headers: Record<string, string> = sessionToken ? { "x-aws-ec2-metadata-token": sessionToken } : {};

    let roleName = options.roleName;
    if (!roleName) {
      const listing = await request("/latest/meta-data/iam/security-credentials/", { headers });
      if (!listing.ok) {
        throw new AwsCredentialsError({ message: `IMDS role listing failed with HTTP ${listing.status}` });
      }
      roleName = (await listing.text()).split("\n")[0]?.trim();
      if (!roleName) throw new AwsCredentialsError({ message: "IMDS returned no instance role" });
    }

    const response = await request(`/latest/meta-data/iam/security-credentials/${encodeURIComponent(roleName)}`, { headers });
    if (!response.ok) throw new AwsCredentialsError({ message: `IMDS credentials failed with HTTP ${response.status}` });
    return parseMetadataCredentials(await response.json(), "IMDS");
  };
}

export interface EcsOptions {
  endpoint?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  env?: Env;
}

/** ECS/EKS task-role credentials (`AWS_CONTAINER_CREDENTIALS_*`). */
export function ecsCredentials(options: EcsOptions = {}): CredentialsProvider | undefined {
  const env = options.env ?? process.env;
  const relative = env.AWS_CONTAINER_CREDENTIALS_RELATIVE_URI;
  const full = env.AWS_CONTAINER_CREDENTIALS_FULL_URI;
  if (!relative && !full) return undefined;

  const url = full ?? `${(options.endpoint ?? DEFAULT_ECS_ENDPOINT).replace(/\/+$/, "")}${relative}`;
  const fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
  const timeoutMs = options.timeoutMs ?? 2000;
  const authorizationToken = env.AWS_CONTAINER_AUTHORIZATION_TOKEN;

  return async () => {
    const headers: Record<string, string> = {};
    if (authorizationToken) headers.authorization = authorizationToken;
    let response: Response;
    try {
      response = await fetchImpl(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
    } catch (error) {
      throw new AwsCredentialsError({ message: `ECS credentials request failed: ${(error as Error).message}`, cause: error });
    }
    if (!response.ok) throw new AwsCredentialsError({ message: `ECS credentials returned HTTP ${response.status}` });
    return parseMetadataCredentials(await response.json(), "ECS");
  };
}

export interface WebIdentityOptions {
  roleArn?: string;
  tokenFile?: string;
  sessionName?: string;
  region?: string;
  env?: Env;
  fetch?: typeof fetch;
  stsClientFactory?: (options: StsClientOptions) => StsClient;
}

/** IRSA / OIDC web identity credentials. */
export function webIdentityCredentials(options: WebIdentityOptions = {}): CredentialsProvider | undefined {
  const env = options.env ?? process.env;
  const roleArn = options.roleArn ?? env.AWS_ROLE_ARN;
  const tokenFile = options.tokenFile ?? env.AWS_WEB_IDENTITY_TOKEN_FILE;
  if (!roleArn || !tokenFile) return undefined;

  const sts = (options.stsClientFactory ?? ((config) => new StsClient(config)))({
    region: options.region ?? env.AWS_REGION ?? env.AWS_DEFAULT_REGION ?? "us-east-1",
    fetch: options.fetch,
    credentials: { accessKeyId: "anonymous", secretAccessKey: "anonymous" },
    signRequests: false,
  });

  return async () => {
    const token = (await readFile(tokenFile, "utf8")).trim();
    const result = await sts.assumeRoleWithWebIdentity({
      roleArn,
      webIdentityToken: token,
      roleSessionName: options.sessionName ?? env.AWS_ROLE_SESSION_NAME,
    });
    return result.credentials;
  };
}

export interface AssumeRoleProviderOptions {
  roleArn: string;
  roleSessionName?: string;
  durationSeconds?: number;
  externalId?: string;
  region?: string;
  source?: CredentialsProvider;
  credentials?: AwsCredentials;
  fetch?: typeof fetch;
  stsClientFactory?: (options: StsClientOptions) => StsClient;
}

export function assumeRoleCredentials(options: AssumeRoleProviderOptions): CredentialsProvider {
  const source = options.source ?? (options.credentials ? staticCredentials(options.credentials) : undefined);
  if (!source) throw new AwsValidationError({ message: "assumeRoleCredentials requires source or credentials" });
  const sts = (options.stsClientFactory ?? ((config) => new StsClient(config)))({
    region: options.region ?? "us-east-1",
    fetch: options.fetch,
    credentials: source,
  });
  return async () => {
    const result = await sts.assumeRole({
      roleArn: options.roleArn,
      roleSessionName: options.roleSessionName,
      durationSeconds: options.durationSeconds,
      externalId: options.externalId,
    });
    return result.credentials;
  };
}

/**
 * Wraps a provider with expiry-aware caching. Concurrent callers share a single
 * in-flight refresh so a cold start does not stampede IMDS or STS.
 */
export function cachedCredentials(provider: CredentialsProvider, options: CacheOptions = {}): CredentialsProvider {
  const skew = options.expirationSkewMs ?? DEFAULT_REFRESH_SKEW_MS;
  const refreshInterval = options.refreshIntervalMs;
  const clock = options.clock ?? (() => new Date());
  let current: CredentialsWithExpiry | undefined;
  let loadedAt = 0;
  let inflight: Promise<CredentialsWithExpiry> | undefined;

  const isFresh = (credentials: CredentialsWithExpiry): boolean => {
    const now = clock().getTime();
    if (credentials.expiration) return credentials.expiration.getTime() - skew > now;
    if (refreshInterval !== undefined) return now - loadedAt < refreshInterval;
    return true;
  };

  return async () => {
    if (current && isFresh(current)) return current;
    if (!inflight) {
      inflight = (async () => {
        const next = normalizeCredentials(await provider());
        current = next;
        loadedAt = clock().getTime();
        return next;
      })().finally(() => {
        inflight = undefined;
      });
    }
    return inflight;
  };
}

export interface ChainResult {
  provider: CredentialsProvider;
  /** Names of the providers in resolution order. */
  entries: string[];
}

/**
 * Tries providers in order and aggregates their failures so the final error
 * explains every attempt instead of only the last one.
 */
export function credentialChain(entries: ProviderEntry[], options: CacheOptions = {}): ChainResult {
  if (entries.length === 0) throw new AwsValidationError({ message: "credential chain requires at least one provider" });
  const provider: CredentialsProvider = async () => {
    const failures: string[] = [];
    for (const entry of entries) {
      try {
        const credentials = await entry.provider();
        if (credentials?.accessKeyId && credentials?.secretAccessKey) return credentials;
        failures.push(`${entry.name}: provider returned no credentials`);
      } catch (error) {
        failures.push(`${entry.name}: ${(error as Error).message}`);
      }
    }
    throw new AwsCredentialsError({ message: `no credential provider produced credentials (${failures.join("; ")})` });
  };
  return { provider: cachedCredentials(provider, options), entries: entries.map((entry) => entry.name) };
}

/** AWS default resolution order: explicit → env → web identity → profile → ECS → IMDS. */
export async function defaultProviderChain(options: DefaultChainOptions = {}): Promise<ChainResult> {
  const env = options.env ?? process.env;
  const entries: ProviderEntry[] = [];

  if (options.credentials) entries.push({ name: "explicit", provider: staticCredentials(options.credentials) });

  const fromEnv = environmentCredentials(env);
  if (fromEnv) entries.push({ name: "environment", provider: fromEnv });

  const webIdentity = webIdentityCredentials({
    env,
    region: options.region,
    fetch: options.fetch,
    stsClientFactory: options.stsClientFactory,
  });
  if (webIdentity) entries.push({ name: "web-identity", provider: webIdentity });

  const hasProfileHint = Boolean(options.profile ?? env.AWS_PROFILE ?? env.AWS_DEFAULT_PROFILE);
  const profileProvider = await profileCredentialsProvider({
    env,
    profile: options.profile,
    region: options.region,
    homeDir: options.homeDir,
    fetch: options.fetch,
    exec: options.exec,
    stsClientFactory: options.stsClientFactory,
  });
  if (profileProvider && (hasProfileHint || !fromEnv)) entries.push({ name: "shared-profile", provider: profileProvider });

  const ecs = ecsCredentials({ env, endpoint: options.ecsEndpoint, fetch: options.fetch });
  if (ecs) entries.push({ name: "ecs", provider: ecs });

  const imdsDisabled = options.disableImds ?? env.AWS_EC2_METADATA_DISABLED === "true";
  if (!imdsDisabled) {
    entries.push({ name: "imds", provider: imdsCredentials({ endpoint: options.imdsEndpoint, fetch: options.fetch }) });
  }

  return credentialChain(entries, options);
}
