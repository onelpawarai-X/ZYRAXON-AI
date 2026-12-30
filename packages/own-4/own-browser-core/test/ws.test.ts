// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test"
import { encodeFrame, readFrame, WebSocketClient, websocketAccept } from "../src/index.ts"

const echoServer = Bun.serve<{ path: string }>({
  port: 0,
  fetch(request, server) {
    const url = new URL(request.url)
    if (url.pathname === "/reject") return new Response("nope", { status: 403 })
    if (server.upgrade(request, { data: { path: url.pathname } })) return undefined
    return new Response("upgrade failed", { status: 400 })
  },
  websocket: {
    message(ws, message) {
      if (typeof message === "string") {
        if (message === "close-me") return ws.close(4001, "requested")
        ws.send(`echo:${message}`)
      } else {
        ws.send(message)
      }
    },
  },
})
afterAll(() => echoServer.stop(true))

describe("websocket client", () => {
  test("performs the RFC 6455 handshake and echoes text", async () => {
    const client = await WebSocketClient.connect(`ws://127.0.0.1:${echoServer.port}/socket`)
    expect(client.state).toBe("open")
    const received = new Promise<string>((resolve) => {
      client.on("message", (event) => {
        if (!event.binary) resolve(String(event.data))
      })
    })
    client.send("hello")
    expect(await received).toBe("echo:hello")
    await client.close(1000, "bye")
    expect(client.state).toBe("closed")
  })

  test("round-trips binary payloads larger than 64 KiB", async () => {
    const client = await WebSocketClient.connect(`ws://127.0.0.1:${echoServer.port}/binary`)
    const payload = new Uint8Array(70_000)
    for (let i = 0; i < payload.length; i += 1) payload[i] = i % 251
    const received = new Promise<Uint8Array>((resolve) => {
      client.on("message", (event) => {
        if (event.binary) resolve(event.data as Uint8Array)
      })
    })
    client.send(payload)
    const echoed = await received
    expect(echoed.length).toBe(payload.length)
    expect(echoed[0]).toBe(0)
    expect(echoed[70_000 - 1]).toBe((70_000 - 1) % 251)
    await client.close()
  })

  test("surfaces server-initiated close codes", async () => {
    const client = await WebSocketClient.connect(`ws://127.0.0.1:${echoServer.port}/close`)
    const closed = new Promise<{ code: number; reason: string; wasClean: boolean }>((resolve) => client.on("close", resolve))
    client.send("close-me")
    const event = await closed
    expect(event.code).toBe(4001)
    expect(event.reason).toBe("requested")
    expect(event.wasClean).toBe(true)
    expect(client.state).toBe("closed")
  })

  test("rejects a non-101 handshake", async () => {
    await expect(WebSocketClient.connect(`ws://127.0.0.1:${echoServer.port}/reject`)).rejects.toThrow(/handshake rejected with status 403/)
  })

  test("refuses to send after close", async () => {
    const client = await WebSocketClient.connect(`ws://127.0.0.1:${echoServer.port}/x`)
    await client.close()
    expect(() => client.send("late")).toThrow(/cannot send while socket is closed/)
  })
})

describe("framing primitives", () => {
  test("masks client frames and parses them back", () => {
    const frame = encodeFrame(0x1, Buffer.from("payload"))
    expect(frame[1]! & 0x80).toBe(0x80)
    const parsed = readFrame(frame)
    expect(parsed).not.toBeNull()
    expect(parsed!.frame.fin).toBe(true)
    expect(parsed!.frame.opcode).toBe(0x1)
    expect(parsed!.frame.payload.toString()).toBe("payload")
    expect(parsed!.consumed).toBe(frame.length)
  })

  test("encodes 16-bit and 64-bit extended lengths", () => {
    const medium = encodeFrame(0x2, Buffer.alloc(300), { mask: false })
    expect(medium[1]).toBe(126)
    expect(readFrame(medium)!.frame.payload.length).toBe(300)
    const large = encodeFrame(0x2, Buffer.alloc(70_000), { mask: false })
    expect(large[1]).toBe(127)
    expect(readFrame(large)!.frame.payload.length).toBe(70_000)
  })

  test("returns null while a frame is incomplete", () => {
    const frame = encodeFrame(0x1, Buffer.from("partial"), { mask: false })
    expect(readFrame(frame.subarray(0, 3))).toBeNull()
    expect(readFrame(Buffer.alloc(0))).toBeNull()
  })

  test("rejects oversized payloads and reserved bits", () => {
    const frame = encodeFrame(0x1, Buffer.alloc(64), { mask: false })
    expect(() => readFrame(frame, 8)).toThrow(/exceeds limit/)
    const bad = Buffer.from(frame)
    bad[0] = 0x81 | 0x40
    expect(() => readFrame(bad)).toThrow(/RSV bits/)
  })

  test("computes the RFC 6455 accept token", () => {
    expect(websocketAccept("dGhlIHNhbXBsZSBub25jZQ==")).toBe("s3pPLMBiTxaQ9kYGzzhZRbK+xOo=")
  })
})

describe("raw protocol behaviour", () => {
  test("handles fragmentation, interleaved ping and pong replies", async () => {
    let pongSeen = false
    let sawMaskedFrame = false
    const server = Bun.listen<{ buffer: Buffer; upgraded: boolean }>({
      hostname: "127.0.0.1",
      port: 0,
      socket: {
        open(socket) {
          socket.data = { buffer: Buffer.alloc(0), upgraded: false }
        },
        data(socket, chunk) {
          const state = socket.data
          const incoming = Buffer.from(chunk as Uint8Array)
          state.buffer = Buffer.concat([state.buffer, incoming])
          if (!state.upgraded) {
            const end = state.buffer.indexOf("\r\n\r\n")
            if (end < 0) return
            const head = state.buffer.subarray(0, end).toString("latin1")
            const key = /sec-websocket-key:\s*(.+)/i.exec(head)![1]!.trim()
            state.buffer = state.buffer.subarray(end + 4)
            socket.write(
              [
                "HTTP/1.1 101 Switching Protocols",
                "Upgrade: websocket",
                "Connection: Upgrade",
                `Sec-WebSocket-Accept: ${websocketAccept(key)}`,
                "\r\n",
              ].join("\r\n"),
            )
            state.upgraded = true
            socket.write(Buffer.concat([
              encodeFrame(0x1, Buffer.from("frag-"), { fin: false, mask: false }),
              encodeFrame(0x9, Buffer.from("hb"), { mask: false }),
              encodeFrame(0x0, Buffer.from("mented"), { fin: true, mask: false }),
            ]))
            return
          }
          const parsed = readFrame(state.buffer)
          if (!parsed) return
          sawMaskedFrame = (state.buffer[1]! & 0x80) === 0x80
          state.buffer = state.buffer.subarray(parsed.consumed)
          if (parsed.frame.opcode === 0xa) pongSeen = true
        },
      },
    })
    const client = await WebSocketClient.connect(`ws://127.0.0.1:${server.port}/`)
    const message = await new Promise<string>((resolve) => {
      client.on("message", (event) => {
        if (!event.binary) resolve(String(event.data))
      })
    })
    expect(message).toBe("frag-mented")
    client.send("ping-me")
    await Bun.sleep(80)
    expect(sawMaskedFrame).toBe(true)
    expect(pongSeen).toBe(true)
    await client.close()
    server.stop(true)
  })

  test("tears down on heartbeat timeout", async () => {
    const server = Bun.listen<{ buffer: Buffer }>({
      hostname: "127.0.0.1",
      port: 0,
      socket: {
        open(socket) {
          socket.data = { buffer: Buffer.alloc(0) }
        },
        data(socket, chunk) {
          const state = socket.data
          state.buffer = Buffer.concat([state.buffer, Buffer.from(chunk as Uint8Array)])
          const end = state.buffer.indexOf("\r\n\r\n")
          if (end < 0) return
          const head = state.buffer.subarray(0, end).toString("latin1")
          const key = /sec-websocket-key:\s*(.+)/i.exec(head)![1]!.trim()
          state.buffer = state.buffer.subarray(end + 4)
          socket.write(
            ["HTTP/1.1 101 Switching Protocols", "Upgrade: websocket", "Connection: Upgrade", `Sec-WebSocket-Accept: ${websocketAccept(key)}`, "\r\n"].join("\r\n"),
          )
        },
      },
    })
    const client = await WebSocketClient.connect(`ws://127.0.0.1:${server.port}/`, { pingIntervalMs: 30, pongTimeoutMs: 40 })
    const closed = new Promise<{ code: number }>((resolve) => client.on("close", resolve))
    const event = await closed
    expect(event.code).toBe(1006)
    server.stop(true)
  })
})
