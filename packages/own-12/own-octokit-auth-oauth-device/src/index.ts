// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * GitHub OAuth device flow.
 *
 * Requests a device code, surfaces the verification instructions, then polls
 * the token endpoint honouring `authorization_pending`, `slow_down` (interval
 * grows by 5s), `expired_token` and `access_denied`. Also exposes refresh and
 * revocation helpers for OAuth apps that enable them.
 */
export interface OAuthDeviceAuthOptions {
  clientId: string;
  /** Only required for confidential clients. */
  clientSecret?: string;
  scopes?: string[];
  baseUrl?: string;
  fetch?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** Called with the user-facing instructions exactly once. */
  onVerification: (verification: DeviceVerification) => void;
  /** Overrides the server-provided expiry bound. */
  timeoutMs?: number;
  requestTimeoutMs?: number;
}

export interface DeviceVerification {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  expiresIn: number;
  interval: number;
  message?: string;
}

export interface DeviceFlowToken {
  type: "token";
  tokenType: string;
  token: string;
  scopes: string[];
}

export class DeviceFlowError extends Error {
  readonly code: string;
  readonly status: number;
  readonly description: string | undefined;

  constructor(init: { message: string; code?: string; status?: number; description?: string; cause?: unknown }) {
    super(init.message, init.cause === undefined ? undefined : { cause: init.cause });
    this.name = "DeviceFlowError";
    this.code = init.code ?? "unknown";
    this.status = init.status ?? 0;
    this.description = init.description;
  }
}

export interface DeviceAuthRequestOptions {
  type?: "oauth" | "token";
  scopes?: string[];
}

export interface OAuthDeviceAuthInterface {
  (options?: DeviceAuthRequestOptions): Promise<DeviceFlowToken>;
  /** Exchanges a refresh token for a new access token. */
  refreshToken(refreshToken: string): Promise<DeviceFlowToken & { refreshToken?: string; expiresIn?: number }>;
  /** Revokes a token (requires the client secret for OAuth apps). */
  revokeToken(token: string): Promise<void>;
}

const DEFAULT_BASE_URL = "https://github.com";

export function createOAuthDeviceAuth(options: OAuthDeviceAuthOptions): OAuthDeviceAuthInterface {
  if (!options.clientId) throw new DeviceFlowError({ message: "clientId is required" });
  const baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
  const fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
  const sleep = options.sleep ?? ((ms: number) => Bun.sleep(ms));
  const now = options.now ?? Date.now;

  const post = async (path: string, body: Record<string, string | undefined>): Promise<{ status: number; json: Record<string, unknown> }> => {
    const form = new URLSearchParams();
    for (const [key, value] of Object.entries(body)) if (value !== undefined) form.set(key, value);
    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        method: "POST",
        headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded", "user-agent": "zyraxon-own-oauth-device/1.0" },
        body: form.toString(),
        signal: AbortSignal.timeout(options.requestTimeoutMs ?? 30_000),
      });
    } catch (error) {
      throw new DeviceFlowError({ message: `device flow request failed: ${(error as Error).message}`, code: "network_error", cause: error });
    }
    const text = await response.text();
    let json: Record<string, unknown> = {};
    try {
      json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch (error) {
      throw new DeviceFlowError({ message: "device flow endpoint returned invalid JSON", status: response.status, cause: error });
    }
    return { status: response.status, json };
  };

  const toToken = (json: Record<string, unknown>): DeviceFlowToken => {
    if (typeof json.access_token !== "string") {
      throw new DeviceFlowError({
        message: String(json.error_description ?? json.error ?? "device flow returned no access token"),
        code: String(json.error ?? "no_token"),
        description: json.error_description as string | undefined,
      });
    }
    return {
      type: "token",
      tokenType: String(json.token_type ?? "bearer"),
      token: json.access_token,
      scopes: typeof json.scope === "string" && json.scope.length > 0 ? json.scope.split(",").map((scope) => scope.trim()) : [],
    };
  };

  const auth = (async (requestOptions: DeviceAuthRequestOptions = {}): Promise<DeviceFlowToken> => {
    const scopes = requestOptions.scopes ?? options.scopes ?? [];
    const started = await post("/login/device/code", {
      client_id: options.clientId,
      scope: scopes.length > 0 ? scopes.join(" ") : undefined,
    });

    if (started.status >= 400 || typeof started.json.device_code !== "string") {
      throw new DeviceFlowError({
        message: String(started.json.error_description ?? started.json.error ?? "device code request failed"),
        code: String(started.json.error ?? "device_code_failed"),
        status: started.status,
      });
    }

    const verification: DeviceVerification = {
      deviceCode: started.json.device_code,
      userCode: String(started.json.user_code ?? ""),
      verificationUri: String(started.json.verification_uri ?? ""),
      expiresIn: Number(started.json.expires_in ?? 900),
      interval: Number(started.json.interval ?? 5),
      message: started.json.message as string | undefined,
    };
    options.onVerification(verification);

    const deadline = now() + (options.timeoutMs ?? verification.expiresIn * 1000);
    let intervalMs = Math.max(1, verification.interval) * 1000;

    for (;;) {
      if (now() >= deadline) {
        throw new DeviceFlowError({ message: "device flow expired before authorisation", code: "expired_token" });
      }
      await sleep(intervalMs);

      const polled = await post("/login/oauth/access_token", {
        client_id: options.clientId,
        client_secret: options.clientSecret,
        device_code: verification.deviceCode,
        grant_type: "urn:ietf:params:oauth:grant-type:device_code",
      });

      if (polled.status < 400 && typeof polled.json.access_token === "string") return toToken(polled.json);

      const error = String(polled.json.error ?? "");
      if (error === "authorization_pending") continue;
      if (error === "slow_down") {
        intervalMs += 5_000;
        continue;
      }
      throw new DeviceFlowError({
        message: String(polled.json.error_description ?? error ?? "device flow failed"),
        code: error || "device_flow_failed",
        status: polled.status,
        description: polled.json.error_description as string | undefined,
      });
    }
  }) as OAuthDeviceAuthInterface;

  auth.refreshToken = async (refreshToken: string) => {
    if (!options.clientSecret) throw new DeviceFlowError({ message: "clientSecret is required to refresh tokens", code: "missing_client_secret" });
    const response = await post("/login/oauth/access_token", {
      client_id: options.clientId,
      client_secret: options.clientSecret,
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    });
    if (response.status >= 400) {
      throw new DeviceFlowError({
        message: String(response.json.error_description ?? "token refresh failed"),
        code: String(response.json.error ?? "refresh_failed"),
        status: response.status,
      });
    }
    const token = toToken(response.json);
    return {
      ...token,
      refreshToken: typeof response.json.refresh_token === "string" ? response.json.refresh_token : undefined,
      expiresIn: typeof response.json.expires_in === "number" ? response.json.expires_in : undefined,
    };
  };

  auth.revokeToken = async (token: string) => {
    if (!options.clientSecret) throw new DeviceFlowError({ message: "clientSecret is required to revoke tokens", code: "missing_client_secret" });
    const response = await post(`/applications/${options.clientId}/token`, {
      access_token: token,
      client_id: options.clientId,
      client_secret: options.clientSecret,
    });
    if (response.status !== 204 && response.status !== 200) {
      throw new DeviceFlowError({ message: "token revocation failed", status: response.status });
    }
  };

  return auth;
}
