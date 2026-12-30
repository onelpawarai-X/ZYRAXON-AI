// Copyright (c) 2026 onelpawarai. All rights reserved.

import { constants, createHmac, sign as cryptoSign, verify as cryptoVerify, type KeyObject } from "node:crypto";
import { JOSEAlgNotAllowed, JOSEInvalidKey, JWSInvalid, JWSSignatureVerificationFailed } from "./errors";
import { importJWK, isJWK, isKeyObject, publicJwk, secretBytes, type JWK, type KeyLike } from "./jwk";
import { base64UrlDecode, base64UrlEncode, concatBytes, countSegments, decodeUtf8, encodeUtf8, timingSafeEqual } from "./util";

export type JWSAlgorithm =
  | "HS256"
  | "HS384"
  | "HS512"
  | "RS256"
  | "RS384"
  | "RS512"
  | "PS256"
  | "PS384"
  | "PS512"
  | "ES256"
  | "ES384"
  | "ES512"
  | "EdDSA";

export type JWSHeaderParameters = {
  alg: JWSAlgorithm;
  typ?: string;
  cty?: string;
  kid?: string;
  crit?: string[];
  b64?: boolean;
  jwk?: JWK;
  x5c?: string[];
  [key: string]: unknown;
};

const HASHES: Record<JWSAlgorithm, string> = {
  HS256: "sha256",
  HS384: "sha384",
  HS512: "sha512",
  RS256: "sha256",
  RS384: "sha384",
  RS512: "sha512",
  PS256: "sha256",
  PS384: "sha384",
  PS512: "sha512",
  ES256: "sha256",
  ES384: "sha384",
  ES512: "sha512",
  EdDSA: "sha512",
};

const ES_CURVES: Record<"ES256" | "ES384" | "ES512", string> = { ES256: "P-256", ES384: "P-384", ES512: "P-521" };

export const JWS_ALGORITHMS: JWSAlgorithm[] = Object.keys(HASHES) as JWSAlgorithm[];

function isSymmetric(alg: JWSAlgorithm): boolean {
  return alg.startsWith("HS");
}

function isPss(alg: JWSAlgorithm): boolean {
  return alg.startsWith("PS");
}

function isEc(alg: JWSAlgorithm): boolean {
  return alg.startsWith("ES");
}

export function assertJwsAlgorithm(alg: string): asserts alg is JWSAlgorithm {
  if (!(alg in HASHES)) throw new JOSEAlgNotAllowed(`unsupported JWS algorithm: ${alg}`);
}

/** Infers a sensible default algorithm for a key when `alg` is not given. */
export function inferAlgorithm(key: KeyLike): JWSAlgorithm {
  if (key instanceof Uint8Array) return "HS256";
  if (isJWK(key)) {
    if (key.alg) return key.alg as JWSAlgorithm;
    if (key.kty === "oct") return "HS256";
    if (key.kty === "RSA") return "RS256";
    if (key.kty === "EC") return key.crv === "P-384" ? "ES384" : key.crv === "P-521" ? "ES512" : "ES256";
    if (key.kty === "OKP") return "EdDSA";
  }
  if (isKeyObject(key)) {
    if (key.type === "secret") return "HS256";
    if (key.asymmetricKeyType === "rsa" || key.asymmetricKeyType === "rsa-pss") return "RS256";
    if (key.asymmetricKeyType === "ec") {
      const curve = key.asymmetricKeyDetails?.namedCurve;
      return curve === "secp384r1" ? "ES384" : curve === "secp521r1" ? "ES512" : "ES256";
    }
    if (key.asymmetricKeyType === "ed25519") return "EdDSA";
  }
  throw new JOSEInvalidKey("cannot infer an algorithm for the supplied key");
}

function toKeyObject(key: KeyLike, alg: JWSAlgorithm): KeyObject {
  if (isKeyObject(key)) return key;
  if (isJWK(key)) return importJWK(key, alg);
  if (key instanceof Uint8Array) return importJWK({ kty: "oct", k: base64UrlEncode(key) }, alg);
  throw new JOSEInvalidKey("unsupported key type");
}

function validateKeyForAlgorithm(key: KeyObject, alg: JWSAlgorithm): void {
  if (isSymmetric(alg)) {
    if (key.type !== "secret") throw new JOSEInvalidKey(`${alg} requires a symmetric key`);
    const size = secretBytes(key).length * 8;
    const minimum = Number(alg.slice(2));
    if (size < minimum) throw new JOSEInvalidKey(`${alg} requires at least ${minimum} bits of key material`);
    return;
  }
  if (key.type !== "private" && key.type !== "public") throw new JOSEInvalidKey(`${alg} requires an asymmetric key`);
  if (isEc(alg)) {
    if (key.asymmetricKeyType !== "ec") throw new JOSEInvalidKey(`${alg} requires an EC key`);
    const curve = key.asymmetricKeyDetails?.namedCurve;
    const expected = ES_CURVES[alg as "ES256" | "ES384" | "ES512"];
    const names: Record<string, string> = { "P-256": "prime256v1", "P-384": "secp384r1", "P-521": "secp521r1" };
    if (curve && curve !== names[expected]) throw new JOSEInvalidKey(`${alg} requires the ${expected} curve`);
    return;
  }
  if (alg === "EdDSA") {
    if (key.asymmetricKeyType !== "ed25519" && key.asymmetricKeyType !== "ed448") {
      throw new JOSEInvalidKey("EdDSA requires an Ed25519 or Ed448 key");
    }
    return;
  }
  if (key.asymmetricKeyType !== "rsa" && key.asymmetricKeyType !== "rsa-pss") {
    throw new JOSEInvalidKey(`${alg} requires an RSA key`);
  }
}

function signatureFor(alg: JWSAlgorithm, key: KeyObject, data: Uint8Array): Uint8Array {
  if (isSymmetric(alg)) {
    return new Uint8Array(createHmac(HASHES[alg], key).update(data).digest());
  }
  if (alg === "EdDSA") {
    return new Uint8Array(cryptoSign(null, data, key));
  }
  const options: Record<string, unknown> = { key };
  if (isPss(alg)) {
    options.padding = constants.RSA_PKCS1_PSS_PADDING;
    options.saltLength = constants.RSA_PSS_SALTLEN_DIGEST;
  }
  if (isEc(alg)) options.dsaEncoding = "ieee-p1363";
  return new Uint8Array(cryptoSign(HASHES[alg], data, options as never));
}

function verifySignatureFor(alg: JWSAlgorithm, key: KeyObject, data: Uint8Array, signature: Uint8Array): boolean {
  try {
    if (isSymmetric(alg)) {
      const expected = new Uint8Array(createHmac(HASHES[alg], key).update(data).digest());
      return timingSafeEqual(expected, signature);
    }
    if (alg === "EdDSA") return cryptoVerify(null, data, key, signature);
    const options: Record<string, unknown> = { key };
    if (isPss(alg)) {
      options.padding = constants.RSA_PKCS1_PSS_PADDING;
      options.saltLength = constants.RSA_PSS_SALTLEN_DIGEST;
    }
    if (isEc(alg)) options.dsaEncoding = "ieee-p1363";
    return cryptoVerify(HASHES[alg], data, options as never, signature);
  } catch {
    return false;
  }
}

export type JWSSignOptions = {
  alg?: JWSAlgorithm;
  kid?: string;
  typ?: string;
  cty?: string;
  crit?: string[];
  b64?: boolean;
  headers?: Record<string, unknown>;
};

function buildHeader(options: JWSSignOptions, alg: JWSAlgorithm, key: KeyLike): JWSHeaderParameters {
  const header: JWSHeaderParameters = { alg, ...options.headers };
  if (options.typ) header.typ = options.typ;
  if (options.cty) header.cty = options.cty;
  if (options.crit) header.crit = options.crit;
  if (options.b64 === false) {
    header.b64 = false;
    header.crit = Array.from(new Set([...(header.crit ?? []), "b64"]));
  }
  const kid = options.kid ?? (isJWK(key) ? key.kid : undefined);
  if (kid) header.kid = kid;
  return header;
}

/** Signs a payload into a JWS compact serialization. */
export async function compactSign(
  payload: Uint8Array | string,
  key: KeyLike,
  options: JWSSignOptions = {},
): Promise<string> {
  const alg = options.alg ?? inferAlgorithm(key);
  assertJwsAlgorithm(alg);
  if (options.b64 === false) throw new JWSInvalid("b64=false is only supported by the flattened JSON serialization");
  const bytes = typeof payload === "string" ? encodeUtf8(payload) : payload;
  const header = buildHeader(options, alg, key);
  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(bytes);
  const signingInput = encodeUtf8(`${encodedHeader}.${encodedPayload}`);
  const keyObject = toKeyObject(key, alg);
  validateKeyForAlgorithm(keyObject, alg);
  const signature = signatureFor(alg, keyObject, signingInput);
  return `${encodedHeader}.${encodedPayload}.${base64UrlEncode(signature)}`;
}

export type FlattenedJWS = {
  payload: string;
  protected?: string;
  header?: Record<string, unknown>;
  signature: string;
};

/** Signs a payload using the flattened JWS JSON serialization (supports b64=false). */
export async function flattenedSign(
  payload: Uint8Array | string,
  key: KeyLike,
  options: JWSSignOptions = {},
): Promise<FlattenedJWS> {
  const alg = options.alg ?? inferAlgorithm(key);
  assertJwsAlgorithm(alg);
  const bytes = typeof payload === "string" ? encodeUtf8(payload) : payload;
  const header = buildHeader(options, alg, key);
  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = header.b64 === false ? decodeUtf8(bytes) : base64UrlEncode(bytes);
  const signingInput = concatBytes(encodeUtf8(encodedHeader), encodeUtf8("."), encodeUtf8(encodedPayload));
  const keyObject = toKeyObject(key, alg);
  validateKeyForAlgorithm(keyObject, alg);
  const signature = signatureFor(alg, keyObject, signingInput);
  return { payload: encodedPayload, protected: encodedHeader, signature: base64UrlEncode(signature) };
}

export function decodeProtectedHeader(token: string): JWSHeaderParameters {
  if (typeof token !== "string") throw new JWSInvalid("token must be a string");
  const [encoded] = token.split(".");
  if (!encoded) throw new JWSInvalid("JWS is missing a protected header");
  try {
    const header = JSON.parse(decodeUtf8(base64UrlDecode(encoded))) as JWSHeaderParameters;
    if (typeof header !== "object" || header === null) throw new Error("not an object");
    return header;
  } catch (cause) {
    throw new JWSInvalid("invalid JWS protected header", { cause });
  }
}

export type JWSVerifyOptions = {
  algorithms?: JWSAlgorithm[];
  typ?: string;
  crit?: string[];
  key?: KeyLike;
  clockTolerance?: number;
};

export type JWSVerifyResult = {
  payload: Uint8Array;
  protectedHeader: JWSHeaderParameters;
  signature: Uint8Array;
};

function checkHeaderExpectations(header: JWSHeaderParameters, options: JWSVerifyOptions): void {
  if (options.algorithms && !options.algorithms.includes(header.alg)) {
    throw new JOSEAlgNotAllowed(`alg ${header.alg} is not allowed`);
  }
  if (options.typ && header.typ !== options.typ) throw new JWSInvalid(`unexpected typ: ${header.typ}`);
  if (options.crit) {
    for (const critical of options.crit) {
      if (!header.crit?.includes(critical)) throw new JWSInvalid(`missing critical header ${critical}`);
    }
  }
  for (const critical of header.crit ?? []) {
    if (!(critical in header)) throw new JWSInvalid(`critical header parameter ${critical} is absent`);
  }
}

/** Verifies a JWS compact serialization and returns the raw payload. */
export async function compactVerify(
  token: string,
  key: KeyLike,
  options: JWSVerifyOptions = {},
): Promise<JWSVerifyResult> {
  if (typeof token !== "string" || countSegments(token) !== 3) throw new JWSInvalid("invalid compact JWS");
  const [encodedHeader, encodedPayload, encodedSignature] = token.split(".") as [string, string, string];
  const header = decodeProtectedHeader(token);
  assertJwsAlgorithm(header.alg);
  checkHeaderExpectations(header, options);
  if (header.b64 === false) throw new JWSInvalid("b64=false is not valid in compact serialization");
  const keyObject = toKeyObject(key, header.alg);
  validateKeyForAlgorithm(keyObject, header.alg);
  const signingInput = encodeUtf8(`${encodedHeader}.${encodedPayload}`);
  const signature = base64UrlDecode(encodedSignature);
  if (!verifySignatureFor(header.alg, keyObject, signingInput, signature)) {
    throw new JWSSignatureVerificationFailed();
  }
  return { payload: base64UrlDecode(encodedPayload), protectedHeader: header, signature };
}

/** Verifies a flattened JWS JSON serialization. */
export async function flattenedVerify(
  jws: FlattenedJWS,
  key: KeyLike,
  options: JWSVerifyOptions = {},
): Promise<JWSVerifyResult> {
  if (!jws || typeof jws !== "object" || typeof jws.signature !== "string" || typeof jws.payload !== "string") {
    throw new JWSInvalid("invalid flattened JWS");
  }
  if (!jws.protected) throw new JWSInvalid("flattened JWS is missing a protected header");
  let header: JWSHeaderParameters;
  try {
    header = JSON.parse(decodeUtf8(base64UrlDecode(jws.protected))) as JWSHeaderParameters;
  } catch (cause) {
    throw new JWSInvalid("invalid protected header", { cause });
  }
  assertJwsAlgorithm(header.alg);
  checkHeaderExpectations(header, options);
  if (jws.header && "alg" in jws.header) throw new JWSInvalid("unprotected header must not contain alg");
  const signingInput = concatBytes(encodeUtf8(jws.protected), encodeUtf8("."), encodeUtf8(jws.payload));
  const keyObject = toKeyObject(key, header.alg);
  validateKeyForAlgorithm(keyObject, header.alg);
  const signature = base64UrlDecode(jws.signature);
  if (!verifySignatureFor(header.alg, keyObject, signingInput, signature)) {
    throw new JWSSignatureVerificationFailed();
  }
  const payload = header.b64 === false ? encodeUtf8(jws.payload) : base64UrlDecode(jws.payload);
  return { payload, protectedHeader: header, signature };
}

/** Returns the public JWK embedded in a header, when present. */
export function embeddedJwk(header: JWSHeaderParameters): JWK | undefined {
  return header.jwk ? publicJwk(header.jwk) : undefined;
}
