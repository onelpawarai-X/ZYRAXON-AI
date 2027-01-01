// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test";
import {
  Base64,
  Base64DecodeError,
  Base64Decoder,
  Base64Encoder,
  Base64Error,
  atob,
  btoa,
  decode,
  decodeURI,
  encode,
  encodeURI,
  fromUint8Array,
  isValid,
  toUint8Array,
  validate,
} from "../src/index";

const vectors: Array<[string, string]> = [
  ["", ""],
  ["f", "Zg=="],
  ["fo", "Zm8="],
  ["foo", "Zm9v"],
  ["foob", "Zm9vYg=="],
  ["fooba", "Zm9vYmE="],
  ["foobar", "Zm9vYmFy"],
];

describe("RFC 4648 vectors", () => {
  for (const [plain, encoded] of vectors) {
    test(`${JSON.stringify(plain)}`, () => {
      expect(encode(plain)).toBe(encoded);
      expect(decode(encoded)).toBe(plain);
      expect(btoa(plain)).toBe(encoded);
      expect(atob(encoded)).toBe(plain);
    });
  }
});

describe("unicode and URL-safe mode", () => {
  test("round-trips UTF-8 text", () => {
    const text = "héllo 🌍 — ZYRAXON";
    const encoded = encode(text);
    expect(decode(encoded)).toBe(text);
    expect(encodeURI(text)).not.toContain("+");
    expect(encodeURI(text)).not.toContain("=");
    expect(decodeURI(encodeURI(text))).toBe(text);
  });

  test("fromUint8Array/toUint8Array preserve bytes", () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255]);
    const encoded = fromUint8Array(bytes);
    expect(Array.from(toUint8Array(encoded))).toEqual(Array.from(bytes));
    const url = fromUint8Array(bytes, true);
    expect(url).not.toMatch(/[+/]/);
    expect(Array.from(toUint8Array(url, true))).toEqual(Array.from(bytes));
  });

  test("rejects URL-safe characters in standard mode", () => {
    expect(() => toUint8Array("_-8", false)).toThrow(Base64DecodeError);
  });
});

describe("validation", () => {
  test("classifies errors", () => {
    expect(validate("Zm9vYmFy")).toBe(Base64Error.None);
    expect(validate("Zm9vYmFy=")).toBe(Base64Error.InvalidPadding);
    expect(validate("Zg===")).toBe(Base64Error.InvalidPadding);
    expect(validate("Z")).toBe(Base64Error.InvalidLength);
    expect(validate("Zm9v!")).toBe(Base64Error.InvalidCharacter);
    expect(isValid("Zg==")).toBe(true);
    expect(isValid("Zg=")).toBe(false);
  });

  test("decode rejects malformed input", () => {
    expect(() => decode("Zg=")).toThrow(Base64DecodeError);
    expect(() => decode("!!!!")).toThrow(Base64DecodeError);
  });
});

describe("streaming", () => {
  test("encoder handles arbitrary chunk boundaries", () => {
    const text = "streaming base64 across chunk boundaries 🚀";
    const encoder = new Base64Encoder();
    let out = "";
    for (const char of text) out += encoder.write(char);
    out += encoder.end();
    expect(out).toBe(encode(text));
  });

  test("decoder handles arbitrary chunk boundaries", () => {
    const encoded = encode("a longer payload that is not a multiple of four bytes");
    const decoder = new Base64Decoder();
    const chunks: number[] = [];
    for (let i = 0; i < encoded.length; i += 3) chunks.push(...decoder.write(encoded.slice(i, i + 3)));
    chunks.push(...decoder.end());
    expect(new TextDecoder().decode(new Uint8Array(chunks))).toBe(
      "a longer payload that is not a multiple of four bytes",
    );
  });

  test("Base64 namespace exposes the same functions", () => {
    expect(Base64.encode("x")).toBe("eA==");
    expect(Base64.decode("eA==")).toBe("x");
  });
});
