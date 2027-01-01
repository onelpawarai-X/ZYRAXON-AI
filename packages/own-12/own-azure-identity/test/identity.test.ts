// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test";
import { createPrivateKey, createPublicKey, createVerify, X509Certificate } from "node:crypto";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AuthenticationError,
  AzureCliCredential,
  ChainedTokenCredential,
  ClientCertificateCredential,
  ClientSecretCredential,
  CredentialUnavailableError,
  DeviceCodeCredential,
  EnvironmentCredential,
  ManagedIdentityCredential,
  TokenCache,
  decodeJwtPayload,
  formatScope,
  normalizeScopes,
} from "../src/credentials";

const servers: Array<ReturnType<typeof Bun.serve>> = [];
afterAll(() => {
  for (const server of servers) server.stop(true);
});

function jwt(claims: Record<string, unknown>): string {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "none", typ: "JWT" })}.${encode(claims)}.signature`;
}

interface TokenCall {
  path: string;
  form: URLSearchParams;
  headers: Headers;
}

/** Minimal Azure AD token endpoint. */
function startAad(handler: (call: TokenCall, attempt: number) => Response | Promise<Response>) {
  const calls: TokenCall[] = [];
  let attempts = 0;
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      attempts += 1;
      const call: TokenCall = {
        path: url.pathname,
        form: new URLSearchParams(await request.text()),
        headers: request.headers,
      };
      calls.push(call);
      return handler(call, attempts);
    },
  });
  servers.push(server);
  return { calls, authority: `http://127.0.0.1:${server.port}` };
}

const success = (claims: Record<string, unknown> = { sub: "user" }) =>
  Response.json({ access_token: jwt(claims), expires_in: 3600, token_type: "Bearer" });

describe("ClientSecretCredential", () => {
  test("requests a client_credentials token with formatted scopes", async () => {
    const { calls, authority } = startAad(() => success());
    const credential = new ClientSecretCredential({
      tenantId: "tenant-1",
      clientId: "client-1",
      clientSecret: "secret",
      authorityHost: authority,
    });
    const token = await credential.getToken("https://management.azure.com");
    expect(token.token.split(".")).toHaveLength(3);
    expect(token.expiresOnTimestamp).toBeGreaterThan(Date.now());
    expect(calls[0]!.path).toBe("/tenant-1/oauth2/v2.0/token");
    expect(calls[0]!.form.get("grant_type")).toBe("client_credentials");
    expect(calls[0]!.form.get("client_id")).toBe("client-1");
    expect(calls[0]!.form.get("client_secret")).toBe("secret");
    expect(calls[0]!.form.get("scope")).toBe("https://management.azure.com/.default");
  });

  test("caches tokens and refreshes only after the skew window", async () => {
    const { calls, authority } = startAad(() => success());
    let now = Date.parse("2030-01-01T00:00:00Z");
    const credential = new ClientSecretCredential({
      tenantId: "t",
      clientId: "c",
      clientSecret: "s",
      authorityHost: authority,
      clock: () => now,
      refreshSkewMs: 60_000,
    });

    const first = await credential.getToken(["https://vault.azure.net/.default"]);
    const second = await credential.getToken(["https://vault.azure.net/.default"]);
    expect(second.token).toBe(first.token);
    expect(calls).toHaveLength(1);

    now += 3600 * 1000 - 30_000; // inside the refresh skew
    await credential.getToken(["https://vault.azure.net/.default"]);
    expect(calls).toHaveLength(2);
  });

  test("collapses concurrent requests into one token call", async () => {
    const { calls, authority } = startAad(async () => {
      await Bun.sleep(10);
      return success();
    });
    const credential = new ClientSecretCredential({ tenantId: "t", clientId: "c", clientSecret: "s", authorityHost: authority });
    const tokens = await Promise.all([
      credential.getToken("https://storage.azure.com"),
      credential.getToken("https://storage.azure.com"),
      credential.getToken("https://storage.azure.com"),
    ]);
    expect(calls).toHaveLength(1);
    expect(new Set(tokens.map((token) => token.token)).size).toBe(1);
  });

  test("maps AAD errors into typed authentication errors", async () => {
    const { authority } = startAad(() =>
      Response.json(
        { error: "invalid_client", error_description: "AADSTS7000215: Invalid client secret provided.", error_codes: [7000215] },
        { status: 401 },
      ),
    );
    const credential = new ClientSecretCredential({ tenantId: "t", clientId: "c", clientSecret: "bad", authorityHost: authority });
    const error = (await credential.getToken("https://management.azure.com").catch((e) => e)) as AuthenticationError;
    expect(error).toBeInstanceOf(AuthenticationError);
    expect(error.errorCode).toBe("invalid_client");
    expect(error.statusCode).toBe(401);
    expect(error.message).toContain("AADSTS7000215");
  });

  test("validates constructor input", () => {
    expect(() => new ClientSecretCredential({ tenantId: "", clientId: "c", clientSecret: "s" })).toThrow(/tenantId/);
    expect(() => new ClientSecretCredential({ tenantId: "t", clientId: "", clientSecret: "s" })).toThrow(/clientId/);
    expect(() => new ClientSecretCredential({ tenantId: "t", clientId: "c", clientSecret: "" })).toThrow(/clientSecret/);
  });
});

describe("ClientCertificateCredential", () => {
  async function certificateMaterial() {
    const dir = await mkdtemp(join(tmpdir(), "own-azure-cert-"));
    const keyPath = join(dir, "key.pem");
    const certPath = join(dir, "cert.pem");
    const result = Bun.spawnSync([
      "openssl",
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      keyPath,
      "-out",
      certPath,
      "-days",
      "1",
      "-subj",
      "/CN=zyraxon-test",
    ]);
    if (result.exitCode !== 0) throw new Error(`openssl failed: ${result.stderr.toString()}`);
    return {
      keyPem: await readFile(keyPath, "utf8"),
      certPem: await readFile(certPath, "utf8"),
    };
  }

  test("builds a verifiable RS256 client assertion with the x5t thumbprint", async () => {
    const { keyPem, certPem } = await certificateMaterial();
    const credential = new ClientCertificateCredential({
      tenantId: "t",
      clientId: "client-cert",
      certificatePem: certPem,
      privateKeyPem: keyPem,
    });

    const assertion = await credential.createClientAssertion("https://login.microsoftonline.com/t/oauth2/v2.0/token", Date.parse("2030-01-01T00:00:00Z"));
    const [headerPart, payloadPart, signaturePart] = assertion.split(".");
    const header = JSON.parse(Buffer.from(headerPart!, "base64url").toString()) as Record<string, string>;
    const payload = JSON.parse(Buffer.from(payloadPart!, "base64url").toString()) as Record<string, unknown>;

    expect(header.alg).toBe("RS256");
    expect(header.typ).toBe("JWT");
    const expectedThumbprint = Buffer.from(new X509Certificate(certPem).fingerprint.replace(/:/g, ""), "hex").toString("base64url");
    expect(header.x5t).toBe(expectedThumbprint);
    expect(payload).toMatchObject({ iss: "client-cert", sub: "client-cert", aud: "https://login.microsoftonline.com/t/oauth2/v2.0/token" });
    expect(payload.exp).toBeGreaterThan(payload.nbf as number);

    const publicKey = createPublicKey(createPrivateKey(keyPem)).export({ type: "spki", format: "pem" });
    const verifier = createVerify("RSA-SHA256");
    verifier.update(`${headerPart}.${payloadPart}`);
    expect(verifier.verify(publicKey, Buffer.from(signaturePart!, "base64url"))).toBe(true);
  });

  test("sends the assertion to the token endpoint", async () => {
    const { keyPem, certPem } = await certificateMaterial();
    const { calls, authority } = startAad(() => success());
    const credential = new ClientCertificateCredential({
      tenantId: "tenant",
      clientId: "client-cert",
      certificatePem: certPem,
      privateKeyPem: keyPem,
      authorityHost: authority,
    });
    const token = await credential.getToken("https://management.azure.com");
    expect(token.token).toBeTruthy();
    expect(calls[0]!.form.get("grant_type")).toBe("client_credentials");
    expect(calls[0]!.form.get("client_assertion_type")).toBe("urn:ietf:params:oauth:client-assertion-type:jwt-bearer");
    expect(calls[0]!.form.get("client_assertion")!.split(".")).toHaveLength(3);
  });

  test("rejects malformed key material", async () => {
    const credential = new ClientCertificateCredential({ tenantId: "t", clientId: "c", privateKeyPem: "not a key" });
    await expect(credential.createClientAssertion("aud")).rejects.toThrow();
  });
});

describe("ManagedIdentityCredential", () => {
  test("uses the App Service identity endpoint with the identity header", async () => {
    const seen: Array<{ url: string; header: string | null }> = [];
    const server = Bun.serve({
      port: 0,
      fetch(request) {
        const url = new URL(request.url);
        seen.push({ url: url.toString(), header: request.headers.get("x-identity-header") });
        return Response.json({ access_token: jwt({ appid: "mi" }), expires_in: 3600 });
      },
    });
    servers.push(server);

    const credential = new ManagedIdentityCredential({
      clientId: "mi-client",
      identityEndpoint: `http://127.0.0.1:${server.port}/msi/token`,
      env: { IDENTITY_HEADER: "secret-header" },
    });
    const token = await credential.getToken("https://storage.azure.com");
    expect(token.token).toBeTruthy();
    expect(seen[0]!.url).toContain("api-version=2019-08-01");
    expect(seen[0]!.url).toContain("resource=https%3A%2F%2Fstorage.azure.com");
    expect(seen[0]!.url).toContain("client_id=mi-client");
    expect(seen[0]!.header).toBe("secret-header");
  });

  test("reports IMDS failures as credential-unavailable", async () => {
    const credential = new ManagedIdentityCredential({
      fetch: (async () => new Response("nope", { status: 400 })) as unknown as typeof fetch,
    });
    await expect(credential.getToken("https://management.azure.com")).rejects.toThrow(CredentialUnavailableError);
  });
});

describe("AzureCliCredential", () => {
  test("invokes az with the resource and parses the JSON contract", async () => {
    const invocations: Array<{ command: string; args: string[] }> = [];
    const credential = new AzureCliCredential({
      exec: async (command, args) => {
        invocations.push({ command, args });
        return JSON.stringify({ accessToken: jwt({ upn: "me" }), expiresOn: "2030-01-01 00:00:00.000000", expires_on: 1893456000 });
      },
      tenantId: "tenant-x",
    });
    const token = await credential.getToken("https://vault.azure.net/.default");
    expect(token.expiresOnTimestamp).toBe(1893456000 * 1000);
    expect(invocations[0]!.command).toBe("az");
    expect(invocations[0]!.args).toContain("get-access-token");
    expect(invocations[0]!.args).toContain("--resource");
    expect(invocations[0]!.args).toContain("https://vault.azure.net");
    expect(invocations[0]!.args).toEqual(expect.arrayContaining(["--tenant", "tenant-x"]));
  });

  test("surfaces CLI failures as credential-unavailable", async () => {
    const credential = new AzureCliCredential({
      exec: async () => {
        throw new Error("az: command not found");
      },
    });
    await expect(credential.getToken("https://management.azure.com")).rejects.toThrow(CredentialUnavailableError);
  });

  test("rejects invalid CLI output", async () => {
    const credential = new AzureCliCredential({ exec: async () => "not json" });
    await expect(credential.getToken("https://management.azure.com")).rejects.toThrow(/invalid JSON/);
  });
});

describe("DeviceCodeCredential", () => {
  test("polls through authorization_pending and slow_down until a token is issued", async () => {
    let polls = 0;
    const { calls, authority } = startAad((call) => {
      if (call.path.endsWith("/devicecode")) {
        return Response.json({
          device_code: "device-123",
          user_code: "ABCD-EFGH",
          verification_uri: "https://microsoft.com/devicelogin",
          message: "visit the URL",
          expires_in: 900,
          interval: 1,
        });
      }
      polls += 1;
      if (polls === 1) return Response.json({ error: "authorization_pending" }, { status: 400 });
      if (polls === 2) return Response.json({ error: "slow_down" }, { status: 400 });
      return success({ upn: "device-user" });
    });

    const prompts: string[] = [];
    const sleeps: number[] = [];
    const credential = new DeviceCodeCredential({
      tenantId: "t",
      clientId: "device-client",
      authorityHost: authority,
      userPrompt: (info) => prompts.push(`${info.userCode}@${info.verificationUri}`),
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });

    const token = await credential.getToken("https://graph.microsoft.com");
    expect(decodeJwtPayload(token.token)?.upn).toBe("device-user");
    expect(prompts).toEqual(["ABCD-EFGH@https://microsoft.com/devicelogin"]);
    expect(sleeps).toEqual([1000, 1000, 6000]);
    expect(calls[0]!.form.get("scope")).toBe("https://graph.microsoft.com/.default");
    expect(calls[1]!.form.get("grant_type")).toBe("urn:ietf:params:oauth:grant-type:device_code");
    expect(calls[1]!.form.get("device_code")).toBe("device-123");
  });

  test("fails fast on terminal device code errors", async () => {
    const { authority } = startAad((call) => {
      if (call.path.endsWith("/devicecode")) {
        return Response.json({ device_code: "d", user_code: "u", verification_uri: "v", expires_in: 60, interval: 1 });
      }
      return Response.json({ error: "expired_token", error_description: "code expired" }, { status: 400 });
    });
    const credential = new DeviceCodeCredential({ tenantId: "t", clientId: "c", authorityHost: authority, sleep: async () => {} });
    const error = (await credential.getToken("https://graph.microsoft.com").catch((e) => e)) as AuthenticationError;
    expect(error.errorCode).toBe("expired_token");
    expect(error.message).toContain("code expired");
  });
});

describe("EnvironmentCredential", () => {
  test("uses AZURE_CLIENT_SECRET when present", async () => {
    const { authority, calls } = startAad(() => success());
    const credential = new EnvironmentCredential({
      env: { AZURE_TENANT_ID: "t", AZURE_CLIENT_ID: "c", AZURE_CLIENT_SECRET: "s" },
      authorityHost: authority,
    });
    expect((await credential.getToken("https://management.azure.com"))!.token).toBeTruthy();
    expect(calls[0]!.form.get("client_secret")).toBe("s");
  });

  test("throws when no environment configuration is complete", () => {
    expect(() => new EnvironmentCredential({ env: {} })).toThrow(CredentialUnavailableError);
    expect(() => new EnvironmentCredential({ env: { AZURE_TENANT_ID: "t", AZURE_CLIENT_ID: "c" } })).toThrow(/AZURE_CLIENT_SECRET/);
  });
});

describe("ChainedTokenCredential", () => {
  test("falls through to the first working source", async () => {
    const credential = new ChainedTokenCredential([
      {
        name: "broken",
        credential: { getToken: async () => Promise.reject(new CredentialUnavailableError("no")) },
      },
      { name: "static", credential: { getToken: async () => ({ token: "tok", expiresOnTimestamp: Date.now() + 60_000 }) } },
    ]);
    expect((await credential.getToken("scope")).token).toBe("tok");
  });

  test("aggregates every failure", async () => {
    const credential = new ChainedTokenCredential([
      { name: "a", credential: { getToken: async () => null } },
      { name: "b", credential: { getToken: async () => Promise.reject(new Error("boom")) } },
    ]);
    await expect(credential.getToken("scope")).rejects.toThrow(/a: returned no token; b: boom/);
  });

  test("requires at least one source", () => {
    expect(() => new ChainedTokenCredential([])).toThrow(/at least one source/);
  });
});

describe("helpers", () => {
  test("normalizeScopes rejects empty input and trims entries", () => {
    expect(normalizeScopes([" a ", "b"])).toEqual(["a", "b"]);
    expect(() => normalizeScopes([])).toThrow(/at least one scope/);
  });

  test("formatScope appends .default once", () => {
    expect(formatScope("https://management.azure.com/")).toBe("https://management.azure.com/.default");
    expect(formatScope("https://management.azure.com/.default")).toBe("https://management.azure.com/.default");
    expect(formatScope("api://app-id")).toBe("api://app-id/.default");
  });

  test("decodeJwtPayload returns claims or undefined", () => {
    expect(decodeJwtPayload(jwt({ oid: "abc" }))).toEqual({ oid: "abc" });
    expect(decodeJwtPayload("not-a-jwt")).toBeUndefined();
  });

  test("TokenCache expires entries inside the skew window", () => {
    const cache = new TokenCache();
    cache.set("c", "t", "s", { token: "x", expiresOnTimestamp: 1_000_000 });
    expect(cache.get("c", "t", "s", 0, 999_000)).toBeDefined();
    expect(cache.get("c", "t", "s", 60_000, 950_000)).toBeUndefined();
    expect(cache.size).toBe(0);
    cache.set("c", "t", "s", { token: "y", expiresOnTimestamp: 1_000_000 });
    cache.clear();
    expect(cache.size).toBe(0);
  });
});
