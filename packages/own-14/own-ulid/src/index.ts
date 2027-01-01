// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * `@zyraxon-ai/own-ulid` — ULID generation and parsing.
 *
 * A ULID is 128 bits encoded as 26 Crockford base32 characters: a 48-bit
 * millisecond timestamp followed by 80 bits of randomness. The textual form is
 * lexicographically sortable, and a monotonic factory guarantees ordering for
 * identifiers generated within the same millisecond.
 */

const ENCODING = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const ENCODING_LEN = 32;
const TIME_LEN = 10;
const RANDOM_LEN = 16;
const ULID_LEN = TIME_LEN + RANDOM_LEN;
const MAX_TIME = 2 ** 48 - 1;
const MAX_RANDOM = (1n << 80n) - 1n;

const DECODING = new Int16Array(128).fill(-1);
for (let i = 0; i < ENCODING.length; i++) {
  DECODING[ENCODING.charCodeAt(i)] = i;
  DECODING[ENCODING.toLowerCase().charCodeAt(i)] = i;
}
// Crockford aliases.
DECODING["I".charCodeAt(0)] = 1;
DECODING["i".charCodeAt(0)] = 1;
DECODING["L".charCodeAt(0)] = 1;
DECODING["l".charCodeAt(0)] = 1;
DECODING["O".charCodeAt(0)] = 0;
DECODING["o".charCodeAt(0)] = 0;

export type PRNG = (bytes: Uint8Array) => void;

export class ULIDError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ULIDError";
  }
}

export interface DecodedULID {
  time: number;
  randomness: bigint;
  value: bigint;
}

/** Default cryptographically secure PRNG backed by Web Crypto. */
export const defaultPRNG: PRNG = (bytes) => {
  const source = (globalThis as { crypto?: { getRandomValues?: (array: Uint8Array) => void } }).crypto;
  if (!source?.getRandomValues) throw new ULIDError("No secure random source is available");
  source.getRandomValues(bytes);
};

export function detectPRNG(): PRNG {
  const source = (globalThis as { crypto?: { getRandomValues?: unknown } }).crypto;
  if (typeof source?.getRandomValues === "function") return defaultPRNG;
  throw new ULIDError("No secure random source is available");
}

function encodeBigInt(value: bigint, length: number): string {
  if (value < 0n) throw new ULIDError("Cannot encode a negative value");
  let out = "";
  let n = value;
  for (let i = 0; i < length; i++) {
    out = ENCODING[Number(n % 32n)]! + out;
    n /= 32n;
  }
  if (n > 0n) throw new ULIDError(`Value does not fit in ${length} characters`);
  return out;
}

/** Encode a millisecond timestamp as 10 Crockford base32 characters. */
export function encodeTime(time: number, length = TIME_LEN): string {
  if (!Number.isInteger(time) || time < 0 || time > MAX_TIME) {
    throw new ULIDError(`Time must be an integer between 0 and ${MAX_TIME}`);
  }
  if (length <= 0 || length > TIME_LEN) throw new ULIDError("Time length must be between 1 and 10");
  let out = "";
  let remaining = time;
  for (let i = 0; i < length; i++) {
    out = ENCODING[remaining % ENCODING_LEN]! + out;
    remaining = Math.floor(remaining / ENCODING_LEN);
  }
  return out;
}

/** Decode the timestamp portion of a ULID. */
export function decodeTime(id: string): number {
  if (typeof id !== "string" || id.length !== ULID_LEN) throw new ULIDError("ULID must be 26 characters");
  let time = 0;
  for (let i = 0; i < TIME_LEN; i++) {
    const code = DECODING[id.charCodeAt(i)]!;
    if (code < 0) throw new ULIDError(`Invalid Crockford base32 character at index ${i}`);
    time = time * ENCODING_LEN + code;
  }
  if (time > MAX_TIME) throw new ULIDError("Timestamp overflow");
  return time;
}

/** Encode 80 random bits using the supplied PRNG. */
export function encodeRandom(length = RANDOM_LEN, prng: PRNG = defaultPRNG): string {
  if (length <= 0 || length > RANDOM_LEN) throw new ULIDError("Random length must be between 1 and 16");
  const bytes = new Uint8Array(Math.ceil((length * 5) / 8));
  prng(bytes);
  let value = 0n;
  for (const byte of bytes) value = (value << 8n) | BigInt(byte);
  const bits = BigInt(length * 5);
  value &= (1n << bits) - 1n;
  return encodeBigInt(value, length);
}

/** Parse a ULID string into its parts. Accepts lower-case and Crockford aliases. */
export function parse(id: string): DecodedULID {
  if (typeof id !== "string") throw new ULIDError("ULID must be a string");
  if (id.length !== ULID_LEN) throw new ULIDError("ULID must be 26 characters");
  let value = 0n;
  for (let i = 0; i < id.length; i++) {
    const code = DECODING[id.charCodeAt(i)]!;
    if (code < 0) throw new ULIDError(`Invalid Crockford base32 character at index ${i}`);
    value = (value << 5n) | BigInt(code);
  }
  if (value >> 128n !== 0n) throw new ULIDError("ULID overflow: first character must be 0-7");
  const time = Number(value >> 80n);
  return { time, randomness: value & MAX_RANDOM, value };
}

/** True when the string is a syntactically valid ULID. */
export function isValid(id: unknown): id is string {
  if (typeof id !== "string" || id.length !== ULID_LEN) return false;
  for (let i = 0; i < id.length; i++) {
    const code = DECODING[id.charCodeAt(i)]!;
    if (code < 0) return false;
    if (i === 0 && code > 7) return false;
  }
  return true;
}

export function toBigInt(id: string): bigint {
  return parse(id).value;
}

export function fromBigInt(value: bigint): string {
  if (value < 0n || value >= 1n << 128n) throw new ULIDError("ULID value must be a 128-bit unsigned integer");
  return encodeBigInt(value, ULID_LEN);
}

export function compare(a: string, b: string): number {
  if (!isValid(a) || !isValid(b)) throw new ULIDError("Cannot compare invalid ULIDs");
  return a === b ? 0 : a < b ? -1 : 1;
}

export interface ULIDFactory {
  (seedTime?: number): string;
  /** Current monotonic state, exposed for diagnostics. */
  readonly lastTime: number;
  readonly lastRandomness: bigint;
}

/** Create a monotonic ULID factory. */
export function monotonicFactory(prng: PRNG = defaultPRNG): ULIDFactory {
  let lastTime = -1;
  let lastRandomness = 0n;
  const factory = ((seedTime?: number): string => {
    let now = seedTime ?? Date.now();
    if (!Number.isInteger(now) || now < 0 || now > MAX_TIME) throw new ULIDError("Invalid timestamp");
    if (now <= lastTime) {
      now = lastTime;
      let next = lastRandomness + 1n;
      if (next > MAX_RANDOM) {
        now = lastTime + 1;
        if (now > MAX_TIME) throw new ULIDError("Monotonic ULID timestamp overflow");
        next = 0n;
      }
      lastTime = now;
      lastRandomness = next;
      return encodeTime(now) + encodeBigInt(next, RANDOM_LEN);
    }
    const random = encodeRandom(RANDOM_LEN, prng);
    const randomness = BigInt(`0x${randomHex(random)}`);
    lastTime = now;
    lastRandomness = randomness;
    return encodeTime(now) + random;
  }) as ULIDFactory & { lastTime: number; lastRandomness: bigint };
  Object.defineProperty(factory, "lastTime", { get: () => lastTime });
  Object.defineProperty(factory, "lastRandomness", { get: () => lastRandomness });
  return factory;
}

function randomHex(encoded: string): string {
  let value = 0n;
  for (const char of encoded) value = (value << 5n) | BigInt(DECODING[char.charCodeAt(0)]!);
  return value.toString(16).padStart(20, "0");
}

/** Generate a ULID for the current time (or `seedTime`). */
export const ulid: (seedTime?: number) => string = (seedTime?: number): string => {
  const now = seedTime ?? Date.now();
  if (!Number.isInteger(now) || now < 0 || now > MAX_TIME) throw new ULIDError("Invalid timestamp");
  return encodeTime(now) + encodeRandom(RANDOM_LEN);
};

/** Alias kept for API compatibility with `ulid`. */
export const factory = ulid;

/** Immutable ULID value object. */
export class ULID {
  readonly value: string;
  private readonly decoded: DecodedULID;

  constructor(value: string) {
    this.decoded = parse(value);
    this.value = value.toUpperCase();
  }

  static generate(seedTime?: number): ULID {
    return new ULID(ulid(seedTime));
  }

  static fromBigInt(value: bigint): ULID {
    return new ULID(fromBigInt(value));
  }

  get time(): number {
    return this.decoded.time;
  }

  get randomness(): bigint {
    return this.decoded.randomness;
  }

  toDate(): Date {
    return new Date(this.decoded.time);
  }

  toBigInt(): bigint {
    return this.decoded.value;
  }

  equals(other: ULID | string): boolean {
    return this.value === (other instanceof ULID ? other.value : other.toUpperCase());
  }

  compare(other: ULID | string): number {
    const right = other instanceof ULID ? other.value : other.toUpperCase();
    return this.value === right ? 0 : this.value < right ? -1 : 1;
  }

  toString(): string {
    return this.value;
  }

  toJSON(): string {
    return this.value;
  }
}
