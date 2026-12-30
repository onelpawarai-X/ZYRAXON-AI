// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterEach, describe, expect, test } from "bun:test"
import { connect } from "node:net"
import {
  CloseCodes,
  FrameDecoder,
  FrameError,
  Opcodes,
  WebSocket,
  WebSocketServer,
  acceptKey,
  buildHandshakeResponse,
  encodeClosePayload,
  encodeFrame,
  generateKey,
  isValidCloseCode,
  isValidUtf8,
  parseClosePayload,
  parseExtensions,
  parseResponseHead,
  verifyClientHandshake,
  verifyServerResponse,
} from "../src/index.ts"

const servers: WebSocketServer[] = []
const sockets: WebSocket[] = []

afterEach(async () => {
  for (const socket of sockets.splice(0)) socket.terminate()
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => resolve())
        }),
    ),
  )
})

async function startServer(options: ConstructorParameters<typeof WebSocketServer>[0] = {}): Promise<{
  server: WebSocketServer
  url: string
}> {
  const server = new WebSocketServer({ port: 0, host: "127.0.0.1", ...options })
  servers.push(server)
  await new Promise<void>((resolve) => server.once("listening", resolve))
  const address = server.address() as { port: number }
  return { server, url: `ws://127.0.0.1:${address.port}` }
}

function connectClient(url: string, options: ConstructorParameters<typeof WebSocket>[2] = {}): WebSocket {
  const socket = new WebSocket(url, undefined, options)
  sockets.push(socket)
  return socket
}

function once<T = unknown>(emitter: WebSocket | WebSocketServer, event: string): Promise<T> {
  return new Promise((resolve) => emitter.once(event, (...args: unknown[]) => resolve(args as T)))
}

describe("frame codec", () => {
  test("round-trips masked and unmasked frames", () => {
    for (const mask of [true, false]) {
      const payload = Buffer.from("hello world")
      const frame = encodeFrame(Opcodes.TEXT, payload, { mask })
      const decoder = new FrameDecoder()
      const frames = decoder.push(frame)
      expect(frames).toHaveLength(1)
      expect(frames[0]!.payload.toString()).toBe("hello world")
      expect(frames[0]!.masked).toBe(mask)
      expect(frames[0]!.fin).toBe(true)
    }
  })

  test("handles extended payload lengths and chunked input", () => {
    const payload = Buffer.alloc(70_000, 0x61)
    const frame = encodeFrame(Opcodes.BINARY, payload, { mask: true })
    const decoder = new FrameDecoder()
    let frames: ReturnType<FrameDecoder["push"]> = []
    for (let offset = 0; offset < frame.length; offset += 1000) {
      frames = frames.concat(decoder.push(frame.subarray(offset, offset + 1000)))
    }
    expect(frames).toHaveLength(1)
    expect(frames[0]!.payload.length).toBe(70_000)
  })

  test("enforces maxPayload and control frame rules", () => {
    const decoder = new FrameDecoder({ maxPayload: 10 })
    expect(() => decoder.push(encodeFrame(Opcodes.TEXT, Buffer.alloc(20)))).toThrow(FrameError)
    const control = new FrameDecoder()
    expect(() => control.push(encodeFrame(Opcodes.PING, Buffer.alloc(126)))).toThrow(FrameError)
  })

  test("requires masking when configured", () => {
    const decoder = new FrameDecoder({ requireMask: true })
    expect(() => decoder.push(encodeFrame(Opcodes.TEXT, Buffer.from("x")))).toThrow(FrameError)
  })

  test("close payloads and UTF-8 validation", () => {
    const payload = encodeClosePayload(1000, "bye")
    expect(parseClosePayload(payload)).toEqual({ code: 1000, reason: "bye" })
    expect(parseClosePayload(Buffer.alloc(0))).toEqual({ code: CloseCodes.NO_STATUS, reason: "" })
    expect(() => encodeClosePayload(999)).toThrow(RangeError)
    expect(() => encodeClosePayload(1000, "x".repeat(200))).toThrow(RangeError)
    expect(isValidCloseCode(1000)).toBe(true)
    expect(isValidCloseCode(3000)).toBe(true)
    expect(isValidCloseCode(1004)).toBe(false)
    expect(isValidUtf8(Buffer.from("ok"))).toBe(true)
    expect(isValidUtf8(Buffer.from([0xff, 0xfe]))).toBe(false)
  })
})

describe("handshake helpers", () => {
  test("accept key derivation matches the RFC example", () => {
    expect(acceptKey("dGhlIHNhbXBsZSBub25jZQ==")).toBe("s3pPLMBiTxaQ9kYGzzhZRbK+xOo=")
    expect(Buffer.from(generateKey(), "base64")).toHaveLength(16)
  })

  test("validates upgrade requests", () => {
    const headers = {
      upgrade: "websocket",
      connection: "Upgrade",
      "sec-websocket-version": "13",
      "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==",
      "sec-websocket-protocol": "chat, superchat",
      "sec-websocket-extensions": "permessage-deflate; client_max_window_bits",
    }
    const fakeRequest = (method: string, override: Record<string, string> = {}) =>
      ({ method, headers: { ...headers, ...override } }) as unknown as import("node:http").IncomingMessage
    const request = fakeRequest("GET")
    const result = verifyClientHandshake(request, { protocols: ["superchat"], perMessageDeflate: true })
    expect(result.ok).toBe(true)
    expect(result.accept).toBe("s3pPLMBiTxaQ9kYGzzhZRbK+xOo=")
    expect(result.protocol).toBe("superchat")
    expect(result.perMessageDeflate).toBe(true)

    const badVersion = verifyClientHandshake(fakeRequest("GET", { "sec-websocket-version": "8" }))
    expect(badVersion.status).toBe(426)
    const badMethod = verifyClientHandshake(fakeRequest("POST"))
    expect(badMethod.ok).toBe(false)
    expect(buildHandshakeResponse(result)).toContain("Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo=")
  })

  test("parses extensions and response heads", () => {
    const extensions = parseExtensions("permessage-deflate; client_max_window_bits=15, foo")
    expect(extensions.has("permessage-deflate")).toBe(true)
    expect(extensions.get("permessage-deflate")?.get("client_max_window_bits")).toBe("15")
    const { statusCode, headers } = parseResponseHead("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\n\r\n")
    expect(statusCode).toBe(101)
    expect(headers.upgrade).toBe("websocket")
    expect(verifyServerResponse(200, {}, "key").ok).toBe(false)
  })
})

describe("client/server", () => {
  test("echoes text and binary messages", async () => {
    const { server, url } = await startServer()
    server.on("connection", (ws) => {
      ws.on("message", (data: Buffer | string) => ws.send(data))
    })
    const client = connectClient(url)
    await once(client, "open")
    expect(client.readyState).toBe(WebSocket.OPEN)

    const textMessage = once<[string, boolean]>(client, "message")
    client.send("hello")
    expect(await textMessage).toEqual(["hello", false])

    const binaryMessage = once<[Buffer, boolean]>(client, "message")
    client.send(Buffer.from([1, 2, 3]))
    const [data, isBinary] = await binaryMessage
    expect(isBinary).toBe(true)
    expect([...(data as Buffer)]).toEqual([1, 2, 3])
  })

  test("supports ping/pong", async () => {
    const { url } = await startServer()
    const client = connectClient(url)
    await once(client, "open")
    const pong = once<[Buffer]>(client, "pong")
    client.ping("probe")
    const [payload] = await pong
    expect(payload.toString()).toBe("probe")
  })

  test("reassembles fragmented messages", async () => {
    const { server, url } = await startServer()
    server.on("connection", (ws) => {
      ws.on("message", (data: Buffer | string, isBinary: boolean) => ws.send(`len=${String(data).length}`))
    })
    const client = connectClient(url, { fragmentSize: 10 })
    await once(client, "open")
    const reply = once<[string]>(client, "message")
    client.send("x".repeat(95))
    expect((await reply)[0]).toBe("len=95")
  })

  test("closes with code and reason", async () => {
    const { server, url } = await startServer()
    let serverClose: { code: number; reason: string } | null = null
    server.on("connection", (ws) => {
      ws.on("close", (code: number, reason: Buffer) => {
        serverClose = { code, reason: reason.toString() }
      })
    })
    const client = connectClient(url)
    await once(client, "open")
    const closed = once<[number, Buffer]>(client, "close")
    client.close(4001, "done")
    const [code, reason] = await closed
    expect(code).toBe(4001)
    expect(reason.toString()).toBe("done")
    await Bun.sleep(20)
    expect(serverClose as unknown as { code: number; reason: string }).toEqual({ code: 4001, reason: "done" })
  })

  test("enforces maxPayload by closing with 1009", async () => {
    const { url } = await startServer({ maxPayload: 16 })
    const client = connectClient(url)
    await once(client, "open")
    const closed = once<[number]>(client, "close")
    client.send("y".repeat(64))
    const [code] = await closed
    expect(code).toBe(CloseCodes.MESSAGE_TOO_BIG)
  })

  test("negotiates subprotocols", async () => {
    const { server, url } = await startServer({ protocols: ["chat"] })
    server.on("connection", (ws) => ws.send(ws.protocol))
    const client = new WebSocket(url, ["chat", "other"])
    sockets.push(client)
    const message = once<[string]>(client, "message")
    await once(client, "open")
    expect(client.protocol).toBe("chat")
    expect((await message)[0]).toBe("chat")
  })

  test("supports permessage-deflate", async () => {
    const { server, url } = await startServer({ perMessageDeflate: true })
    server.on("connection", (ws) => {
      ws.on("message", (data: Buffer | string) => ws.send(data))
    })
    const client = connectClient(url, { perMessageDeflate: true })
    await once(client, "open")
    expect(client.extensions).toContain("permessage-deflate")
    const message = once<[string]>(client, "message")
    client.send("compress me ".repeat(50))
    expect((await message)[0]).toBe("compress me ".repeat(50))
  })

  test("tracks clients and broadcasts", async () => {
    const { server, url } = await startServer()
    const clients = [connectClient(url), connectClient(url)]
    await Promise.all(clients.map((client) => once(client, "open")))
    await Bun.sleep(20)
    expect(server.clients.size).toBe(2)
    const messages = clients.map((client) => once<[string]>(client, "message"))
    expect(server.broadcast("all")).toBe(2)
    expect((await Promise.all(messages)).map(([message]) => message)).toEqual(["all", "all"])
  })

  test("rejects invalid upgrade requests", async () => {
    const { server } = await startServer()
    const address = server.address() as { port: number }
    const response = await new Promise<string>((resolve) => {
      const socket = connect(address.port, "127.0.0.1", () => {
        socket.write(
          "GET / HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 8\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n",
        )
      })
      let data = ""
      socket.on("data", (chunk) => (data += chunk.toString()))
      socket.on("close", () => resolve(data))
      setTimeout(() => {
        socket.destroy()
        resolve(data)
      }, 500)
    })
    expect(response).toContain("426")
  })

  test("reports connection failures", async () => {
    const client = new WebSocket("ws://127.0.0.1:1", undefined, { handshakeTimeout: 500 })
    sockets.push(client)
    const error = await once<[Error]>(client, "error")
    expect(error[0]).toBeInstanceOf(Error)
  })
})
