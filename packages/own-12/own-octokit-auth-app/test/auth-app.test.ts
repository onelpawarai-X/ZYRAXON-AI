// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test";
import { createPrivateKey, createPublicKey, createVerify, generateKeyPairSync } from "node:crypto";
import { AppAuthError, createAppAuth, decodeJwt } from "../src/index";

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});

const servers: Array<ReturnType<typeof Bun.serve>> = [];
afterAll(() => {
  for (const server of servers) server.stop(true);
});

interface Recorded {
  method: string;
  path: string;
  authorization: string | null;
  body: Record<string, unknown> | undefined;
}

function startGitHubApp() {
  const requests: Recorded[] = [];
  let issued = 0;
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      const text = await request.text();
      requests.push({
        method: request.method,
        path: url.pathname,
        authorization: request.headers.get("authorization"),
        body: text ? (JSON.parse(text) as Record<string, unknown>) : undefined,
      });

      const json = (payload: unknown, status = 200) => new Response(JSON.stringify(payload), { status, headers: { "content-type": "application/json" } });

      if (url.pathname === "/app/installations/404/access_tokens") return json({ message: "Not Found" }, 404);
      if (url.pathname === "/repos/zyraxon/api/installation") return json({ id: 77 });
      if (url.pathname === "/users/zyraxon/installation") return json({ id: 88 });
      if (url.pathname.endsWith("/access_tokens")) {
        issued += 1;
        return json(
          {
            token: `ghs_installation_${issued}`,
            expires_at: new Date(Date.now() + 3600_000).toISOString(),
            permissions: { contents: "write", issues: "read" },
            repository_selection: "selected",
            repositories: [{ id: 1, full_name: "zyraxon/api" }],
          },
          201,
        );
      }
      return json({ message: "unexpected" }, 404);
    },
  });
  servers.push(server);
  return { requests, baseUrl: `http://127.0.0.1:${server.port}` };
}

function verifyJwt(token: string): Record<string, unknown> {
  const [headerPart, payloadPart, signaturePart] = token.split(".");
  const verifier = createVerify("RSA-SHA256");
  verifier.update(`${headerPart}.${payloadPart}`);
  expect(verifier.verify(createPublicKey(publicKey), Buffer.from(signaturePart!, "base64url"))).toBe(true);
  expect(decodeJwt(token).header.alg).toBe("RS256");
  return decodeJwt(token).payload;
}

describe("app JWT", () => {
  test("signs a verifiable JWT with the app id as issuer", async () => {
    const { baseUrl } = startGitHubApp();
    const auth = createAppAuth({ appId: 1234, privateKey, baseUrl });
    const token = await auth.appJwt();
    const payload = verifyJwt(token);
    expect(payload.iss).toBe("1234");
    expect(Number(payload.exp) - Number(payload.iat)).toBe(600);
    expect(payload.iat).toBeLessThanOrEqual(Math.floor(Date.now() / 1000));
  });

  test("reuses the JWT until shortly before expiry", async () => {
    const { baseUrl } = startGitHubApp();
    let now = 1_700_000_000_000;
    const auth = createAppAuth({ appId: 1, privateKey, baseUrl, now: () => now });
    const first = await auth.appJwt();
    now += 500_000;
    expect(await auth.appJwt()).toBe(first);
    now += 100_000; // inside the 60s refresh skew
    expect(await auth.appJwt()).not.toBe(first);
  });

  test("returns app authentication on demand", async () => {
    const { baseUrl } = startGitHubApp();
    const auth = createAppAuth({ appId: "42", privateKey, baseUrl });
    const result = await auth({ type: "app" });
    expect(result.type).toBe("app");
    if (result.type !== "app") throw new Error("unreachable");
    expect(result.appId).toBe(42);
    expect(verifyJwt(result.token).iss).toBe("42");
  });

  test("rejects malformed private keys", () => {
    expect(() => createAppAuth({ appId: 1, privateKey: "not a key" })).toThrow();
    expect(() => createAppAuth({ appId: 0, privateKey })).toThrow(/appId is required/);
  });
});

describe("installation tokens", () => {
  test("exchanges the app JWT for an installation token and caches it", async () => {
    const { baseUrl, requests } = startGitHubApp();
    const auth = createAppAuth({ appId: 1, privateKey, baseUrl, installationId: 99 });

    const first = await auth();
    expect(first).toMatchObject({ type: "installation", installationId: 99, tokenType: "token" });
    if (first.type !== "installation") throw new Error("unreachable");
    expect(first.token).toBe("ghs_installation_1");
    expect(first.permissions).toEqual({ contents: "write", issues: "read" });
    expect(first.repositorySelection).toBe("selected");

    const tokenRequest = requests[0]!;
    expect(tokenRequest.path).toBe("/app/installations/99/access_tokens");
    expect(tokenRequest.method).toBe("POST");
    expect(verifyJwt(tokenRequest.authorization!.replace("Bearer ", "")).iss).toBe("1");

    const second = await auth();
    expect(second).toEqual(first);
    expect(requests.filter((request) => request.path.endsWith("/access_tokens"))).toHaveLength(1);
  });

  test("refreshes when forced and after expiry", async () => {
    const { baseUrl, requests } = startGitHubApp();
    let now = Date.now();
    const auth = createAppAuth({ appId: 1, privateKey, baseUrl, installationId: 99, now: () => now });

    const first = await auth();
    const refreshed = await auth({ refresh: true });
    expect(first).not.toEqual(refreshed);

    now += 3_700_000; // past the token lifetime
    const third = await auth();
    if (third.type !== "installation") throw new Error("unreachable");
    expect(third.token).toBe("ghs_installation_3");
    expect(requests.filter((request) => request.path.endsWith("/access_tokens"))).toHaveLength(3);
  });

  test("scopes tokens by repository names and permissions", async () => {
    const { baseUrl, requests } = startGitHubApp();
    const auth = createAppAuth({ appId: 1, privateKey, baseUrl, installationId: 5 });
    await auth({ repositoryNames: ["zyraxon/api"], permissions: { contents: "read" } });
    expect(requests[0]!.body).toEqual({ permissions: { contents: "read" }, repositories: ["zyraxon/api"] });
  });

  test("resolves the installation from a repository", async () => {
    const { baseUrl, requests } = startGitHubApp();
    const auth = createAppAuth({ appId: 1, privateKey, baseUrl });
    expect(await auth.installationIdForRepository("zyraxon", "api")).toBe(77);
    expect(requests[0]!.path).toBe("/repos/zyraxon/api/installation");

    const installation = await auth({ repositoryNames: ["zyraxon/api"] });
    expect(installation.type).toBe("installation");
    if (installation.type !== "installation") throw new Error("unreachable");
    expect(installation.installationId).toBe(77);
  });

  test("resolves the installation from an account and rejects bad repository names", async () => {
    const { baseUrl } = startGitHubApp();
    const auth = createAppAuth({ appId: 1, privateKey, baseUrl });
    expect(await auth.installationIdForAccount("zyraxon")).toBe(88);
    await expect(auth({ repositoryNames: ["invalid"] })).rejects.toThrow(/owner\/repo/);
  });

  test("maps API failures and missing installation ids", async () => {
    const { baseUrl } = startGitHubApp();
    const auth = createAppAuth({ appId: 1, privateKey, baseUrl, installationId: 404 });
    const error = (await auth().catch((e) => e)) as AppAuthError;
    expect(error).toBeInstanceOf(AppAuthError);
    expect(error.status).toBe(404);

    const noInstallation = createAppAuth({ appId: 1, privateKey, baseUrl });
    await expect(noInstallation()).rejects.toThrow(/installationId is required/);
  });

  test("clearCache drops cached tokens", async () => {
    const { baseUrl, requests } = startGitHubApp();
    const auth = createAppAuth({ appId: 1, privateKey, baseUrl, installationId: 99 });
    await auth();
    auth.clearCache(99);
    await auth();
    expect(requests.filter((request) => request.path.endsWith("/access_tokens"))).toHaveLength(2);
  });
});

describe("oauth app authentication", () => {
  test("requires client credentials", () => {
    const auth = createAppAuth({ appId: 1, privateKey });
    expect(() => auth.oauthAppAuthentication()).toThrow(/clientId and clientSecret/);

    const withSecret = createAppAuth({ appId: 1, privateKey, clientId: "Iv1.abc", clientSecret: "shh" });
    expect(withSecret.oauthAppAuthentication()).toMatchObject({ type: "oauth-app", clientId: "Iv1.abc" });
  });

  test("decodeJwt rejects malformed tokens", () => {
    expect(() => decodeJwt("nope")).toThrow(/malformed JWT/);
  });
});
