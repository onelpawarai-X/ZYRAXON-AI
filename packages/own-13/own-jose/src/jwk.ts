// Copyright (c) 2026 onelpawarai. All rights reserved.

import {
  createHash,
  createPrivateKey,
  createPublicKey,
  createSecretKey,
  generateKeyPairSync,
  type KeyObject,
  type JsonWebKey,
} from "node:crypto";
import { JOSEAlgNotAllowed, JOSEInvalidKey } from "./errors";
import { base64UrlEncode, encodeUtf8 } from "./util";

export type JWK = JsonWebKey & {
  kid?: string;
  use?: string;
  alg?: string;
  key_ops?: string[];
  x5c?: string[];
  x5t?: string;
  "x5t#S256"?: string;
};

export type KeyLike = KeyObject | Uint8Array | JWK;

const PRIVATE_MEMBERS = ["d", "p", "q", "dp", "dq", "qi", "oth", "k"] as const;

export function isJWK(value: unknown): value is JWK {
  return typeof value === "object" && value !== null && typeof (value as JWK).kty === "string";
}

export function isKeyObject(value: unknown): value is KeyObject {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as KeyObject).type === "string" &&
    typeof (value as KeyObject).export === "function"
  );
}

export function isCryptoKey(value: unknown): value is CryptoKey {
  return typeof CryptoKey !== "undefined" && value instanceof CryptoKey;
}

/** Imports a JWK (private, public or symmetric) into a `KeyObject`. */
export function importJWK(jwk: JWK, alg?: string): KeyObject {
  if (!isJWK(jwk)) throw new JOSEInvalidKey("invalid JWK");
  if (alg && jwk.alg && jwk.alg !== alg) {
    throw new JOSEInvalidKey(`JWK alg ${jwk.alg} does not match ${alg}`);
  }
  if (jwk.kty === "oct") {
    if (typeof jwk.k !== "string") throw new JOSEInvalidKey("oct JWK is missing k");
    return createSecretKey(Buffer.from(jwk.k, "base64url"));
  }
  const key = { ...jwk } as JsonWebKey;
  if (jwk.d) return createPrivateKey({ key, format: "jwk" });
  return createPublicKey({ key, format: "jwk" });
}

/** Exports any supported key material as a JWK (private members included when present). */
export function exportJWK(key: KeyLike): JWK {
  if (isJWK(key)) return { ...key };
  if (key instanceof Uint8Array) return { kty: "oct", k: base64UrlEncode(key) };
  if (isKeyObject(key)) {
    const exported = key.export({ format: "jwk" }) as JWK;
    return { ...exported };
  }
  throw new JOSEInvalidKey("unsupported key type");
}

export function publicJwk(jwk: JWK): JWK {
  const copy: JWK = { ...jwk };
  for (const member of PRIVATE_MEMBERS) delete (copy as Record<string, unknown>)[member];
  return copy;
}

export function isPrivateJwk(jwk: JWK): boolean {
  return PRIVATE_MEMBERS.some((member) => typeof (jwk as Record<string, unknown>)[member] === "string");
}

export function secretBytes(key: KeyLike): Uint8Array {
  if (key instanceof Uint8Array) return key;
  if (isJWK(key)) {
    if (key.kty !== "oct" || typeof key.k !== "string") throw new JOSEInvalidKey("expected an oct JWK");
    return new Uint8Array(Buffer.from(key.k, "base64url"));
  }
  if (isKeyObject(key) && key.type === "secret") {
    const raw = key.export();
    return new Uint8Array(raw);
  }
  throw new JOSEInvalidKey("expected symmetric key material");
}

/** Creates a symmetric key from raw bytes. */
export function createSecret(bytes: Uint8Array): KeyObject {
  return createSecretKey(Buffer.from(bytes));
}

const THUMBPRINT_MEMBERS: Record<string, string[]> = {
  oct: ["k", "kty"],
  RSA: ["e", "kty", "n"],
  EC: ["crv", "kty", "x", "y"],
  OKP: ["crv", "kty", "x"],
  AKP: ["alg", "kty", "pub"],
};

function canonicalThumbprintInput(jwk: JWK): string {
  const kty = jwk.kty;
  if (!kty) throw new JOSEInvalidKey("JWK is missing kty");
  const members = THUMBPRINT_MEMBERS[kty];
  if (!members) throw new JOSEInvalidKey(`unsupported JWK kty: ${kty}`);
  const ordered: Record<string, unknown> = {};
  for (const member of members) {
    const value = (jwk as Record<string, unknown>)[member];
    if (typeof value !== "string") throw new JOSEInvalidKey(`JWK is missing ${member}`);
    ordered[member] = value;
  }
  return JSON.stringify(ordered);
}

/** RFC 7638 JWK thumbprint (async variant for API parity). */
export async function calculateJwkThumbprint(jwk: JWK, digest: "sha256" | "sha384" | "sha512" = "sha256"): Promise<string> {
  return calculateJwkThumbprintSync(jwk, digest);
}

export function calculateJwkThumbprintSync(jwk: JWK, digest: "sha256" | "sha384" | "sha512" = "sha256"): string {
  return createHash(digest).update(canonicalThumbprintInput(jwk)).digest("base64url");
}

export type KeyPair = { publicKey: KeyObject; privateKey: KeyObject; publicJwk: JWK; privateJwk: JWK };

/** Generates a key pair for the JWS/JWE algorithm family. */
export async function generateKeyPair(alg: string, options: { crv?: string; modulusLength?: number } = {}): Promise<KeyPair> {
  let pair: { publicKey: KeyObject; privateKey: KeyObject };
  switch (alg) {
    case "RS256":
    case "RS384":
    case "RS512":
    case "PS256":
    case "PS384":
    case "PS512":
    case "RSA-OAEP":
    case "RSA-OAEP-256": {
      const { publicKey, privateKey } = generateKeyPairSync("rsa", {
        modulusLength: options.modulusLength ?? 2048,
        publicExponent: 0x10001,
      });
      pair = { publicKey, privateKey };
      break;
    }
    case "ES256":
    case "ES384":
    case "ES512":
    case "ECDH-ES": {
      const curve = options.crv ?? (alg === "ES384" ? "P-384" : alg === "ES512" ? "P-521" : "P-256");
      const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: curve });
      pair = { publicKey, privateKey };
      break;
    }
    case "EdDSA": {
      const { publicKey, privateKey } = generateKeyPairSync("ed25519");
      pair = { publicKey, privateKey };
      break;
    }
    default:
      throw new JOSEAlgNotAllowed(`unsupported key generation algorithm: ${alg}`);
  }
  const publicJwk = exportJWK(pair.publicKey);
  const privateJwk = exportJWK(pair.privateKey);
  publicJwk.alg = alg;
  privateJwk.alg = alg;
  return { ...pair, publicJwk, privateJwk };
}

export function generateSecret(size = 32): Uint8Array {
  return new Uint8Array(globalThis.crypto.getRandomValues(new Uint8Array(size)));
}

/** Serializes a JWK to a compact base64url-encoded JSON string (used in URLs). */
export function encodeJwk(jwk: JWK): string {
  return base64UrlEncode(encodeUtf8(JSON.stringify(jwk)));
}
