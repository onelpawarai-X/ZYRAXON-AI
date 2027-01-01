// Copyright (c) 2027 onelpawarai. All rights reserved.

import { JOSEInvalidKey } from "./errors";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function encodeUtf8(input: string): Uint8Array {
  return encoder.encode(input);
}

export function decodeUtf8(input: Uint8Array): string {
  return decoder.decode(input);
}

export function base64UrlEncode(input: Uint8Array | string): string {
  const bytes = typeof input === "string" ? encodeUtf8(input) : input;
  return Buffer.from(bytes).toString("base64url");
}

export function base64UrlDecode(input: string): Uint8Array {
  return new Uint8Array(Buffer.from(input, "base64url"));
}

export function base64Encode(input: Uint8Array | string): string {
  const bytes = typeof input === "string" ? encodeUtf8(input) : input;
  return Buffer.from(bytes).toString("base64");
}

export function base64Decode(input: string): Uint8Array {
  return new Uint8Array(Buffer.from(input, "base64"));
}

export function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  let length = 0;
  for (const chunk of chunks) length += chunk.length;
  const out = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

export function assertUint8Array(value: unknown, name: string): Uint8Array {
  if (!(value instanceof Uint8Array)) throw new JOSEInvalidKey(`expected ${name} to be a Uint8Array`);
  return value;
}

/** Parses a compact serialization segment count without allocating. */
export function countSegments(token: string): number {
  let count = 1;
  for (let i = 0; i < token.length; i++) if (token.charCodeAt(i) === 46) count += 1;
  return count;
}

const DURATION = /^(\d+(?:\.\d+)?)\s*(ms|s|m|h|d|w|y)?$/;
const UNIT_SECONDS: Record<string, number> = { ms: 0.001, s: 1, m: 60, h: 3600, d: 86_400, w: 604_800, y: 31_557_600 };

export function parseDuration(input: string | number): number {
  if (typeof input === "number") {
    if (!Number.isFinite(input)) throw new TypeError("duration must be finite");
    return input;
  }
  const match = DURATION.exec(input.trim());
  if (!match) throw new TypeError(`invalid duration: ${input}`);
  const value = Number(match[1]);
  return value * (UNIT_SECONDS[match[2] ?? "s"] ?? 1);
}

export function generateSecretBytes(size: number): Uint8Array {
  return new Uint8Array(globalThis.crypto.getRandomValues(new Uint8Array(size)));
}

export function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}
