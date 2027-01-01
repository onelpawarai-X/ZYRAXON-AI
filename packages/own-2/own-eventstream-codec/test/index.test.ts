// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, test } from "bun:test"
import { expect } from "../../testkit/src/index.ts"
import {
  crc32,
  Decoder,
  Encoder,
  EventStreamCodecError,
  EventStreamMarshaller,
  type HeaderValue,
  type Message,
} from "@zyraxon-ai/own-eventstream-codec"
import { fromUtf8, toUtf8 } from "@zyraxon-ai/own-utf8"

const encoder = new Encoder()

function roundtrip(headers: Message["headers"], body = ""): Message[] {
  return new Decoder().feed(encoder.encode({ headers, body: toUtf8(body) }))
}

describe("crc32", () => {
  test("matches known CRC-32 vectors", () => {
    expect(crc32(toUtf8("123456789"))).toBe(0xcbf43926)
    expect(crc32(new Uint8Array(0))).toBe(0)
    expect(crc32(toUtf8("The quick brown fox jumps over the lazy dog"))).toBe(0x414fa339)
  })
})

describe("event stream framing", () => {
  test("round-trips every header type", () => {
    const uuid = new Uint8Array(16).fill(7)
    const headers: Message["headers"] = [
      { name: "flag-true", value: true },
      { name: "flag-false", value: false },
      { name: "byte", value: -12 },
      { name: "short", value: 1200 },
      { name: "int", value: 2_000_000 },
      { name: "long", value: 9_007_199_254_740_993n },
      { name: "bytes", value: new Uint8Array([1, 2, 3, 255]) },
      { name: "text", value: "héllo ✓" },
      { name: "when", value: new Date("2024-02-29T12:34:56.789Z") },
      { name: "id", value: uuid },
    ]
    const [decoded] = roundtrip(headers, "payload")
    expect(decoded!.headers.length).toBe(headers.length)
    const byName = new Map(decoded!.headers.map((h) => [h.name, h.value as HeaderValue]))
    expect(byName.get("flag-true")).toBe(true)
    expect(byName.get("flag-false")).toBe(false)
    expect(byName.get("byte")).toBe(-12)
    expect(byName.get("short")).toBe(1200)
    expect(byName.get("int")).toBe(2_000_000)
    expect(byName.get("long")).toBe(9_007_199_254_740_993n)
    expect([...(byName.get("bytes") as Uint8Array)]).toEqual([1, 2, 3, 255])
    expect(byName.get("text")).toBe("héllo ✓")
    expect((byName.get("when") as Date).toISOString()).toBe("2024-02-29T12:34:56.789Z")
    expect([...(byName.get("id") as Uint8Array)]).toEqual([...uuid])
    expect(fromUtf8(decoded!.body)).toBe("payload")
  })

  test("encodes negative extremes of each integer width", () => {
    const [decoded] = roundtrip([
      { name: "b", value: -128 },
      { name: "s", value: -32768 },
      { name: "i", value: -2147483648 },
      { name: "l", value: -9223372036854775808n },
    ])
    expect(decoded!.headers.map((h) => h.value)).toEqual([-128, -32768, -2147483648, -9223372036854775808n])
  })

  test("decodes multiple frames from a single chunk", () => {
    const first = encoder.encode({ headers: [{ name: "n", value: 1 }], body: toUtf8("a") })
    const second = encoder.encode({ headers: [{ name: "n", value: 2 }], body: toUtf8("b") })
    const joined = new Uint8Array(first.length + second.length)
    joined.set(first, 0)
    joined.set(second, first.length)
    const messages = new Decoder().feed(joined)
    expect(messages.map((m) => fromUtf8(m.body))).toEqual(["a", "b"])
  })

  test("buffers frames split at arbitrary byte boundaries", () => {
    const payload = encoder.encode({
      headers: [
        { name: ":event-type", value: "chunk" },
        { name: "seq", value: 42 },
      ],
      body: toUtf8("x".repeat(500)),
    })
    const decoder = new Decoder()
    const received: Message[] = []
    for (let i = 0; i < payload.length; i += 7) received.push(...decoder.feed(payload.subarray(i, i + 7)))
    expect(received.length).toBe(1)
    expect(received[0]!.body.length).toBe(500)
    expect(decoder.flush()).toEqual([])
  })

  test("rejects corrupted prelude and payload CRCs", () => {
    const encoded = encoder.encode({ headers: [{ name: "a", value: "b" }], body: toUtf8("body") })
    const badPrelude = encoded.slice()
    badPrelude[0] = (badPrelude[0]! + 1) & 0xff
    expect(() => new Decoder().feed(badPrelude)).toThrow(EventStreamCodecError)

    const badPayload = encoded.slice()
    badPayload[badPayload.length - 6] = (badPayload[badPayload.length - 6]! + 1) & 0xff
    expect(() => new Decoder().feed(badPayload)).toThrow(/CRC mismatch/)

    const oversize = new Decoder({ maxMessageLength: 20 })
    expect(() => oversize.feed(encoded)).toThrow(/exceeds limit/)
  })

  test("flush reports truncated frames", () => {
    const encoded = encoder.encode({ headers: [], body: toUtf8("truncate me") })
    const decoder = new Decoder()
    expect(decoder.feed(encoded.subarray(0, encoded.length - 3))).toEqual([])
    expect(() => decoder.flush()).toThrow(/buffered bytes/)
  })
})

describe("marshaller", () => {
  const marshaller = new EventStreamMarshaller()

  test("serializes events to :event-type frames and back", () => {
    const message = marshaller.serialize({ chunk: { text: "hi", index: 2 } })
    const [decoded] = new Decoder().feed(new Encoder().encode(message))
    expect(marshaller.deserialize(decoded!)).toEqual({ chunk: { text: "hi", index: 2 } })
  })

  test("round-trips empty bodies", () => {
    const message = marshaller.serialize({ done: undefined })
    const [decoded] = new Decoder().feed(new Encoder().encode(message))
    expect(marshaller.deserialize(decoded!)).toEqual({ done: undefined })
  })

  test("raises exception frames as named errors", () => {
    const frame: Message = {
      headers: [
        { name: ":message-type", value: "exception" },
        { name: ":exception-type", value: "ValidationException" },
        { name: ":error-code", value: "400" },
        { name: ":error-message", value: "bad input" },
      ],
      body: toUtf8(JSON.stringify({ reason: "missing field" })),
    }
    try {
      marshaller.deserialize(frame)
      throw new Error("expected throw")
    } catch (error) {
      const err = error as Error & { code?: string; payload?: unknown }
      expect(err.name).toBe("ValidationException")
      expect(err.message).toBe("bad input")
      expect(err.code).toBe("400")
      expect(err.payload).toEqual({ reason: "missing field" })
    }
  })

  test("requires exactly one event key", () => {
    expect(() => marshaller.serialize({})).toThrow(EventStreamCodecError)
    expect(() => marshaller.serialize({ a: 1, b: 2 })).toThrow(/exactly one key/)
  })

  test("supports custom payload codecs", () => {
    const binary = new EventStreamMarshaller({
      serialize: (value) => new Uint8Array([(value as number) & 0xff]),
      deserialize: (bytes) => bytes[0],
    })
    const [decoded] = new Decoder().feed(new Encoder().encode(binary.serialize({ tick: 200 })))
    expect(binary.deserialize(decoded!)).toEqual({ tick: 200 })
  })
})
