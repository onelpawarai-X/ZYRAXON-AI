// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test";
import { DeviceFlowError, createOAuthDeviceAuth } from "../src/index";

const servers: Array<ReturnType<typeof Bun.serve>> = [];
afterAll(() => {
  for (const server of servers) server.stop(true);
});

interface Call {
  path: string;
  form: URLSearchParams;
}

function startGitHubOAuth(handler: (call: Call, attempt: number) => Response | Promise<Response>) {
  const calls: Call[] = [];
  let attempts = 0;
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      attempts += 1;
      const url = new URL(request.url);
      const call: Call = { path: url.pathname, form: new URLSearchParams(await request.text()) };
      calls.push(call);
      return handler(call, attempts);
    },
  });
  servers.push(server);
  return { calls, baseUrl: `http://127.0.0.1:${server.port}` };
}

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

describe("device flow", () => {
  test("requests a code, surfaces instructions and polls until a token is issued", async () => {
    let polls = 0;
    const { calls, baseUrl } = startGitHubOAuth((call) => {
      if (call.path === "/login/device/code") {
        return json({ device_code: "dev-1", user_code: "ABCD-1234", verification_uri: "https://github.com/login/device", expires_in: 900, interval: 2 });
      }
      polls += 1;
      if (polls === 1) return json({ error: "authorization_pending" });
      if (polls === 2) return json({ error: "slow_down" });
      return json({ access_token: "gho_token", token_type: "bearer", scope: "repo,read:user" });
    });

    const prompts: string[] = [];
    const sleeps: number[] = [];
    const auth = createOAuthDeviceAuth({
      clientId: "Iv1.client",
      scopes: ["repo", "read:user"],
      baseUrl,
      onVerification: (verification) => prompts.push(`${verification.userCode}|${verification.verificationUri}|${verification.interval}`),
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });

    const token = await auth();
    expect(token).toEqual({ type: "token", tokenType: "bearer", token: "gho_token", scopes: ["repo", "read:user"] });
    expect(prompts).toEqual(["ABCD-1234|https://github.com/login/device|2"]);
    expect(sleeps).toEqual([2000, 2000, 7000]);
    expect(calls[0]!.form.get("client_id")).toBe("Iv1.client");
    expect(calls[0]!.form.get("scope")).toBe("repo read:user");
    expect(calls[1]!.form.get("grant_type")).toBe("urn:ietf:params:oauth:grant-type:device_code");
    expect(calls[1]!.form.get("device_code")).toBe("dev-1");
  });

  test("omits the scope and secret for public clients", async () => {
    const { calls, baseUrl } = startGitHubOAuth((call) =>
      call.path === "/login/device/code"
        ? json({ device_code: "d", user_code: "u", verification_uri: "v", expires_in: 60, interval: 1 })
        : json({ access_token: "t", token_type: "bearer" }),
    );
    const auth = createOAuthDeviceAuth({ clientId: "public", baseUrl, onVerification: () => {}, sleep: async () => {} });
    const token = await auth();
    expect(token.scopes).toEqual([]);
    expect(calls[0]!.form.get("scope")).toBeNull();
    expect(calls[1]!.form.get("client_secret")).toBeNull();
  });

  test("passes the client secret for confidential clients", async () => {
    const { calls, baseUrl } = startGitHubOAuth((call) =>
      call.path === "/login/device/code"
        ? json({ device_code: "d", user_code: "u", verification_uri: "v", expires_in: 60, interval: 1 })
        : json({ access_token: "t" }),
    );
    const auth = createOAuthDeviceAuth({ clientId: "conf", clientSecret: "shh", baseUrl, onVerification: () => {}, sleep: async () => {} });
    await auth();
    expect(calls[1]!.form.get("client_secret")).toBe("shh");
  });

  test("maps access_denied and expired_token", async () => {
    const denied = startGitHubOAuth((call) =>
      call.path === "/login/device/code"
        ? json({ device_code: "d", user_code: "u", verification_uri: "v", expires_in: 60, interval: 1 })
        : json({ error: "access_denied", error_description: "The user denied the request" }),
    );
    const deniedAuth = createOAuthDeviceAuth({ clientId: "c", baseUrl: denied.baseUrl, onVerification: () => {}, sleep: async () => {} });
    const deniedError = (await deniedAuth().catch((e) => e)) as DeviceFlowError;
    expect(deniedError).toBeInstanceOf(DeviceFlowError);
    expect(deniedError.code).toBe("access_denied");
    expect(deniedError.description).toContain("denied");

    const expired = startGitHubOAuth((call) =>
      call.path === "/login/device/code"
        ? json({ device_code: "d", user_code: "u", verification_uri: "v", expires_in: 60, interval: 1 })
        : json({ error: "expired_token" }),
    );
    const expiredAuth = createOAuthDeviceAuth({ clientId: "c", baseUrl: expired.baseUrl, onVerification: () => {}, sleep: async () => {} });
    await expect(expiredAuth()).rejects.toThrow(/expired_token/);
  });

  test("stops when the local deadline passes", async () => {
    let now = 0;
    const { baseUrl } = startGitHubOAuth((call) =>
      call.path === "/login/device/code"
        ? json({ device_code: "d", user_code: "u", verification_uri: "v", expires_in: 1, interval: 1 })
        : json({ error: "authorization_pending" }),
    );
    const auth = createOAuthDeviceAuth({
      clientId: "c",
      baseUrl,
      onVerification: () => {},
      now: () => now,
      sleep: async (ms) => {
        now += ms;
      },
    });
    await expect(auth()).rejects.toThrow(/expired before authorisation/);
  });

  test("validates the client id and device code response", async () => {
    expect(() => createOAuthDeviceAuth({ clientId: "", onVerification: () => {} })).toThrow(/clientId is required/);

    const { baseUrl } = startGitHubOAuth(() => json({ error: "unauthorized_client" }, 400));
    const auth = createOAuthDeviceAuth({ clientId: "c", baseUrl, onVerification: () => {} });
    const error = (await auth().catch((e) => e)) as DeviceFlowError;
    expect(error.code).toBe("unauthorized_client");
    expect(error.status).toBe(400);
  });
});

describe("refresh and revoke", () => {
  test("refreshes a token and returns the rotated refresh token", async () => {
    const { calls, baseUrl } = startGitHubOAuth(() =>
      json({ access_token: "gho_new", token_type: "bearer", refresh_token: "ghr_2", expires_in: 28800, scope: "repo" }),
    );
    const auth = createOAuthDeviceAuth({ clientId: "c", clientSecret: "s", baseUrl, onVerification: () => {} });
    const refreshed = await auth.refreshToken("ghr_1");
    expect(refreshed).toMatchObject({ token: "gho_new", refreshToken: "ghr_2", expiresIn: 28800, scopes: ["repo"] });
    expect(calls[0]!.form.get("grant_type")).toBe("refresh_token");
    expect(calls[0]!.form.get("refresh_token")).toBe("ghr_1");
  });

  test("requires a client secret for refresh and revoke", async () => {
    const auth = createOAuthDeviceAuth({ clientId: "c", onVerification: () => {} });
    await expect(auth.refreshToken("x")).rejects.toThrow(/clientSecret/);
    await expect(auth.revokeToken("x")).rejects.toThrow(/clientSecret/);
  });

  test("revokes tokens", async () => {
    const { calls, baseUrl } = startGitHubOAuth(() => new Response(null, { status: 204 }));
    const auth = createOAuthDeviceAuth({ clientId: "c", clientSecret: "s", baseUrl, onVerification: () => {} });
    await auth.revokeToken("gho_token");
    expect(calls[0]!.path).toBe("/applications/c/token");
    expect(calls[0]!.form.get("access_token")).toBe("gho_token");
  });
});
