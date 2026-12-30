// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Azure identity.
 *
 * Implements the credential shapes the stack needs — client secret, client
 * certificate (RS256 `client_assertion` JWT), managed identity (IMDS and App
 * Service), Azure CLI, environment, device code and a chained/default
 * credential — with expiry-aware, single-flight token caching and typed
 * authentication errors.
 */
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { X509Certificate, createPrivateKey, createSign, randomUUID } from "node:crypto";

export interface AccessToken {
  token: string;
  /** Epoch milliseconds. */
  expiresOnTimestamp: number;
}

export interface GetTokenOptions {
  tenantId?: string;
  claims?: string;
  requestOptions?: { timeout?: number };
}

export interface TokenCredential {
  getToken(scopes: string | string[], options?: GetTokenOptions): Promise<AccessToken | null>;
}

export class AuthenticationError extends Error {
  readonly errorCode: string | undefined;
  readonly errorDescription: string | undefined;
  readonly statusCode: number | undefined;

  constructor(message: string, options: { errorCode?: string; errorDescription?: string; statusCode?: number; cause?: unknown } = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "AuthenticationError";
    this.errorCode = options.errorCode;
    this.errorDescription = options.errorDescription;
    this.statusCode = options.statusCode;
  }
}

export class CredentialUnavailableError extends AuthenticationError {
  constructor(message: string, options: { cause?: unknown } = {}) {
    super(message, { errorCode: "CredentialUnavailable", ...options });
    this.name = "CredentialUnavailableError";
  }
}

export const AZURE_PUBLIC_CLOUD_AUTHORITY = "https://login.microsoftonline.com";
export const DEFAULT_SCOPE = "https://management.azure.com/.default";
const DEFAULT_REFRESH_SKEW_MS = 5 * 60 * 1000;

export interface ClientSecretCredentialOptions {
  tenantId: string;
  clientId: string;
  clientSecret: string;
  authorityHost?: string;
  fetch?: typeof fetch;
  tokenCache?: TokenCache;
  refreshSkewMs?: number;
  clock?: () => number;
}

export interface ClientCertificateCredentialOptions {
  tenantId: string;
  clientId: string;
  /** PEM certificate (with or without the private key). */
  certificatePath?: string;
  certificatePem?: string;
  /** PEM private key, when the certificate file does not contain it. */
  privateKeyPem?: string;
  /** Certificate password for encrypted PEM keys. */
  certificatePassword?: string;
  authorityHost?: string;
  fetch?: typeof fetch;
  tokenCache?: TokenCache;
  refreshSkewMs?: number;
  clock?: () => number;
}

export interface ManagedIdentityCredentialOptions {
  clientId?: string;
  identityEndpoint?: string;
  fetch?: typeof fetch;
  tokenCache?: TokenCache;
  refreshSkewMs?: number;
  clock?: () => number;
  env?: Record<string, string | undefined>;
}

export interface AzureCliCredentialOptions {
  exec?: (command: string, args: string[]) => Promise<string>;
  tenantId?: string;
  tokenCache?: TokenCache;
  refreshSkewMs?: number;
  clock?: () => number;
}

export interface DeviceCodeCredentialOptions {
  tenantId: string;
  clientId: string;
  authorityHost?: string;
  fetch?: typeof fetch;
  tokenCache?: TokenCache;
  refreshSkewMs?: number;
  clock?: () => number;
  /** Called with the instructions the user must follow. */
  userPrompt?: (info: DeviceCodeInfo) => void;
  /** Bounds the polling loop; defaults to the server-provided expiry. */
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export interface DeviceCodeInfo {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  message: string;
  expiresInSeconds: number;
  intervalSeconds: number;
}

export interface EnvironmentCredentialOptions {
  env?: Record<string, string | undefined>;
  authorityHost?: string;
  fetch?: typeof fetch;
  tokenCache?: TokenCache;
  clock?: () => number;
  exec?: (command: string, args: string[]) => Promise<string>;
}

interface TokenResponse {
  access_token?: string;
  expires_in?: number | string;
  expires_on?: number | string;
  token_type?: string;
  error?: string;
  error_description?: string;
  error_codes?: number[];
  interval?: number;
  device_code?: string;
  user_code?: string;
  verification_uri?: string;
  message?: string;
}

/** In-memory token cache keyed by tenant, client and scope set. */
export class TokenCache {
  private readonly entries = new Map<string, AccessToken>();

  private key(clientId: string, tenantId: string | undefined, scopes: string): string {
    return `${clientId}|${tenantId ?? ""}|${scopes}`;
  }

  get(clientId: string, tenantId: string | undefined, scopes: string, skewMs: number, now: number): AccessToken | undefined {
    const entry = this.entries.get(this.key(clientId, tenantId, scopes));
    if (!entry) return undefined;
    if (entry.expiresOnTimestamp - skewMs <= now) {
      this.entries.delete(this.key(clientId, tenantId, scopes));
      return undefined;
    }
    return entry;
  }

  set(clientId: string, tenantId: string | undefined, scopes: string, token: AccessToken): void {
    this.entries.set(this.key(clientId, tenantId, scopes), token);
  }

  clear(): void {
    this.entries.clear();
  }

  get size(): number {
    return this.entries.size;
  }
}

export function normalizeScopes(scopes: string | string[]): string[] {
  const list = Array.isArray(scopes) ? scopes : [scopes];
  const normalized = list.map((scope) => scope.trim()).filter(Boolean);
  if (normalized.length === 0) throw new AuthenticationError("at least one scope is required");
  return normalized;
}

/** Azure v2 scope syntax: `api://id/.default` or `https://host/.default`. */
export function formatScope(scope: string): string {
  if (scope.endsWith("/.default") || scope.endsWith("/.default/")) return scope;
  return `${scope.replace(/\/+$/, "")}/.default`;
}

export function decodeJwtPayload(token: string): Record<string, unknown> | undefined {
  const parts = token.split(".");
  if (parts.length !== 3) return undefined;
  try {
    const payload = parts[1]!.replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(Buffer.from(payload, "base64").toString("utf8")) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

function expiresOn(response: TokenResponse, now: number): number {
  if (response.expires_on) {
    const value = Number(response.expires_on);
    if (Number.isFinite(value)) return value > 1e12 ? value : value * 1000;
  }
  if (response.expires_in) {
    const seconds = Number(response.expires_in);
    if (Number.isFinite(seconds)) return now + seconds * 1000;
  }
  return now + 55 * 60 * 1000;
}

function tokenFromResponse(response: TokenResponse, now: number): AccessToken {
  if (!response.access_token) {
    throw new AuthenticationError("token endpoint returned no access_token", {
      errorCode: response.error,
      errorDescription: response.error_description,
    });
  }
  return { token: response.access_token, expiresOnTimestamp: expiresOn(response, now) };
}

async function postForm(
  fetchImpl: typeof fetch,
  url: string,
  body: Record<string, string | undefined>,
  timeoutMs = 30_000,
): Promise<{ status: number; json: TokenResponse; retryAfterMs?: number }> {
  const form = new URLSearchParams();
  for (const [key, value] of Object.entries(body)) if (value !== undefined) form.set(key, value);
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: form.toString(),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new AuthenticationError(`token request failed: ${(error as Error).message}`, { cause: error });
  }
  const text = await response.text();
  let json: TokenResponse = {};
  try {
    json = text ? (JSON.parse(text) as TokenResponse) : {};
  } catch (error) {
    throw new AuthenticationError(`token endpoint returned invalid JSON (HTTP ${response.status})`, {
      statusCode: response.status,
      cause: error,
    });
  }
  const retryAfter = Number(response.headers.get("retry-after"));
  return { status: response.status, json, retryAfterMs: Number.isFinite(retryAfter) ? retryAfter * 1000 : undefined };
}

function assertSuccess(status: number, json: TokenResponse): void {
  if (status >= 200 && status < 300 && json.access_token) return;
  throw new AuthenticationError(json.error_description ?? json.error ?? `token request failed with HTTP ${status}`, {
    errorCode: json.error,
    errorDescription: json.error_description,
    statusCode: status,
  });
}

export class ClientSecretCredential implements TokenCredential {
  private readonly options: ClientSecretCredentialOptions;
  private readonly cache: TokenCache;
  private readonly inflight = new Map<string, Promise<AccessToken>>();

  constructor(options: ClientSecretCredentialOptions) {
    if (!options.tenantId) throw new AuthenticationError("tenantId is required");
    if (!options.clientId) throw new AuthenticationError("clientId is required");
    if (!options.clientSecret) throw new AuthenticationError("clientSecret is required");
    this.options = options;
    this.cache = options.tokenCache ?? new TokenCache();
  }

  async getToken(scopes: string | string[], options: GetTokenOptions = {}): Promise<AccessToken> {
    const scopeList = normalizeScopes(scopes);
    const cacheKey = scopeList.join(" ");
    const tenantId = options.tenantId ?? this.options.tenantId;
    const now = this.options.clock?.() ?? Date.now();
    const skew = this.options.refreshSkewMs ?? DEFAULT_REFRESH_SKEW_MS;
    const cached = this.cache.get(this.options.clientId, tenantId, cacheKey, skew, now);
    if (cached) return cached;

    const existing = this.inflight.get(cacheKey);
    if (existing) return existing;

    const request = (async () => {
      const authority = this.options.authorityHost ?? AZURE_PUBLIC_CLOUD_AUTHORITY;
      const { status, json } = await postForm(this.options.fetch ?? globalThis.fetch, `${authority}/${tenantId}/oauth2/v2.0/token`, {
        grant_type: "client_credentials",
        client_id: this.options.clientId,
        client_secret: this.options.clientSecret,
        scope: scopeList.map(formatScope).join(" "),
      });
      assertSuccess(status, json);
      const token = tokenFromResponse(json, now);
      this.cache.set(this.options.clientId, tenantId, cacheKey, token);
      return token;
    })().finally(() => this.inflight.delete(cacheKey));

    this.inflight.set(cacheKey, request);
    return request;
  }
}

export class ClientCertificateCredential implements TokenCredential {
  private readonly options: ClientCertificateCredentialOptions;
  private readonly cache: TokenCache;
  private certificate: { privateKeyPem: string; thumbprint: string } | undefined;
  private readonly inflight = new Map<string, Promise<AccessToken>>();

  constructor(options: ClientCertificateCredentialOptions) {
    if (!options.tenantId) throw new AuthenticationError("tenantId is required");
    if (!options.clientId) throw new AuthenticationError("clientId is required");
    if (!options.certificatePem && !options.certificatePath && !options.privateKeyPem) {
      throw new AuthenticationError("a certificate PEM, path or private key is required");
    }
    this.options = options;
    this.cache = options.tokenCache ?? new TokenCache();
  }

  private async loadCertificate(): Promise<{ privateKeyPem: string; thumbprint: string }> {
    if (this.certificate) return this.certificate;
    const pem = this.options.certificatePem ?? (this.options.certificatePath ? await readFile(this.options.certificatePath, "utf8") : undefined);
    const certificate = pem ? new X509Certificate(pem) : undefined;
    const privateKeyPem = this.options.privateKeyPem ?? pem;
    if (!privateKeyPem) throw new AuthenticationError("no private key material available for certificate authentication");
    createPrivateKey(privateKeyPem); // fail fast on malformed keys
    const thumbprint = certificate ? Buffer.from(certificate.fingerprint.replace(/:/g, ""), "hex").toString("base64url") : "";
    this.certificate = { privateKeyPem, thumbprint };
    return this.certificate;
  }

  /** Builds the RS256 `client_assertion` JWT AAD expects. */
  async createClientAssertion(audience: string, now = Date.now()): Promise<string> {
    const { privateKeyPem, thumbprint } = await this.loadCertificate();
    const header = { alg: "RS256", typ: "JWT", ...(thumbprint ? { x5t: thumbprint } : {}) };
    const payload = {
      aud: audience,
      iss: this.options.clientId,
      sub: this.options.clientId,
      jti: randomUUID(),
      nbf: Math.floor(now / 1000) - 60,
      exp: Math.floor(now / 1000) + 600,
    };
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const signingInput = `${encode(header)}.${encode(payload)}`;
    const signer = createSign("RSA-SHA256");
    signer.update(signingInput);
    const signature = signer.sign(privateKeyPem).toString("base64url");
    return `${signingInput}.${signature}`;
  }

  async getToken(scopes: string | string[], options: GetTokenOptions = {}): Promise<AccessToken> {
    const scopeList = normalizeScopes(scopes);
    const cacheKey = scopeList.join(" ");
    const tenantId = options.tenantId ?? this.options.tenantId;
    const now = this.options.clock?.() ?? Date.now();
    const skew = this.options.refreshSkewMs ?? DEFAULT_REFRESH_SKEW_MS;
    const cached = this.cache.get(this.options.clientId, tenantId, cacheKey, skew, now);
    if (cached) return cached;

    const existing = this.inflight.get(cacheKey);
    if (existing) return existing;

    const request = (async () => {
      const authority = this.options.authorityHost ?? AZURE_PUBLIC_CLOUD_AUTHORITY;
      const tokenEndpoint = `${authority}/${tenantId}/oauth2/v2.0/token`;
      const assertion = await this.createClientAssertion(tokenEndpoint, now);
      const { status, json } = await postForm(this.options.fetch ?? globalThis.fetch, tokenEndpoint, {
        grant_type: "client_credentials",
        client_id: this.options.clientId,
        client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
        client_assertion: assertion,
        scope: scopeList.map(formatScope).join(" "),
      });
      assertSuccess(status, json);
      const token = tokenFromResponse(json, now);
      this.cache.set(this.options.clientId, tenantId, cacheKey, token);
      return token;
    })().finally(() => this.inflight.delete(cacheKey));

    this.inflight.set(cacheKey, request);
    return request;
  }
}

export class ManagedIdentityCredential implements TokenCredential {
  private readonly options: ManagedIdentityCredentialOptions;
  private readonly cache: TokenCache;

  constructor(options: ManagedIdentityCredentialOptions = {}) {
    this.options = options;
    this.cache = options.tokenCache ?? new TokenCache();
  }

  async getToken(scopes: string | string[], options: GetTokenOptions = {}): Promise<AccessToken> {
    const scopeList = normalizeScopes(scopes);
    const env = this.options.env ?? (process.env as Record<string, string | undefined>);
    const now = this.options.clock?.() ?? Date.now();
    const skew = this.options.refreshSkewMs ?? DEFAULT_REFRESH_SKEW_MS;
    const cacheKey = scopeList.join(" ");
    const cached = this.cache.get(this.options.clientId ?? "system", undefined, cacheKey, skew, now);
    if (cached) return cached;

    const fetchImpl = this.options.fetch ?? globalThis.fetch;
    const resource = scopeList[0]!.replace(/\/\.default$/, "");
    const identityEndpoint = this.options.identityEndpoint ?? env.IDENTITY_ENDPOINT;
    let token: AccessToken;

    if (identityEndpoint) {
      // App Service / Container Apps managed identity endpoint.
      const url = new URL(identityEndpoint);
      url.searchParams.set("api-version", "2019-08-01");
      url.searchParams.set("resource", resource);
      if (this.options.clientId) url.searchParams.set("client_id", this.options.clientId);
      const response = await fetchImpl(url.toString(), {
        headers: { "x-identity-header": env.IDENTITY_HEADER ?? "", "x-ms-client-id": this.options.clientId ?? "" },
        signal: AbortSignal.timeout(10_000),
      });
      const json = (await response.json().catch(() => ({}))) as TokenResponse & { access_token?: string };
      if (!response.ok || !json.access_token) {
        throw new AuthenticationError(`managed identity endpoint returned HTTP ${response.status}`, { statusCode: response.status });
      }
      token = { token: json.access_token, expiresOnTimestamp: expiresOn(json, now) };
    } else {
      const url = new URL("http://169.254.169.254/metadata/identity/oauth2/token");
      url.searchParams.set("api-version", "2018-02-01");
      url.searchParams.set("resource", resource);
      if (this.options.clientId) url.searchParams.set("client_id", this.options.clientId);
      const response = await fetchImpl(url.toString(), {
        headers: { metadata: "true" },
        signal: AbortSignal.timeout(5_000),
      });
      const json = (await response.json().catch(() => ({}))) as TokenResponse;
      if (!response.ok || !json.access_token) {
        throw new CredentialUnavailableError(`IMDS token request failed with HTTP ${response.status}`);
      }
      token = { token: json.access_token, expiresOnTimestamp: expiresOn(json, now) };
    }

    this.cache.set(this.options.clientId ?? "system", undefined, cacheKey, token);
    return token;
  }
}

function defaultExec(): (command: string, args: string[]) => Promise<string> {
  return (command, args) =>
    new Promise((resolve, reject) => {
      execFile(command, args, { timeout: 30_000, maxBuffer: 1024 * 1024 }, (error, stdout, stderr) => {
        if (error) reject(new CredentialUnavailableError(`${command} failed: ${stderr || error.message}`, { cause: error }));
        else resolve(stdout);
      });
    });
}

export class AzureCliCredential implements TokenCredential {
  private readonly options: AzureCliCredentialOptions;
  private readonly cache: TokenCache;

  constructor(options: AzureCliCredentialOptions = {}) {
    this.options = options;
    this.cache = options.tokenCache ?? new TokenCache();
  }

  async getToken(scopes: string | string[], options: GetTokenOptions = {}): Promise<AccessToken> {
    const scopeList = normalizeScopes(scopes);
    const now = this.options.clock?.() ?? Date.now();
    const skew = this.options.refreshSkewMs ?? DEFAULT_REFRESH_SKEW_MS;
    const cacheKey = scopeList.join(" ");
    const cached = this.cache.get("azure-cli", options.tenantId ?? this.options.tenantId, cacheKey, skew, now);
    if (cached) return cached;

    const resource = scopeList[0]!.replace(/\/\.default$/, "");
    const args = ["account", "get-access-token", "--output", "json", "--resource", resource];
    const tenantId = options.tenantId ?? this.options.tenantId;
    if (tenantId) args.push("--tenant", tenantId);

    let stdout: string;
    try {
      stdout = await (this.options.exec ?? defaultExec())("az", args);
    } catch (error) {
      throw error instanceof CredentialUnavailableError
        ? error
        : new CredentialUnavailableError(`Azure CLI is unavailable: ${(error as Error).message}`, { cause: error });
    }

    let parsed: { accessToken?: string; expiresOn?: string; expires_on?: number; tokenType?: string };
    try {
      parsed = JSON.parse(stdout) as typeof parsed;
    } catch (error) {
      throw new CredentialUnavailableError("Azure CLI returned invalid JSON", { cause: error });
    }
    if (!parsed.accessToken) throw new CredentialUnavailableError("Azure CLI returned no access token");

    const expiresOnTimestamp = parsed.expires_on
      ? Number(parsed.expires_on) * 1000
      : parsed.expiresOn
        ? new Date(parsed.expiresOn).getTime()
        : now + 30 * 60 * 1000;
    const token = { token: parsed.accessToken, expiresOnTimestamp };
    this.cache.set("azure-cli", tenantId, cacheKey, token);
    return token;
  }
}

export class DeviceCodeCredential implements TokenCredential {
  private readonly options: DeviceCodeCredentialOptions;
  private readonly cache: TokenCache;

  constructor(options: DeviceCodeCredentialOptions) {
    if (!options.tenantId) throw new AuthenticationError("tenantId is required");
    if (!options.clientId) throw new AuthenticationError("clientId is required");
    this.options = options;
    this.cache = options.tokenCache ?? new TokenCache();
  }

  async getToken(scopes: string | string[], options: GetTokenOptions = {}): Promise<AccessToken> {
    const scopeList = normalizeScopes(scopes);
    const now = this.options.clock?.() ?? Date.now();
    const skew = this.options.refreshSkewMs ?? DEFAULT_REFRESH_SKEW_MS;
    const cacheKey = scopeList.join(" ");
    const tenantId = options.tenantId ?? this.options.tenantId;
    const cached = this.cache.get(this.options.clientId, tenantId, cacheKey, skew, now);
    if (cached) return cached;

    const authority = this.options.authorityHost ?? AZURE_PUBLIC_CLOUD_AUTHORITY;
    const fetchImpl = this.options.fetch ?? globalThis.fetch;
    const sleep = this.options.sleep ?? ((ms: number) => Bun.sleep(ms));
    const scope = scopeList.map(formatScope).join(" ");

    const deviceResponse = await postForm(fetchImpl, `${authority}/${tenantId}/oauth2/v2.0/devicecode`, {
      client_id: this.options.clientId,
      scope,
    });
    if (deviceResponse.status >= 400 || !deviceResponse.json.device_code) {
      throw new AuthenticationError(deviceResponse.json.error_description ?? "device code request failed", {
        errorCode: deviceResponse.json.error,
        statusCode: deviceResponse.status,
      });
    }

    const info: DeviceCodeInfo = {
      deviceCode: deviceResponse.json.device_code!,
      userCode: deviceResponse.json.user_code ?? "",
      verificationUri: deviceResponse.json.verification_uri ?? "",
      message: deviceResponse.json.message ?? "",
      expiresInSeconds: Number(deviceResponse.json.expires_in ?? 900),
      intervalSeconds: Number(deviceResponse.json.interval ?? 5),
    };
    this.options.userPrompt?.(info);

    const deadline = now + (this.options.timeoutMs ?? info.expiresInSeconds * 1000);
    let interval = Math.max(1, info.intervalSeconds) * 1000;

    for (;;) {
      if (Date.now() >= deadline) {
        throw new AuthenticationError("device code flow expired before authorisation", { errorCode: "expired_token" });
      }
      await sleep(interval);
      const poll = await postForm(fetchImpl, `${authority}/${tenantId}/oauth2/v2.0/token`, {
        grant_type: "urn:ietf:params:oauth:grant-type:device_code",
        client_id: this.options.clientId,
        device_code: info.deviceCode,
      });

      if (poll.status < 400 && poll.json.access_token) {
        const token = tokenFromResponse(poll.json, now);
        this.cache.set(this.options.clientId, tenantId, cacheKey, token);
        return token;
      }
      if (poll.json.error === "authorization_pending") continue;
      if (poll.json.error === "slow_down") {
        interval += 5_000;
        continue;
      }
      throw new AuthenticationError(poll.json.error_description ?? poll.json.error ?? "device code flow failed", {
        errorCode: poll.json.error,
        errorDescription: poll.json.error_description,
        statusCode: poll.status,
      });
    }
  }
}

export class EnvironmentCredential implements TokenCredential {
  private readonly delegate: TokenCredential;

  constructor(options: EnvironmentCredentialOptions = {}) {
    const env = options.env ?? (process.env as Record<string, string | undefined>);
    const tenantId = env.AZURE_TENANT_ID;
    const clientId = env.AZURE_CLIENT_ID;
    if (!tenantId || !clientId) {
      throw new CredentialUnavailableError("AZURE_TENANT_ID and AZURE_CLIENT_ID must be set");
    }
    if (env.AZURE_CLIENT_SECRET) {
      this.delegate = new ClientSecretCredential({
        tenantId,
        clientId,
        clientSecret: env.AZURE_CLIENT_SECRET,
        authorityHost: options.authorityHost,
        fetch: options.fetch,
        tokenCache: options.tokenCache,
        clock: options.clock,
      });
    } else if (env.AZURE_CLIENT_CERTIFICATE_PATH) {
      this.delegate = new ClientCertificateCredential({
        tenantId,
        clientId,
        certificatePath: env.AZURE_CLIENT_CERTIFICATE_PATH,
        certificatePassword: env.AZURE_CLIENT_CERTIFICATE_PASSWORD,
        authorityHost: options.authorityHost,
        fetch: options.fetch,
        tokenCache: options.tokenCache,
        clock: options.clock,
      });
    } else {
      throw new CredentialUnavailableError("AZURE_CLIENT_SECRET or AZURE_CLIENT_CERTIFICATE_PATH must be set");
    }
  }

  getToken(scopes: string | string[], options?: GetTokenOptions): Promise<AccessToken | null> {
    return this.delegate.getToken(scopes, options);
  }
}

export class ChainedTokenCredential implements TokenCredential {
  constructor(private readonly credentials: Array<{ name?: string; credential: TokenCredential }>) {
    if (credentials.length === 0) throw new AuthenticationError("a chained credential needs at least one source");
  }

  async getToken(scopes: string | string[], options: GetTokenOptions = {}): Promise<AccessToken> {
    const failures: string[] = [];
    for (const entry of this.credentials) {
      try {
        const token = await entry.credential.getToken(scopes, options);
        if (token?.token) return token;
        failures.push(`${entry.name ?? "credential"}: returned no token`);
      } catch (error) {
        failures.push(`${entry.name ?? "credential"}: ${(error as Error).message}`);
      }
    }
    throw new AuthenticationError(`no credential in the chain could authenticate (${failures.join("; ")})`, {
      errorCode: "ChainedTokenCredentialUnavailable",
    });
  }
}

export interface DefaultAzureCredentialOptions {
  env?: Record<string, string | undefined>;
  clientId?: string;
  tenantId?: string;
  authorityHost?: string;
  fetch?: typeof fetch;
  exec?: (command: string, args: string[]) => Promise<string>;
  tokenCache?: TokenCache;
  clock?: () => number;
  excludeEnvironment?: boolean;
  excludeManagedIdentity?: boolean;
  excludeAzureCli?: boolean;
  identityEndpoint?: string;
}

/** Environment → managed identity → Azure CLI, the order AAD expects. */
export function createDefaultAzureCredential(options: DefaultAzureCredentialOptions = {}): TokenCredential {
  const cache = options.tokenCache ?? new TokenCache();
  const sources: Array<{ name: string; credential: TokenCredential }> = [];

  if (!options.excludeEnvironment) {
    try {
      sources.push({
        name: "environment",
        credential: new EnvironmentCredential({
          env: options.env,
          authorityHost: options.authorityHost,
          fetch: options.fetch,
          tokenCache: cache,
          clock: options.clock,
          exec: options.exec,
        }),
      });
    } catch {
      // Environment variables absent: skip to the next source.
    }
  }
  if (!options.excludeManagedIdentity) {
    sources.push({
      name: "managed-identity",
      credential: new ManagedIdentityCredential({
        clientId: options.clientId,
        identityEndpoint: options.identityEndpoint,
        fetch: options.fetch,
        tokenCache: cache,
        clock: options.clock,
        env: options.env,
      }),
    });
  }
  if (!options.excludeAzureCli) {
    sources.push({
      name: "azure-cli",
      credential: new AzureCliCredential({ exec: options.exec, tenantId: options.tenantId, tokenCache: cache, clock: options.clock }),
    });
  }

  return new ChainedTokenCredential(sources);
}

export const DefaultAzureCredential = createDefaultAzureCredential;
