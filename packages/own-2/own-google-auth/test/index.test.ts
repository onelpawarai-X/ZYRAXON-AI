// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterAll, beforeAll, describe, test } from "bun:test"
import { expect, startTestServer, type TestServer } from "../../testkit/src/index.ts"
import { createPublicKey, generateKeyPairSync } from "node:crypto"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  GoogleAuth,
  GoogleAuthError,
  OAuth2Client,
  base64UrlEncode,
  decodeJwt,
  googleFetch,
  readCredentialsFile,
  signJwt,
  verifyClaims,
  verifyJwtSignature,
} from "@zyraxon-ai/own-google-auth"

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
})

const serviceAccount = {
  type: "service_account",
  project_id: "demo-project",
  client_email: "svc@demo-project.iam.gserviceaccount.com",
  private_key: privateKey,
  private_key_id: "kid-1",
}

let server: TestServer
let base: string
let dir: string
let tokenRequests: URLSearchParams[] = []
const issuedTokens: string[] = []
let retryAttempts = 0

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "own-google-"))
  server = await startTestServer(async (request) => {
      const url = new URL(request.url)
      if (url.pathname === "/token") {
        const body = new URLSearchParams(await request.text())
        tokenRequests.push(body)
        const token = `token-${tokenRequests.length}`
        issuedTokens.push(token)
        return Response.json({ access_token: token, expires_in: 3600, token_type: "Bearer", scope: body.get("scope") ?? undefined })
      }
      if (url.pathname === "/resource") {
        const auth = request.headers.get("authorization") ?? ""
        if (/^Bearer token-\d+$/.test(auth)) return Response.json({ ok: true, auth })
        return new Response("unauthorized", { status: 401 })
      }
      if (url.pathname === "/retry-resource") {
        // Reject exactly once so the refresh-on-401 path is exercised.
        retryAttempts++
        if (retryAttempts === 1) return new Response("unauthorized", { status: 401 })
        return Response.json({ ok: true })
      }
      if (url.pathname === "/computeMetadata/v1/project/project-id") {
        if (request.headers.get("metadata-flavor") !== "Google") return new Response("missing flavor", { status: 403 })
        return new Response("metadata-project")
      }
      if (url.pathname === "/computeMetadata/v1/instance/service-accounts/default/token") {
        return Response.json({ access_token: "metadata-token", expires_in: 3600 })
      }
      if (url.pathname === "/jwks") {
        const jwk = createPublicKey(publicKey).export({ format: "jwk" })
        return Response.json({ keys: [{ ...jwk, kid: "kid-1", alg: "RS256" }] })
      }
      return new Response("not found", { status: 404 })
  })
  base = server.url
})

afterAll(async () => {
  await server.close()
  await rm(dir, { recursive: true, force: true })
})

describe("JWT primitives", () => {
  test("signs and verifies RS256 assertions", () => {
    const token = signJwt({ iss: "issuer", aud: "audience", iat: 1, exp: 2, scope: "a b" }, privateKey, "kid-1")
    const decoded = decodeJwt(token)
    expect(decoded.header).toEqual({ alg: "RS256", typ: "JWT", kid: "kid-1" })
    expect(decoded.payload.scope).toBe("a b")
    expect(verifyJwtSignature(token, publicKey)).toBe(true)
    const tampered = `${token.slice(0, -3)}abc`
    expect(verifyJwtSignature(tampered, publicKey)).toBe(false)
    expect(() => decodeJwt("not.a")).toThrow(GoogleAuthError)
  })

  test("validates audience, issuer and expiry claims", () => {
    const now = Math.floor(Date.now() / 1000)
    expect(() => verifyClaims({ aud: "a", iss: "i", exp: now + 60 }, { audience: "a", issuer: "i" })).not.toThrow()
    expect(() => verifyClaims({ aud: "b" }, { audience: "a" })).toThrow(GoogleAuthError)
    expect(() => verifyClaims({ iss: "x" }, { issuer: "i" })).toThrow(GoogleAuthError)
    expect(() => verifyClaims({ exp: now - 600 })).toThrow(/expired/)
    expect(() => verifyClaims({ nbf: now + 600 })).toThrow(/not valid yet/)
  })
})

describe("service account flow", () => {
  test("exchanges a signed assertion for a cached access token", async () => {
    tokenRequests = []
    const auth = new GoogleAuth({ credentials: serviceAccount, scopes: ["https://www.googleapis.com/auth/cloud-platform"], tokenUrl: `${base}/token` })
    const token = await auth.getAccessToken()
    expect(token.access_token).toBe("token-1")
    expect(token.expiry_date).toBeGreaterThan(Date.now())
    const body = tokenRequests[0]!
    expect(body.get("grant_type")).toBe("urn:ietf:params:oauth:grant-type:jwt-bearer")
    const assertion = body.get("assertion")!
    const decoded = decodeJwt(assertion)
    expect(decoded.payload.iss).toBe(serviceAccount.client_email)
    expect(decoded.payload.scope).toContain("cloud-platform")
    expect(verifyJwtSignature(assertion, publicKey)).toBe(true)
    // Cached: no second request
    await auth.getAccessToken()
    expect(tokenRequests).toHaveLength(1)
    expect(await auth.getProjectId()).toBe("demo-project")
  })

  test("adds bearer tokens to requests and refreshes on 401", async () => {
    tokenRequests = []
    const auth = new GoogleAuth({ credentials: serviceAccount, tokenUrl: `${base}/token` })
    const response = await auth.request<{ ok: boolean }>({ url: `${base}/resource` })
    expect(response.status).toBe(200)
    expect(response.data.ok).toBe(true)

    const retrying = new GoogleAuth({ credentials: serviceAccount, tokenUrl: `${base}/token` })
    // Force the first token to be "token-1" then clear cache so a 401 triggers refresh.
    await retrying.getAccessToken()
    const result = await retrying.request<{ ok: boolean }>({ url: `${base}/retry-resource` })
    expect(result.status).toBe(200)
  })

  test("googleFetch injects the authorization header", async () => {
    const auth = new GoogleAuth({ credentials: serviceAccount, tokenUrl: `${base}/token` })
    const doFetch = googleFetch(auth)
    const response = await doFetch(`${base}/resource`)
    expect(response.status).toBe(200)
  })
})

describe("application default credentials", () => {
  test("reads GOOGLE_APPLICATION_CREDENTIALS", async () => {
    const path = join(dir, "sa.json")
    await writeFile(path, JSON.stringify({ ...serviceAccount, private_key: privateKey }))
    const previous = process.env.GOOGLE_APPLICATION_CREDENTIALS
    process.env.GOOGLE_APPLICATION_CREDENTIALS = path
    try {
      const auth = new GoogleAuth({ tokenUrl: `${base}/token` })
      const credentials = await auth.getCredentials()
      expect("client_email" in credentials && credentials.client_email).toBe(serviceAccount.client_email)
      expect(await auth.getAccessToken()).toMatchObject({ access_token: expect.stringContaining("token-") })
    } finally {
      if (previous === undefined) delete process.env.GOOGLE_APPLICATION_CREDENTIALS
      else process.env.GOOGLE_APPLICATION_CREDENTIALS = previous
    }
    await expect(readCredentialsFile(join(dir, "missing.json"))).rejects.toThrow(GoogleAuthError)
  })

  test("uses the metadata server when available", async () => {
    const previous = process.env.GOOGLE_APPLICATION_CREDENTIALS
    delete process.env.GOOGLE_APPLICATION_CREDENTIALS
    try {
      const auth = new GoogleAuth({ metadataHost: base })
      expect(await auth.getProjectId()).toBe("metadata-project")
      const token = await auth.getAccessToken()
      expect(token.access_token).toBe("metadata-token")
    } finally {
      if (previous !== undefined) process.env.GOOGLE_APPLICATION_CREDENTIALS = previous
    }
    const isolated = new GoogleAuth({ metadataHost: "http://127.0.0.1:1", disableMetadata: true })
    await expect(isolated.getCredentials()).rejects.toThrow(GoogleAuthError)
  })
})

describe("id token verification", () => {
  test("verifies signature via JWKS and validates claims", async () => {
    const now = Math.floor(Date.now() / 1000)
    const idToken = signJwt(
      { iss: "https://accounts.google.com", aud: "client-123", sub: "user-1", iat: now, exp: now + 3600 },
      privateKey,
      "kid-1",
    )
    const auth = new GoogleAuth({ disableMetadata: true })
    const payload = await auth.verifyIdToken(idToken, { audience: "client-123", jwksUrl: `${base}/jwks` })
    expect(payload.sub).toBe("user-1")

    const wrongAudience = signJwt({ aud: "other", iss: "accounts.google.com", exp: now + 60 }, privateKey, "kid-1")
    await expect(auth.verifyIdToken(wrongAudience, { audience: "client-123", jwksUrl: `${base}/jwks` })).rejects.toThrow(/audience/)

    const forged = signJwt({ aud: "client-123", iss: "accounts.google.com", exp: now + 60 }, generateKeyPairSync("rsa", {
      modulusLength: 2048,
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
    }).privateKey, "kid-1")
    await expect(auth.verifyIdToken(forged, { audience: "client-123", jwksUrl: `${base}/jwks` })).rejects.toThrow(/signature/)
  })
})

describe("OAuth2 client", () => {
  test("builds auth urls and exchanges codes", async () => {
    const client = new OAuth2Client({ clientId: "cid", clientSecret: "secret", redirectUri: `${base}/cb`, tokenUrl: `${base}/token` })
    const url = new URL(client.generateAuthUrl({ scopes: ["a", "b"], state: "xyz", prompt: "consent" }))
    expect(url.searchParams.get("client_id")).toBe("cid")
    expect(url.searchParams.get("scope")).toBe("a b")
    expect(url.searchParams.get("state")).toBe("xyz")
    const tokens = await client.getToken("auth-code")
    expect(tokens.access_token).toBeTruthy()
    expect(client.getCredentials()?.access_token).toBe(tokens.access_token)
    client.setCredentials({ access_token: "manual", refresh_token: "r1" })
    const refreshed = await client.refreshAccessToken()
    expect(refreshed.access_token).toBeTruthy()
    await expect(new OAuth2Client({ clientId: "a", clientSecret: "b" }).refreshAccessToken()).rejects.toThrow(GoogleAuthError)
    expect(base64UrlEncode("hi")).toBe("aGk")
  })
})
