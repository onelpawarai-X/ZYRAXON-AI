// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * GitHub App authentication.
 *
 * Produces RS256 app JWTs (`iss` = app id, 10 minute lifetime) and exchanges
 * them for installation access tokens, caching by installation id until just
 * before expiry. Installation ids can be supplied, looked up from a repository
 * or resolved from an installation account.
 */
import { createPrivateKey, createSign } from "node:crypto";

export interface AppAuthOptions {
  appId: string | number;
  /** PEM private key downloaded from the App settings. */
  privateKey: string;
  clientId?: string;
  clientSecret?: string;
  installationId?: string | number;
  baseUrl?: string;
  fetch?: typeof fetch;
  /** Seconds before expiry at which a cached installation token is refreshed. */
  refreshSkewSeconds?: number;
  now?: () => number;
  requestTimeoutMs?: number;
}

export interface AppAuthentication {
  type: "app";
  token: string;
  appId: number;
  expiresAt: string;
}

export interface InstallationAuthentication {
  type: "installation";
  token: string;
  tokenType: "token";
  installationId: number;
  expiresAt: string;
  permissions?: Record<string, string>;
  repositorySelection?: "all" | "selected";
  repositories?: Array<{ id: number; full_name: string }>;
}

export interface OAuthAppAuthentication {
  type: "oauth-app";
  clientType: "oauth-app";
  clientId: string;
  clientSecret: string;
  headers: Record<string, string>;
}

export type AppAuthenticationResult = AppAuthentication | InstallationAuthentication;

export interface AppAuthRequestOptions {
  type?: "app" | "installation";
  installationId?: string | number;
  repositoryNames?: string[];
  permissions?: Record<string, string>;
  refresh?: boolean;
}

export interface AppAuthInterface {
  (options?: AppAuthRequestOptions): Promise<AppAuthenticationResult>;
  /** App JWT (cached until shortly before expiry). */
  appJwt(): Promise<string>;
  installationIdForRepository(owner: string, repo: string): Promise<number>;
  installationIdForAccount(account: string): Promise<number>;
  oauthAppAuthentication(): OAuthAppAuthentication;
  clearCache(installationId?: number): void;
}

export class AppAuthError extends Error {
  readonly status: number;
  readonly code: string | undefined;

  constructor(init: { message: string; status?: number; code?: string; cause?: unknown }) {
    super(init.message, init.cause === undefined ? undefined : { cause: init.cause });
    this.name = "AppAuthError";
    this.status = init.status ?? 0;
    this.code = init.code;
  }
}

const APP_JWT_TTL_SECONDS = 600;
const APP_JWT_REFRESH_SKEW_SECONDS = 60;

export function createAppAuth(options: AppAuthOptions): AppAuthInterface {
  if (!options.appId) throw new AppAuthError({ message: "appId is required" });
  if (!options.privateKey) throw new AppAuthError({ message: "privateKey is required" });

  const baseUrl = (options.baseUrl ?? "https://api.github.com").replace(/\/+$/, "");
  const fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
  const now = options.now ?? Date.now;
  const skewSeconds = options.refreshSkewSeconds ?? 60;
  const key = createPrivateKey(options.privateKey);

  let cachedJwt: { token: string; expiresAt: number } | undefined;
  const installationCache = new Map<number, InstallationAuthentication>();

  const signJwt = (): { token: string; expiresAt: number } => {
    const issuedAt = Math.floor(now() / 1000);
    const expiresAt = issuedAt + APP_JWT_TTL_SECONDS;
    const header = { alg: "RS256", typ: "JWT" };
    const payload = { iat: issuedAt, exp: expiresAt, iss: String(options.appId) };
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const signingInput = `${encode(header)}.${encode(payload)}`;
    const signer = createSign("RSA-SHA256");
    signer.update(signingInput);
    const signature = signer.sign(key).toString("base64url");
    return { token: `${signingInput}.${signature}`, expiresAt };
  };

  const appJwt = async (): Promise<string> => {
    const timestamp = Math.floor(now() / 1000);
    if (cachedJwt && cachedJwt.expiresAt - APP_JWT_REFRESH_SKEW_SECONDS > timestamp) return cachedJwt.token;
    cachedJwt = signJwt();
    return cachedJwt.token;
  };

  const request = async <T>(method: string, path: string, body?: unknown, authToken?: string): Promise<T> => {
    const response = await fetchImpl(`${baseUrl}${path}`, {
      method,
      headers: {
        accept: "application/vnd.github+json",
        "content-type": "application/json",
        "user-agent": "zyraxon-own-octokit-auth-app/1.0",
        "x-github-api-version": "2022-11-28",
        ...(authToken ? { authorization: `Bearer ${authToken}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(options.requestTimeoutMs ?? 30_000),
    });
    const text = await response.text();
    const data = text ? (JSON.parse(text) as T & { message?: string }) : ({} as T & { message?: string });
    if (!response.ok) {
      throw new AppAuthError({
        message: (data as { message?: string }).message ?? `GitHub App request failed with HTTP ${response.status}`,
        status: response.status,
      });
    }
    return data;
  };

  const installationToken = async (
    installationId: number,
    requestOptions: AppAuthRequestOptions = {},
  ): Promise<InstallationAuthentication> => {
    const cached = installationCache.get(installationId);
    const timestamp = Math.floor(now() / 1000);
    if (cached && !requestOptions.refresh) {
      const expiresAt = Math.floor(new Date(cached.expiresAt).getTime() / 1000);
      if (expiresAt - skewSeconds > timestamp) return cached;
    }

    const jwt = await appJwt();
    const body: Record<string, unknown> = {};
    if (requestOptions.permissions) body.permissions = requestOptions.permissions;
    if (requestOptions.repositoryNames?.length) body.repositories = requestOptions.repositoryNames;

    const response = await request<{
      token: string;
      expires_at: string;
      permissions?: Record<string, string>;
      repository_selection?: "all" | "selected";
      repositories?: Array<{ id: number; full_name: string }>;
    }>("POST", `/app/installations/${installationId}/access_tokens`, Object.keys(body).length > 0 ? body : undefined, jwt);

    const authentication: InstallationAuthentication = {
      type: "installation",
      token: response.token,
      tokenType: "token",
      installationId,
      expiresAt: response.expires_at,
      permissions: response.permissions,
      repositorySelection: response.repository_selection,
      repositories: response.repositories,
    };
    installationCache.set(installationId, authentication);
    return authentication;
  };

  const installationIdForRepository = async (owner: string, repo: string): Promise<number> => {
    const response = await request<{ id: number }>("GET", `/repos/${owner}/${repo}/installation`, undefined, await appJwt());
    return response.id;
  };

  const installationIdForAccount = async (account: string): Promise<number> => {
    const response = await request<{ id: number }>("GET", `/users/${account}/installation`, undefined, await appJwt());
    return response.id;
  };

  const auth = (async (requestOptions: AppAuthRequestOptions = {}): Promise<AppAuthenticationResult> => {
    if (requestOptions.type === "app") {
      const jwt = await appJwt();
      return { type: "app", token: jwt, appId: Number(options.appId), expiresAt: new Date(Math.floor(now() / 1000) * 1000 + APP_JWT_TTL_SECONDS * 1000).toISOString() };
    }

    const installationId =
      requestOptions.installationId ??
      options.installationId ??
      (requestOptions.repositoryNames?.length ? await resolveFromRepositories(requestOptions.repositoryNames) : undefined);

    if (!installationId) throw new AppAuthError({ message: "installationId is required for installation authentication" });
    return installationToken(Number(installationId), requestOptions);
  }) as AppAuthInterface;

  const resolveFromRepositories = async (repositoryNames: string[]): Promise<number> => {
    const [owner, repo] = repositoryNames[0]!.split("/");
    if (!owner || !repo) throw new AppAuthError({ message: `repository names must be "owner/repo", received "${repositoryNames[0]}"` });
    return installationIdForRepository(owner, repo);
  };

  auth.appJwt = appJwt;
  auth.installationIdForRepository = installationIdForRepository;
  auth.installationIdForAccount = installationIdForAccount;
  auth.oauthAppAuthentication = () => {
    if (!options.clientId || !options.clientSecret) {
      throw new AppAuthError({ message: "clientId and clientSecret are required for OAuth app authentication" });
    }
    return {
      type: "oauth-app",
      clientType: "oauth-app",
      clientId: options.clientId,
      clientSecret: options.clientSecret,
      headers: {
        accept: "application/vnd.github+json",
        "user-agent": "zyraxon-own-octokit-auth-app/1.0",
      },
    };
  };
  auth.clearCache = (installationId?: number) => {
    if (installationId === undefined) installationCache.clear();
    else installationCache.delete(installationId);
    cachedJwt = undefined;
  };

  return auth;
}

/** Decodes a JWT payload without verifying it (useful for assertions/logging). */
export function decodeJwt(token: string): { header: Record<string, unknown>; payload: Record<string, unknown> } {
  const [headerPart, payloadPart] = token.split(".");
  if (!headerPart || !payloadPart) throw new AppAuthError({ message: "malformed JWT" });
  return {
    header: JSON.parse(Buffer.from(headerPart, "base64url").toString()) as Record<string, unknown>,
    payload: JSON.parse(Buffer.from(payloadPart, "base64url").toString()) as Record<string, unknown>,
  };
}
