// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * `@zyraxon-ai/own-js-base64` — dependency-free Base64 codec.
 *
 * Supports UTF-8 text, binary strings, byte arrays, URL-safe alphabets,
 * optional padding, strict validation and incremental streaming.
 */

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const ALPHABET_URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

const DECODE = new Int16Array(256).fill(-1);
for (let i = 0; i < ALPHABET.length; i++) DECODE[ALPHABET.charCodeAt(i)] = i;
for (let i = 0; i < ALPHABET_URL.length; i++) DECODE[ALPHABET_URL.charCodeAt(i)] = i;

export const enum Base64Error {
  None = 0,
  InvalidCharacter = 1,
  InvalidLength = 2,
  InvalidPadding = 3,
  InvalidUtf8 = 4,
}

export class Base64DecodeError extends Error {
  readonly code: Base64Error;
  constructor(message: string, code: Base64Error) {
    super(message);
    this.name = "Base64DecodeError";
    this.code = code;
  }
}

const textEncoder = new TextEncoder();

function utf8Encode(text: string): Uint8Array {
  return textEncoder.encode(text);
}

function utf8Decode(bytes: Uint8Array, fatal = false): string {
  try {
    return new TextDecoder("utf-8", { fatal }).decode(bytes);
  } catch (error) {
    throw new Base64DecodeError(`Invalid UTF-8: ${(error as Error).message}`, Base64Error.InvalidUtf8);
  }
}

/** Encode bytes into a Base64 string. */
export function fromUint8Array(bytes: Uint8Array, urlSafe = false, pad = true): string {
  const alphabet = urlSafe ? ALPHABET_URL : ALPHABET;
  let out = "";
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8) | bytes[i + 2]!;
    out += alphabet[(n >>> 18) & 63]! + alphabet[(n >>> 12) & 63]! + alphabet[(n >>> 6) & 63]! + alphabet[n & 63]!;
  }
  const remaining = bytes.length - i;
  if (remaining === 1) {
    const n = bytes[i]! << 16;
    out += alphabet[(n >>> 18) & 63]! + alphabet[(n >>> 12) & 63]!;
    if (pad) out += "==";
  } else if (remaining === 2) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8);
    out += alphabet[(n >>> 18) & 63]! + alphabet[(n >>> 12) & 63]! + alphabet[(n >>> 6) & 63]!;
    if (pad) out += "=";
  }
  return out;
}

function decodeChar(code: number): number {
  if (code > 255) return -1;
  return DECODE[code]!;
}

/** Decode a Base64 string into bytes. Throws on malformed input. */
export function toUint8Array(input: string, urlSafe?: boolean): Uint8Array {
  let text = input;
  // Whitespace is ignored by common Base64 decoders.
  if (/[\s]/.test(text)) text = text.replace(/\s+/g, "");
  let padding = 0;
  while (text.endsWith("=")) {
    padding++;
    text = text.slice(0, -1);
  }
  if (padding > 2) throw new Base64DecodeError("Invalid padding", Base64Error.InvalidPadding);
  if (text.length % 4 === 1) throw new Base64DecodeError("Invalid Base64 length", Base64Error.InvalidLength);
  if (urlSafe === false && /[-_]/.test(text)) {
    throw new Base64DecodeError("URL-safe characters in standard Base64", Base64Error.InvalidCharacter);
  }
  const expectedPadding = (4 - (text.length % 4)) % 4;
  if (padding !== 0 && padding !== expectedPadding) {
    throw new Base64DecodeError("Invalid padding", Base64Error.InvalidPadding);
  }

  const outLength = Math.floor((text.length * 3) / 4);
  const out = new Uint8Array(outLength);
  let o = 0;
  for (let i = 0; i < text.length; i += 4) {
    const c0 = decodeChar(text.charCodeAt(i));
    const c1 = decodeChar(text.charCodeAt(i + 1));
    const c2 = i + 2 < text.length ? decodeChar(text.charCodeAt(i + 2)) : 0;
    const c3 = i + 3 < text.length ? decodeChar(text.charCodeAt(i + 3)) : 0;
    if (c0 < 0 || c1 < 0 || (i + 2 < text.length && c2 < 0) || (i + 3 < text.length && c3 < 0)) {
      throw new Base64DecodeError("Invalid Base64 character", Base64Error.InvalidCharacter);
    }
    const n = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    if (o < outLength) out[o++] = (n >>> 16) & 255;
    if (o < outLength) out[o++] = (n >>> 8) & 255;
    if (o < outLength) out[o++] = n & 255;
  }
  return out;
}

/** Encode a UTF-8 string. */
export function encode(input: string, urlSafe = false, pad = true): string {
  return fromUint8Array(utf8Encode(input), urlSafe, pad);
}

/** Decode a Base64 string as UTF-8. */
export function decode(input: string, urlSafe?: boolean): string {
  return utf8Decode(toUint8Array(input, urlSafe));
}

/** Encode a binary string where every code unit is a byte (0..255). */
export function btoa(input: string): string {
  const bytes = new Uint8Array(input.length);
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code > 255) throw new RangeError("btoa() only accepts binary strings");
    bytes[i] = code;
  }
  return fromUint8Array(bytes);
}

/** Decode to a binary string where every byte is one code unit. */
export function atob(input: string): string {
  const bytes = toUint8Array(input);
  let out = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    out += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return out;
}

/** Encode a URI component (UTF-8, unpadded, URL-safe). */
export function encodeURI(input: string): string {
  return encode(input, true, false);
}

/** Decode a URI component. */
export function decodeURI(input: string): string {
  return decode(input, true);
}

export const fromBase64 = decode;
export const toBase64 = encode;

/** Validate Base64 input. Returns `0` when valid, a non-zero error code otherwise. */
export function validate(input: string): Base64Error {
  const text = input.replace(/\s+/g, "");
  if (/[^A-Za-z0-9+/\-_=]/.test(text)) return Base64Error.InvalidCharacter;
  const firstPad = text.indexOf("=");
  if (firstPad !== -1 && !/^=+$/.test(text.slice(firstPad))) return Base64Error.InvalidPadding;
  const padding = firstPad === -1 ? 0 : text.length - firstPad;
  if (padding > 2) return Base64Error.InvalidPadding;
  const bodyLength = text.length - padding;
  if (bodyLength % 4 === 1) return Base64Error.InvalidLength;
  if (padding > 0 && (text.length % 4 !== 0 || padding !== (4 - (bodyLength % 4)) % 4)) {
    return Base64Error.InvalidPadding;
  }
  return Base64Error.None;
}

export function isValid(input: string): boolean {
  return validate(input) === Base64Error.None;
}

/** Incremental encoder. Emits complete quanta and keeps at most two bytes. */
export class Base64Encoder {
  private carry = new Uint8Array(0);
  private readonly urlSafe: boolean;
  private readonly pad: boolean;
  private closed = false;

  constructor(options: { urlSafe?: boolean; pad?: boolean } = {}) {
    this.urlSafe = options.urlSafe ?? false;
    this.pad = options.pad ?? true;
  }

  write(chunk: string | Uint8Array): string {
    if (this.closed) throw new Error("Encoder is closed");
    const bytes = typeof chunk === "string" ? utf8Encode(chunk) : chunk;
    const combined = new Uint8Array(this.carry.length + bytes.length);
    combined.set(this.carry);
    combined.set(bytes, this.carry.length);
    const usable = combined.length - (combined.length % 3);
    this.carry = combined.slice(usable);
    return fromUint8Array(combined.subarray(0, usable), this.urlSafe, false);
  }

  end(): string {
    this.closed = true;
    const rest = this.carry;
    this.carry = new Uint8Array(0);
    return fromUint8Array(rest, this.urlSafe, this.pad);
  }
}

/** Incremental decoder that accepts arbitrary chunk boundaries. */
export class Base64Decoder {
  private buffer = "";
  private readonly urlSafe?: boolean;
  private closed = false;

  constructor(options: { urlSafe?: boolean } = {}) {
    this.urlSafe = options.urlSafe;
  }

  write(chunk: string): Uint8Array {
    if (this.closed) throw new Error("Decoder is closed");
    this.buffer += chunk.replace(/\s+/g, "");
    const padding = this.buffer.endsWith("=");
    const usable = padding ? 0 : this.buffer.length - (this.buffer.length % 4);
    const slice = this.buffer.slice(0, usable);
    this.buffer = this.buffer.slice(usable);
    return slice === "" ? new Uint8Array(0) : toUint8Array(slice, this.urlSafe);
  }

  end(): Uint8Array {
    this.closed = true;
    const rest = this.buffer;
    this.buffer = "";
    return rest === "" ? new Uint8Array(0) : toUint8Array(rest, this.urlSafe);
  }
}

/** Convenience namespace mirroring the `js-base64` public object. */
export const Base64 = {
  encode,
  decode,
  encodeURI,
  decodeURI,
  atob,
  btoa,
  fromBase64,
  toBase64,
  fromUint8Array,
  toUint8Array,
  validate,
  isValid,
  Base64Encoder,
  Base64Decoder,
};
