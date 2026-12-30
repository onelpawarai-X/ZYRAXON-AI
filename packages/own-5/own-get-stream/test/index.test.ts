// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { Readable } from "node:stream"
import getStream, {
  AbortError,
  MaxBufferError,
  PrematureCloseError,
  getStreamAsArray,
  getStreamAsArrayBuffer,
  getStreamAsBuffer,
  getStreamAsJson,
  getStreamAsJsonLines,
  getStreamAsString,
} from "../src/index.ts"

function chunked(parts: string[], delay = 0): Readable {
  let index = 0
  return new Readable({
    read() {
      if (index >= parts.length) return this.push(null)
      const value = parts[index++]!
      if (delay) setTimeout(() => this.push(value), delay)
      else this.push(value)
    },
  })
}

describe("getStream", () => {
  test("returns a buffer by default", async () => {
    const result = await getStream(chunked(["hello ", "world"]))
    expect(Buffer.isBuffer(result)).toBe(true)
    expect(result.toString()).toBe("hello world")
  })

  test("returns a string when an encoding is given", async () => {
    expect(await getStream(chunked(["a", "b"]), { encoding: "utf8" })).toBe("ab")
  })

  test("handles unicode across chunk boundaries", async () => {
    const bytes = Buffer.from("héllo ✓", "utf8")
    const stream = Readable.from([bytes.subarray(0, 2), bytes.subarray(2)])
    expect(await getStreamAsString(stream)).toBe("héllo ✓")
  })
})

describe("specialised helpers", () => {
  test("buffer, array buffer, string and array", async () => {
    expect((await getStreamAsBuffer(chunked(["x"]))).toString()).toBe("x")
    const arrayBuffer = await getStreamAsArrayBuffer(chunked(["abc"]))
    expect(new TextDecoder().decode(arrayBuffer)).toBe("abc")
    expect(await getStreamAsString(chunked(["s"]))).toBe("s")
    const parts = await getStreamAsArray(chunked(["a", "b"]))
    expect(parts.map((part) => part.toString())).toEqual(["a", "b"])
  })

  test("parses JSON and JSON lines", async () => {
    expect(await getStreamAsJson<{ a: number }>(chunked(['{"a":', "1}"]))).toEqual({ a: 1 })
    expect(await getStreamAsJsonLines<{ a?: number; b?: number }>(chunked(['{"a":1}\n{"b":2}\n']))).toEqual([{ a: 1 }, { b: 2 }])
    await expect(getStreamAsJson(chunked(["not json"]))).rejects.toBeInstanceOf(SyntaxError)
  })
})

describe("web and async iterables", () => {
  test("consumes a web ReadableStream", async () => {
    const web = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("web "))
        controller.enqueue(new TextEncoder().encode("stream"))
        controller.close()
      },
    })
    expect(await getStreamAsString(web)).toBe("web stream")
  })

  test("consumes an async generator", async () => {
    async function* generate() {
      yield "a"
      yield Buffer.from("b")
    }
    expect(await getStreamAsString(generate())).toBe("ab")
  })
})

describe("limits and cancellation", () => {
  test("enforces maxBuffer", async () => {
    const limited = await getStreamAsBuffer(chunked(["0123456789"]), { maxBuffer: 4 }).catch((err) => err)
    expect(limited).toBeInstanceOf(MaxBufferError)
    expect(limited.size).toBeGreaterThan(4)
  })

  test("aborts and destroys the source", async () => {
    const controller = new AbortController()
    const stream = new Readable({ read() {} })
    const promise = getStreamAsBuffer(stream, { signal: controller.signal })
    stream.push("start")
    controller.abort()
    await expect(promise).rejects.toBeInstanceOf(AbortError)
  })

  test("rejects on premature close", async () => {
    const stream = new Readable({ read() {} })
    const promise = getStreamAsBuffer(stream)
    stream.push("partial")
    setTimeout(() => stream.destroy(), 5)
    await expect(promise).rejects.toBeInstanceOf(PrematureCloseError)
  })

  test("propagates stream errors", async () => {
    const stream = new Readable({ read() {} })
    const promise = getStreamAsBuffer(stream)
    setTimeout(() => stream.destroy(new Error("boom")), 5)
    await expect(promise).rejects.toThrow("boom")
  })
})
