// Copyright (c) 2027 onelpawarai. All rights reserved.

import {
  constants,
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  publicEncrypt,
  privateDecrypt,
  type KeyObject,
} from "node:crypto";
import { JOSEAlgNotAllowed, JWEDecryptionFailed, JWEInvalid, JOSEInvalidKey } from "./errors";
import { exportJWK, importJWK, isJWK, isKeyObject, publicJwk, secretBytes, type JWK, type KeyLike } from "./jwk";
import {
  base64UrlDecode,
  base64UrlEncode,
  concatBytes,
  countSegments,
  decodeUtf8,
  encodeUtf8,
  generateSecretBytes,
  timingSafeEqual,
} from "./util";

export type JWEKeyManagementAlgorithm = "dir" | "RSA-OAEP" | "RSA-OAEP-256" | "A256KW" | "ECDH-ES";
export type JWEEncryptionAlgorithm = "A256GCM" | "A128CBC-HS256";

export type JWEHeaderParameters = {
  alg: JWEKeyManagementAlgorithm;
  enc: JWEEncryptionAlgorithm;
  kid?: string;
  typ?: string;
  cty?: string;
  epk?: JWK;
  apu?: string;
  apv?: string;
  p2s?: string;
  p2c?: number;
  [key: string]: unknown;
};

const CEK_BYTES: Record<JWEEncryptionAlgorithm, number> = { A256GCM: 32, "A128CBC-HS256": 32 };

export function assertJweAlgorithm(alg: string): asserts alg is JWEKeyManagementAlgorithm {
  if (!["dir", "RSA-OAEP", "RSA-OAEP-256", "A256KW", "ECDH-ES"].includes(alg)) {
    throw new JOSEAlgNotAllowed(`unsupported JWE key management algorithm: ${alg}`);
  }
}

export function assertJweEncryption(enc: string): asserts enc is JWEEncryptionAlgorithm {
  if (!(enc in CEK_BYTES)) throw new JOSEAlgNotAllowed(`unsupported JWE encryption algorithm: ${enc}`);
}

/* -------------------------------------------------------------------------- */
/* AES Key Wrap (RFC 3394)                                                    */
/* -------------------------------------------------------------------------- */

const KW_IV = 0xa6a6a6a6a6a6a6a6n;

function aesEcb(kek: Uint8Array, block: Uint8Array, decrypt = false): Uint8Array {
  if (kek.length !== 16 && kek.length !== 24 && kek.length !== 32) throw new JOSEInvalidKey("invalid AES key length");
  const algorithm = `aes-${kek.length * 8}-ecb`;
  const cipher = decrypt ? createDecipheriv(algorithm, kek, null) : createCipheriv(algorithm, kek, null);
  cipher.setAutoPadding(false);
  return concatBytes(new Uint8Array(cipher.update(block)), new Uint8Array(cipher.final()));
}

export function aesKeyWrap(kek: Uint8Array, cek: Uint8Array): Uint8Array {
  if (cek.length < 16 || cek.length % 8 !== 0) throw new JWEInvalid("key wrap input must be a multiple of 8 bytes");
  const n = cek.length / 8;
  const blocks = Array.from({ length: n }, (_, i) => cek.slice(i * 8, i * 8 + 8));
  let a = KW_IV;
  for (let j = 0; j < 6; j++) {
    for (let i = 0; i < n; i++) {
      const encrypted = aesEcb(kek, concatBytes(u64(a), blocks[i]!));
      a = u64ToBigInt(encrypted.slice(0, 8)) ^ BigInt(n * j + i + 1);
      blocks[i] = encrypted.slice(8);
    }
  }
  return concatBytes(u64(a), ...blocks);
}

export function aesKeyUnwrap(kek: Uint8Array, wrapped: Uint8Array): Uint8Array {
  if (wrapped.length < 24 || wrapped.length % 8 !== 0) throw new JWEDecryptionFailed("invalid wrapped key length");
  const n = wrapped.length / 8 - 1;
  let a = u64ToBigInt(wrapped.slice(0, 8));
  const blocks = Array.from({ length: n }, (_, i) => wrapped.slice((i + 1) * 8, (i + 2) * 8));
  for (let j = 5; j >= 0; j--) {
    for (let i = n - 1; i >= 0; i--) {
      const encrypted = concatBytes(u64(a ^ BigInt(n * j + i + 1)), blocks[i]!);
      const decrypted = aesEcb(kek, encrypted, true);
      a = u64ToBigInt(decrypted.slice(0, 8));
      blocks[i] = decrypted.slice(8);
    }
  }
  if (a !== KW_IV) throw new JWEDecryptionFailed("key unwrap integrity check failed");
  return concatBytes(...blocks);
}

function u64(value: bigint): Uint8Array {
  const out = new Uint8Array(8);
  new DataView(out.buffer).setBigUint64(0, value);
  return out;
}

function u64ToBigInt(bytes: Uint8Array): bigint {
  return new DataView(bytes.buffer, bytes.byteOffset, 8).getBigUint64(0);
}

function u32(value: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value);
  return out;
}

/* -------------------------------------------------------------------------- */
/* Concat KDF (RFC 7518 §4.6)                                                 */
/* -------------------------------------------------------------------------- */

function lengthPrefixed(data: Uint8Array): Uint8Array {
  return concatBytes(u32(data.length), data);
}

export function concatKdf(
  sharedSecret: Uint8Array,
  keyLengthBits: number,
  algorithmId: string,
  partyUInfo: Uint8Array = new Uint8Array(),
  partyVInfo: Uint8Array = new Uint8Array(),
): Uint8Array {
  const reps = Math.ceil(keyLengthBits / 256);
  const chunks: Uint8Array[] = [];
  for (let counter = 1; counter <= reps; counter++) {
    chunks.push(
      createHash("sha256")
        .update(
          concatBytes(
            u32(counter),
            sharedSecret,
            lengthPrefixed(encodeUtf8(algorithmId)),
            lengthPrefixed(partyUInfo),
            lengthPrefixed(partyVInfo),
            u32(keyLengthBits),
          ),
        )
        .digest(),
    );
  }
  return concatBytes(...chunks).slice(0, keyLengthBits / 8);
}

/* -------------------------------------------------------------------------- */
/* Content encryption                                                         */
/* -------------------------------------------------------------------------- */

type ContentEncryption = { iv: Uint8Array; ciphertext: Uint8Array; tag: Uint8Array };

function encryptContent(enc: JWEEncryptionAlgorithm, cek: Uint8Array, plaintext: Uint8Array, aad: Uint8Array): ContentEncryption {
  if (enc === "A256GCM") {
    const iv = generateSecretBytes(12);
    const cipher = createCipheriv("aes-256-gcm", cek, iv);
    cipher.setAAD(aad);
    const ciphertext = concatBytes(new Uint8Array(cipher.update(plaintext)), new Uint8Array(cipher.final()));
    return { iv, ciphertext, tag: new Uint8Array(cipher.getAuthTag()) };
  }
  const iv = generateSecretBytes(16);
  const macKey = cek.slice(0, 16);
  const encKey = cek.slice(16);
  const cipher = createCipheriv("aes-128-cbc", encKey, iv);
  const ciphertext = concatBytes(new Uint8Array(cipher.update(plaintext)), new Uint8Array(cipher.final()));
  const al = u64(BigInt(aad.length * 8));
  const tag = new Uint8Array(createHmac("sha256", macKey).update(concatBytes(aad, iv, ciphertext, al)).digest()).slice(0, 16);
  return { iv, ciphertext, tag };
}

function decryptContent(
  enc: JWEEncryptionAlgorithm,
  cek: Uint8Array,
  iv: Uint8Array,
  ciphertext: Uint8Array,
  tag: Uint8Array,
  aad: Uint8Array,
): Uint8Array {
  try {
    if (enc === "A256GCM") {
      if (iv.length !== 12 || tag.length !== 16) throw new Error("invalid GCM parameters");
      const decipher = createDecipheriv("aes-256-gcm", cek, iv);
      decipher.setAAD(aad);
      decipher.setAuthTag(tag);
      return concatBytes(new Uint8Array(decipher.update(ciphertext)), new Uint8Array(decipher.final()));
    }
    if (iv.length !== 16 || tag.length !== 16) throw new Error("invalid CBC parameters");
    const macKey = cek.slice(0, 16);
    const encKey = cek.slice(16);
    const al = u64(BigInt(aad.length * 8));
    const expected = new Uint8Array(createHmac("sha256", macKey).update(concatBytes(aad, iv, ciphertext, al)).digest()).slice(0, 16);
    if (!timingSafeEqual(expected, tag)) throw new Error("authentication tag mismatch");
    const decipher = createDecipheriv("aes-128-cbc", encKey, iv);
    return concatBytes(new Uint8Array(decipher.update(ciphertext)), new Uint8Array(decipher.final()));
  } catch (cause) {
    throw new JWEDecryptionFailed("decryption operation failed", { cause });
  }
}

/* -------------------------------------------------------------------------- */
/* Key management                                                             */
/* -------------------------------------------------------------------------- */

function toPublicKey(key: KeyLike): KeyObject {
  if (isKeyObject(key)) return key.type === "private" ? createPublicKey(key) : key;
  if (isJWK(key)) return importJWK(publicJwk(key));
  throw new JOSEInvalidKey("expected an asymmetric key");
}

function toPrivateKey(key: KeyLike): KeyObject {
  if (isKeyObject(key)) return key;
  if (isJWK(key)) return importJWK(key);
  throw new JOSEInvalidKey("expected a private key");
}

export type JWEEncryptOptions = {
  alg: JWEKeyManagementAlgorithm;
  enc: JWEEncryptionAlgorithm;
  kid?: string;
  typ?: string;
  cty?: string;
  apu?: Uint8Array;
  apv?: Uint8Array;
  headers?: Record<string, unknown>;
};

export type JWEEncryptResult = {
  compact: string;
  cek: Uint8Array;
  protectedHeader: JWEHeaderParameters;
};

/** Encrypts plaintext into a JWE compact serialization. */
export async function compactEncrypt(
  plaintext: Uint8Array | string,
  key: KeyLike,
  options: JWEEncryptOptions,
): Promise<string> {
  const result = await encryptToCompact(plaintext, key, options);
  return result.compact;
}

export async function encryptToCompact(
  plaintext: Uint8Array | string,
  key: KeyLike,
  options: JWEEncryptOptions,
): Promise<JWEEncryptResult> {
  const { alg, enc } = options;
  assertJweAlgorithm(alg);
  assertJweEncryption(enc);
  const bytes = typeof plaintext === "string" ? encodeUtf8(plaintext) : plaintext;
  const header: JWEHeaderParameters = { alg, enc, ...options.headers };
  if (options.kid) header.kid = options.kid;
  if (options.typ) header.typ = options.typ;
  if (options.cty) header.cty = options.cty;
  if (options.apu) header.apu = base64UrlEncode(options.apu);
  if (options.apv) header.apv = base64UrlEncode(options.apv);

  let cek: Uint8Array;
  let encryptedKey: Uint8Array;

  switch (alg) {
    case "dir": {
      cek = secretBytes(key);
      if (cek.length !== CEK_BYTES[enc]) {
        throw new JOSEInvalidKey(`dir requires a ${CEK_BYTES[enc]}-byte key for ${enc}`);
      }
      encryptedKey = new Uint8Array();
      break;
    }
    case "A256KW": {
      const kek = secretBytes(key);
      if (kek.length !== 32) throw new JOSEInvalidKey("A256KW requires a 256-bit key");
      cek = generateSecretBytes(CEK_BYTES[enc]);
      encryptedKey = aesKeyWrap(kek, cek);
      break;
    }
    case "RSA-OAEP":
    case "RSA-OAEP-256": {
      const publicKey = toPublicKey(key);
      if (publicKey.asymmetricKeyType !== "rsa") throw new JOSEInvalidKey(`${alg} requires an RSA key`);
      cek = generateSecretBytes(CEK_BYTES[enc]);
      encryptedKey = new Uint8Array(
        publicEncrypt(
          {
            key: publicKey,
            padding: constants.RSA_PKCS1_OAEP_PADDING,
            oaepHash: alg === "RSA-OAEP" ? "sha1" : "sha256",
          },
          cek,
        ),
      );
      break;
    }
    case "ECDH-ES": {
      const recipient = toPublicKey(key);
      if (recipient.asymmetricKeyType !== "ec") throw new JOSEInvalidKey("ECDH-ES requires an EC key");
      const curve = recipient.asymmetricKeyDetails?.namedCurve ?? "prime256v1";
      const ephemeral = generateKeyPairSync("ec", { namedCurve: curve });
      const shared = new Uint8Array(diffieHellman({ privateKey: ephemeral.privateKey, publicKey: recipient }));
      const apu = options.apu ?? new Uint8Array();
      const apv = options.apv ?? new Uint8Array();
      cek = concatKdf(shared, CEK_BYTES[enc] * 8, enc, apu, apv);
      header.epk = publicJwk(exportJWK(ephemeral.publicKey));
      if (options.apu) header.apu = base64UrlEncode(apu);
      if (options.apv) header.apv = base64UrlEncode(apv);
      encryptedKey = new Uint8Array();
      break;
    }
    default:
      throw new JOSEAlgNotAllowed(`unsupported algorithm: ${alg}`);
  }

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const aad = encodeUtf8(encodedHeader);
  const content = encryptContent(enc, cek, bytes, aad);
  const compact = [
    encodedHeader,
    base64UrlEncode(encryptedKey),
    base64UrlEncode(content.iv),
    base64UrlEncode(content.ciphertext),
    base64UrlEncode(content.tag),
  ].join(".");
  return { compact, cek, protectedHeader: header };
}

export type JWEDecryptResult = {
  plaintext: Uint8Array;
  protectedHeader: JWEHeaderParameters;
  cek: Uint8Array;
};

/** Decrypts a JWE compact serialization. */
export async function compactDecrypt(token: string, key: KeyLike): Promise<JWEDecryptResult> {
  if (typeof token !== "string" || countSegments(token) !== 5) throw new JWEInvalid("invalid compact JWE");
  const [encodedHeader, encodedKey, encodedIv, encodedCiphertext, encodedTag] = token.split(".") as [string, string, string, string, string];
  let header: JWEHeaderParameters;
  try {
    header = JSON.parse(decodeUtf8(base64UrlDecode(encodedHeader))) as JWEHeaderParameters;
  } catch (cause) {
    throw new JWEInvalid("invalid JWE protected header", { cause });
  }
  assertJweAlgorithm(header.alg);
  assertJweEncryption(header.enc);
  const encryptedKey = base64UrlDecode(encodedKey);
  const iv = base64UrlDecode(encodedIv);
  const ciphertext = base64UrlDecode(encodedCiphertext);
  const tag = base64UrlDecode(encodedTag);
  const aad = encodeUtf8(encodedHeader);

  let cek: Uint8Array;
  switch (header.alg) {
    case "dir":
      cek = secretBytes(key);
      break;
    case "A256KW": {
      const kek = secretBytes(key);
      if (kek.length !== 32) throw new JOSEInvalidKey("A256KW requires a 256-bit key");
      cek = aesKeyUnwrap(kek, encryptedKey);
      break;
    }
    case "RSA-OAEP":
    case "RSA-OAEP-256": {
      const privateKey = toPrivateKey(key);
      try {
        cek = new Uint8Array(
          privateDecrypt(
            {
              key: privateKey,
              padding: constants.RSA_PKCS1_OAEP_PADDING,
              oaepHash: header.alg === "RSA-OAEP" ? "sha1" : "sha256",
            },
            encryptedKey,
          ),
        );
      } catch (cause) {
        throw new JWEDecryptionFailed("failed to unwrap the content encryption key", { cause });
      }
      break;
    }
    case "ECDH-ES": {
      const privateKey = toPrivateKey(key);
      if (!header.epk) throw new JWEInvalid("ECDH-ES requires an epk header");
      const ephemeral = importJWK(header.epk);
      const shared = new Uint8Array(diffieHellman({ privateKey, publicKey: ephemeral }));
      const apu = header.apu ? base64UrlDecode(header.apu) : new Uint8Array();
      const apv = header.apv ? base64UrlDecode(header.apv) : new Uint8Array();
      cek = concatKdf(shared, CEK_BYTES[header.enc] * 8, header.enc, apu, apv);
      break;
    }
    default:
      throw new JOSEAlgNotAllowed(`unsupported algorithm: ${header.alg}`);
  }

  if (cek.length !== CEK_BYTES[header.enc]) throw new JOSEInvalidKey(`invalid CEK length for ${header.enc}`);
  const plaintext = decryptContent(header.enc, cek, iv, ciphertext, tag, aad);
  return { plaintext, protectedHeader: header, cek };
}
