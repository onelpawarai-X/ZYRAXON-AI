// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test";
import {
  JOSEAlgNotAllowed,
  JWEDecryptionFailed,
  JWKSNoMatchingKey,
  JWSSignatureVerificationFailed,
  JWTExpired,
  JWTClaimValidationFailed,
  base64UrlEncode,
  calculateJwkThumbprint,
  compactDecrypt,
  compactEncrypt,
  compactSign,
  compactVerify,
  createLocalJWKSet,
  createRemoteJWKSet,
  decodeJWT,
  decodeProtectedHeader,
  exportJWK,
  flattenedSign,
  flattenedVerify,
  generateKeyPair,
  importJWK,
  publicJwk,
  signJWT,
  verifyJWT,
  type JWK,
} from "../src/index";

const servers: Array<ReturnType<typeof Bun.serve>> = [];
afterAll(() => {
  for (const server of servers) server.stop(true);
});

const rsa = await generateKeyPair("RS256");
const ec256 = await generateKeyPair("ES256");
const ec384 = await generateKeyPair("ES384");
const ec521 = await generateKeyPair("ES512");
const ed = await generateKeyPair("EdDSA");
const hsKey = new Uint8Array(64).fill(7);

describe("JWS", () => {
  test("verifies the RFC 7515 A.1 HS256 example", async () => {
    const token =
      "eyJ0eXAiOiJKV1QiLA0KICJhbGciOiJIUzI1NiJ9.eyJpc3MiOiJqb2UiLA0KICJleHAiOjEzMDA4MTkzODAsDQogImh0dHA6Ly9leGFtcGxlLmNvbS9pc19yb290Ijp0cnVlfQ.dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
    const key: JWK = {
      kty: "oct",
      k: "AyM1SysPpbyDfgZld3umj1qzKObwVMkoqQ-EstJQLr_T-1qS0gZH75aKtMN3Yj0iPS4hcgUuTwjAzZr1Z9CAow",
    };
    const { payload, protectedHeader } = await compactVerify(token, key);
    expect(protectedHeader.alg).toBe("HS256");
    expect(JSON.parse(new TextDecoder().decode(payload)).iss).toBe("joe");
  });

  test("round-trips every supported algorithm", async () => {
    const cases: Array<[string, any, any]> = [
      ["HS256", hsKey, hsKey],
      ["HS384", hsKey, hsKey],
      ["HS512", hsKey, hsKey],
      ["RS256", rsa.privateKey, rsa.publicKey],
      ["PS256", rsa.privateKey, rsa.publicKey],
      ["RS512", rsa.privateKey, rsa.publicKey],
      ["ES256", ec256.privateKey, ec256.publicKey],
      ["ES384", ec384.privateKey, ec384.publicKey],
      ["ES512", ec521.privateKey, ec521.publicKey],
      ["EdDSA", ed.privateKey, ed.publicKey],
    ];
    for (const [alg, signingKey, verifyingKey] of cases) {
      const token = await compactSign("hello world", signingKey, { alg: alg as never, kid: "k1" });
      const verified = await compactVerify(token, verifyingKey, { algorithms: [alg as never] });
      expect(new TextDecoder().decode(verified.payload)).toBe("hello world");
      expect(decodeProtectedHeader(token).kid).toBe("k1");
      expect(decodeProtectedHeader(token).alg).toBe(alg as never);
    }
  });

  test("rejects tampered payloads and disallowed algorithms", async () => {
    const token = await compactSign("payload", hsKey, { alg: "HS256" });
    const [header, , signature] = token.split(".");
    const tampered = `${header}.${base64UrlEncode("other")}.${signature}`;
    await expect(compactVerify(tampered, hsKey)).rejects.toBeInstanceOf(JWSSignatureVerificationFailed);
    await expect(compactVerify(token, hsKey, { algorithms: ["HS512"] })).rejects.toBeInstanceOf(JOSEAlgNotAllowed);
    await expect(compactSign("x", new Uint8Array(4), { alg: "HS256" })).rejects.toThrow(/at least 256 bits/);
  });

  test("supports RFC 7797 unencoded payloads via flattened JSON", async () => {
    const flattened = await flattenedSign("$.02", hsKey, { alg: "HS256", b64: false });
    expect(flattened.payload).toBe("$.02");
    const verified = await flattenedVerify(flattened, hsKey);
    expect(new TextDecoder().decode(verified.payload)).toBe("$.02");
    const broken = { ...flattened, payload: "$.03" };
    await expect(flattenedVerify(broken, hsKey)).rejects.toBeInstanceOf(JWSSignatureVerificationFailed);
  });

  test("exports and imports JWKs", async () => {
    const privateJwk = exportJWK(rsa.privateKey);
    expect(privateJwk.kty).toBe("RSA");
    expect(typeof privateJwk.d).toBe("string");
    const pub = publicJwk(privateJwk);
    expect(pub.d).toBeUndefined();
    const token = await compactSign("abc", importJWK(privateJwk), { alg: "RS256" });
    const verified = await compactVerify(token, importJWK(pub), { algorithms: ["RS256"] });
    expect(new TextDecoder().decode(verified.payload)).toBe("abc");
  });
});

describe("JWT", () => {
  test("signs and verifies registered claims", async () => {
    const token = await signJWT({ sub: "user-1", scope: "read" }, hsKey, {
      alg: "HS256",
      issuer: "https://issuer.test",
      audience: ["api", "web"],
      expiresIn: "1h",
      subject: "user-1",
      jti: "jti-1",
    });
    const { payload, protectedHeader } = await verifyJWT(token, hsKey, {
      issuer: "https://issuer.test",
      audience: "web",
      subject: "user-1",
      algorithms: ["HS256"],
      requiredClaims: ["sub", "jti"],
    });
    expect(payload.scope).toBe("read");
    expect(payload.iss).toBe("https://issuer.test");
    expect(protectedHeader.typ).toBe("JWT");
    expect(decodeJWT(token).sub).toBe("user-1");
  });

  test("rejects expired, not-yet-valid and over-age tokens", async () => {
    const expired = await signJWT({ sub: "a", exp: 1001 }, hsKey, { alg: "HS256", iat: 1000 });
    await expect(verifyJWT(expired, hsKey)).rejects.toBeInstanceOf(JWTExpired);
    const notYet = await signJWT({ sub: "a" }, hsKey, { alg: "HS256", notBefore: "1h" });
    await expect(verifyJWT(notYet, hsKey)).rejects.toBeInstanceOf(JWTClaimValidationFailed);
    const old = await signJWT({ sub: "a", exp: 4_000_000_000 }, hsKey, { alg: "HS256", iat: 1000 });
    await expect(verifyJWT(old, hsKey, { maxTokenAge: "1h" })).rejects.toThrow(/too old/);
    const fresh = await signJWT({ sub: "a" }, hsKey, { alg: "HS256", expiresIn: "1h" });
    const result = await verifyJWT(fresh, hsKey, { maxTokenAge: "2h", clockTolerance: "30s" });
    expect(result.payload.sub).toBe("a");
  });

  test("rejects mismatched audience, issuer and missing required claims", async () => {
    const token = await signJWT({ sub: "a" }, hsKey, { alg: "HS256", audience: "api", issuer: "iss-1" });
    await expect(verifyJWT(token, hsKey, { audience: "web" })).rejects.toThrow(/"aud"/);
    await expect(verifyJWT(token, hsKey, { issuer: "iss-2" })).rejects.toThrow(/"iss"/);
    await expect(verifyJWT(token, hsKey, { requiredClaims: ["exp"] })).rejects.toThrow(/missing required/);
    const good = await verifyJWT(token, hsKey, { issuer: ["iss-1", "iss-2"], audience: ["api"] });
    expect(good.payload.sub).toBe("a");
  });

  test("rejects unsigned tokens", async () => {
    const header = base64UrlEncode(JSON.stringify({ alg: "none", typ: "JWT" }));
    const payload = base64UrlEncode(JSON.stringify({ sub: "attacker" }));
    await expect(verifyJWT(`${header}.${payload}.`, hsKey)).rejects.toBeInstanceOf(JOSEAlgNotAllowed);
  });
});

describe("JWE", () => {
  test("dir + A256GCM round-trip and tamper detection", async () => {
    const cek = new Uint8Array(32).fill(3);
    const token = await compactEncrypt("secret message", cek, { alg: "dir", enc: "A256GCM", kid: "cek-1" });
    const { plaintext, protectedHeader } = await compactDecrypt(token, cek);
    expect(new TextDecoder().decode(plaintext)).toBe("secret message");
    expect(protectedHeader.kid).toBe("cek-1");
    const parts = token.split(".");
    parts[3] = base64UrlEncode("tampered");
    await expect(compactDecrypt(parts.join("."), cek)).rejects.toBeInstanceOf(JWEDecryptionFailed);
  });

  test("dir + A128CBC-HS256 round-trip", async () => {
    const cek = new Uint8Array(32).fill(9);
    const token = await compactEncrypt("cbc payload", cek, { alg: "dir", enc: "A128CBC-HS256" });
    const { plaintext } = await compactDecrypt(token, cek);
    expect(new TextDecoder().decode(plaintext)).toBe("cbc payload");
  });

  test("A256KW and RSA-OAEP-256 round-trip", async () => {
    const kek = new Uint8Array(32).fill(5);
    const kw = await compactEncrypt("key wrapped", kek, { alg: "A256KW", enc: "A256GCM" });
    expect((await compactDecrypt(kw, kek)).plaintext.length).toBe(11);
    const rsaJwe = await compactEncrypt("rsa payload", rsa.publicKey, { alg: "RSA-OAEP-256", enc: "A256GCM" });
    expect(new TextDecoder().decode((await compactDecrypt(rsaJwe, rsa.privateKey)).plaintext)).toBe("rsa payload");
    await expect(compactDecrypt(rsaJwe, (await generateKeyPair("RSA-OAEP-256")).privateKey)).rejects.toBeInstanceOf(
      JWEDecryptionFailed,
    );
  });

  test("ECDH-ES derives the CEK from the ephemeral key", async () => {
    const token = await compactEncrypt("ecdh payload", ec256.publicKey, {
      alg: "ECDH-ES",
      enc: "A256GCM",
      apu: new TextEncoder().encode("alice"),
      apv: new TextEncoder().encode("bob"),
    });
    const { plaintext, protectedHeader } = await compactDecrypt(token, ec256.privateKey);
    expect(new TextDecoder().decode(plaintext)).toBe("ecdh payload");
    expect(protectedHeader.epk?.kty).toBe("EC");
    expect(protectedHeader.epk?.d).toBeUndefined();
  });
});

describe("JWK and JWKS", () => {
  test("computes the RFC 7638 thumbprint", async () => {
    const jwk: JWK = {
      kty: "RSA",
      n: "0vx7agoebGcQSuuPiLJXZptN9nndrQmbXEps2aiAFbWhM78LhWx4cbbfAAtVT86zwu1RK7aPFFxuhDR1L6tSoc_BJECPebWKRXjBZCiFV4n3oknjhMstn64tZ_2W-5JsGY4Hc5n9yBXArwl93lqt7_RN5w6Cf0h4QyQ5v-65YGjQR0_FDW2QvzqY368QQMicAtaSqzs8KJZgnYb9c7d0zgdAZHzu6qMQvRL5hajrn1n91CbOpbISD08qNLyrdkt-bFTWhAI4vMQFh6WeZu0fM4lFd2NcRwr3XPksINHaQ-G_xBniIqbw0Ls1jF44-csFCur-kEgU8awapJzKnqDKgw",
      e: "AQAB",
      alg: "RS256",
      kid: "2011-04-29",
    };
    expect(await calculateJwkThumbprint(jwk)).toBe("NzbLsXh8uDCcd-6MNwXF4W_7noWXFZAfHkxZsRGC9Xs");
  });

  test("selects keys by kid from a local JWKS", async () => {
    const other = await generateKeyPair("RS256");
    const jwks = createLocalJWKSet({
      keys: [
        { ...publicJwk(rsa.publicJwk), kid: "a", alg: "RS256" },
        { ...publicJwk(other.publicJwk), kid: "b", alg: "RS256" },
      ],
    });
    const token = await signJWT({ sub: "x" }, rsa.privateKey, { alg: "RS256", kid: "a" });
    const result = await verifyJWT(token, jwks, { algorithms: ["RS256"] });
    expect(result.payload.sub).toBe("x");
    const otherToken = await signJWT({ sub: "y" }, other.privateKey, { alg: "RS256", kid: "b" });
    expect((await verifyJWT(otherToken, jwks, { algorithms: ["RS256"] })).payload.sub).toBe("y");
    const unknown = await signJWT({ sub: "z" }, rsa.privateKey, { alg: "RS256", kid: "missing" });
    await expect(verifyJWT(unknown, jwks, { algorithms: ["RS256"] })).rejects.toBeInstanceOf(JWKSNoMatchingKey);
  });

  test("fetches, caches and refreshes a remote JWKS", async () => {
    let keys: JWK[] = [{ ...publicJwk(rsa.publicJwk), kid: "r1", alg: "RS256" }];
    let requests = 0;
    let fail = false;
    const server = Bun.serve({
      port: 0,
      fetch() {
        requests += 1;
        if (fail) return new Response("boom", { status: 500 });
        return Response.json({ keys });
      },
    });
    servers.push(server);
    const jwks = createRemoteJWKSet(`http://localhost:${server.port}/jwks.json`, {
      cacheMaxAge: "10m",
      cooldownDuration: "50ms",
      timeoutDuration: "1s",
    });
    const token = await signJWT({ sub: "r" }, rsa.privateKey, { alg: "RS256", kid: "r1" });
    expect((await verifyJWT(token, jwks, { algorithms: ["RS256"] })).payload.sub).toBe("r");
    expect((await verifyJWT(token, jwks, { algorithms: ["RS256"] })).payload.sub).toBe("r");
    expect(requests).toBe(1);

    const rotated = await generateKeyPair("RS256");
    keys = [{ ...publicJwk(rotated.publicJwk), kid: "r2", alg: "RS256" }];
    const rotatedToken = await signJWT({ sub: "rotated" }, rotated.privateKey, { alg: "RS256", kid: "r2" });
    expect((await verifyJWT(rotatedToken, jwks, { algorithms: ["RS256"] })).payload.sub).toBe("rotated");
    expect(requests).toBe(2);

    fail = true;
    await expect(jwks.reload?.()).rejects.toThrow();
    await expect(jwks.reload?.()).rejects.toThrow(/cooldown/);
    fail = false;
    await Bun.sleep(60);
    await jwks.reload?.();
    expect(requests).toBe(4);
  });
});
