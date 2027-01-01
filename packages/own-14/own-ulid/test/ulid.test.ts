// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test";
import {
  ULID,
  ULIDError,
  compare,
  decodeTime,
  encodeTime,
  fromBigInt,
  isValid,
  monotonicFactory,
  parse,
  toBigInt,
  ulid,
} from "../src/index";

const fixedPrng = (byte: number) => (bytes: Uint8Array) => bytes.fill(byte);

describe("encoding", () => {
  test("encodes and decodes timestamps", () => {
    const now = 1469918176385;
    const encoded = encodeTime(now);
    expect(encoded).toHaveLength(10);
    expect(decodeTime(`${encoded}0000000000000000`)).toBe(now);
    expect(encodeTime(0)).toBe("0000000000");
    expect(encodeTime(2 ** 48 - 1)).toBe("7ZZZZZZZZZ");
  });

  test("generates 26 character sortable identifiers", () => {
    const ids = Array.from({ length: 200 }, () => ulid(1700000000000));
    for (const id of ids) expect(isValid(id)).toBe(true);
    expect(new Set(ids).size).toBe(200);
    expect([...ids].sort()).toEqual(ids.slice().sort());
  });

  test("parses lowercase and Crockford aliases", () => {
    const id = "01arz3ndektsv4rrffq69g5fav";
    expect(isValid(id)).toBe(true);
    expect(parse(id).time).toBe(1469922850259);
    const aliased = "01ARZ3NDEKTSV4RRFFQ69G5FAV".replace("0", "O");
    expect(isValid(aliased)).toBe(true);
  });

  test("round-trips through bigint", () => {
    const id = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
    expect(fromBigInt(toBigInt(id))).toBe(id);
    expect(ULID.fromBigInt(toBigInt(id)).toString()).toBe(id);
  });

  test("rejects invalid values", () => {
    expect(() => parse("too-short")).toThrow(ULIDError);
    expect(() => parse("01ARZ3NDEKTSV4RRFFQ69G5FAU")).toThrow(ULIDError);
    expect(isValid("81ARZ3NDEKTSV4RRFFQ69G5FAV")).toBe(false);
    expect(() => encodeTime(-1)).toThrow(ULIDError);
    expect(() => fromBigInt(-1n)).toThrow(ULIDError);
  });
});

describe("monotonic factory", () => {
  test("increments randomness within the same millisecond", () => {
    const next = monotonicFactory(fixedPrng(0));
    const ids = Array.from({ length: 100 }, () => next(1700000000000));
    expect(new Set(ids).size).toBe(100);
    expect([...ids].sort()).toEqual(ids);
    expect(ids[0]!.slice(10)).toBe("0000000000000000");
    expect(ids[1]!.slice(10)).toBe("0000000000000001");
  });

  test("bumps the timestamp when randomness overflows", () => {
    const next = monotonicFactory((bytes) => bytes.fill(255));
    const first = next(1700000000000);
    const second = next(1700000000000);
    expect(decodeTime(second)).toBe(decodeTime(first) + 1);
    expect(second.slice(10)).toBe("0000000000000000");
    expect(second > first).toBe(true);
  });

  test("advances with the clock", () => {
    const next = monotonicFactory(fixedPrng(1));
    const a = next(1000);
    const b = next(1001);
    expect(decodeTime(a)).toBe(1000);
    expect(decodeTime(b)).toBe(1001);
  });
});

describe("value object and comparison", () => {
  test("exposes time, randomness and JSON", () => {
    const id = ULID.generate(1700000000000);
    expect(id.time).toBe(1700000000000);
    expect(id.toDate().getTime()).toBe(1700000000000);
    expect(JSON.parse(JSON.stringify(id))).toBe(id.toString());
    expect(id.equals(id.toString().toLowerCase())).toBe(true);
  });

  test("compares identifiers", () => {
    const a = ulid(1000);
    const b = ulid(2000);
    expect(compare(a, b)).toBe(-1);
    expect(compare(b, a)).toBe(1);
    expect(compare(a, a)).toBe(0);
    expect(new ULID(a).compare(b)).toBe(-1);
  });
});
