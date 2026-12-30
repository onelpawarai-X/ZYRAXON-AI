// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, test } from "bun:test"
import { expect } from "../../testkit/src/index.ts"
import {
  concatBytes,
  equalsBytes,
  fromBase64,
  fromBase64Url,
  fromHex,
  fromUtf8,
  isValidUtf8,
  toBase64,
  toBase64Url,
  toHex,
  toUint8Array,
  toUtf8,
  Utf8Error,
  Utf8StreamDecoder,
  utf8Length,
} from "@zyraxon-ai/own-utf8"

describe("utf8 codec", () => {
  test("round-trips ascii, latin, cjk and astral planes", () => {
    for (const value of ["", "hello", "héllo", "日本語", "👩‍🚀 rocket", "\u0000\u007f"]) {
      expect(fromUtf8(toUtf8(value))).toBe(value)
      expect(utf8Length(value)).toBe(toUtf8(value).byteLength)
    }
  })

  test("strips a leading BOM on decode", () => {
    const withBom = concatBytes([0xef, 0xbb, 0xbf], toUtf8("payload"))
    expect(fromUtf8(withBom)).toBe("payload")
  })

  test("decodes invalid sequences to replacement characters", () => {
    expect(fromUtf8(new Uint8Array([0xff, 0x61]))).toBe("\ufffd a".replace(" ", ""))
    expect(isValidUtf8(new Uint8Array([0xff]))).toBe(false)
    expect(isValidUtf8(toUtf8("ok"))).toBe(true)
  })

  test("accepts ArrayBuffer views with byte offsets", () => {
    const raw = toUtf8("xxhelloyy")
    const view = new Uint8Array(raw.buffer, 2, 5)
    expect(fromUtf8(view)).toBe("hello")
    expect(fromUtf8(raw.buffer)).toBe("xxhelloyy")
  })

  test("rejects unsupported sources", () => {
    expect(() => toUint8Array(42 as unknown as string)).toThrow(Utf8Error)
  })
})

describe("byte helpers", () => {
  test("concat and compare", () => {
    const joined = concatBytes(toUtf8("ab"), new Uint8Array([0x63]), new Uint8Array([0x64]).buffer)
    expect(fromUtf8(joined)).toBe("abcd")
    expect(equalsBytes(joined, toUtf8("abcd"))).toBe(true)
    expect(equalsBytes(joined, toUtf8("abce"))).toBe(false)
  })

  test("hex and base64 round trip", () => {
    const bytes = new Uint8Array([0, 1, 15, 16, 255])
    expect(toHex(bytes)).toBe("00010f10ff")
    expect([...fromHex("00010f10ff")]).toEqual([0, 1, 15, 16, 255])
    expect(() => fromHex("abc")).toThrow(Utf8Error)
    expect(() => fromHex("zz")).toThrow(Utf8Error)
    expect([...fromBase64(toBase64(bytes))]).toEqual([...bytes])
    const url = toBase64Url(new Uint8Array([251, 255, 191]))
    expect(url).not.toContain("=")
    expect(url).not.toContain("+")
    expect([...fromBase64Url(url)]).toEqual([251, 255, 191])
  })
})

describe("stream decoder", () => {
  test("joins code points split across chunks", () => {
    const bytes = toUtf8("a👩‍🚀b")
    const decoder = new Utf8StreamDecoder()
    let out = ""
    for (let i = 0; i < bytes.byteLength; i++) out += decoder.push(bytes.subarray(i, i + 1))
    out += decoder.flush()
    expect(out).toBe("a👩‍🚀b")
  })

  test("strips BOM only at the start of the stream", () => {
    const decoder = new Utf8StreamDecoder()
    const bom = new Uint8Array([0xef, 0xbb, 0xbf])
    expect(decoder.push(concatBytes(bom, toUtf8("x")))).toBe("x")
    expect(decoder.push(concatBytes(bom, toUtf8("y")))).toBe("\ufeffy")
  })
})
