// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterEach, describe, expect, test } from 'bun:test'
import { EventEmitter } from 'node:events'
import { connect, type Socket } from 'node:net'
import {
  CLOSE_CODE,
  OPCODE,
  WebSocket,
  WebSocketError,
  WebSocketServer,
  acceptKey,
  decodeClosePayload,
  decodeFrame,
  deflateMessage,
  encodeClosePayload,
  encodeFrame,
  inflateMessage,
  isValidCloseCode,
  isValidUtf8,
  parseProtocols,
  randomMaskKey,
  unmask,
  type ClientOptions,
  type ServerOptions,
} from '../src/index.ts'

const cleanups: Array<() => void | Promise<void>> = []
afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()!()
})

async function startServer(options: ServerOptions = {}): Promise<WebSocketServer> {
  const server = new WebSocketServer({ port: 0, heartbeatInterval: 0, ...options })
  cleanups.push(() => new Promise<void>((resolve) => server.close(() => resolve())))
  await new Promise<void>((resolve) => server.on('listening', () => resolve()))
  return server
}

function client(server: WebSocketServer, path = '/', options: ClientOptions = {}): WebSocket {
  const address = server.address()!
  const socket = WebSocket.createClient(`ws://127.0.0.1:${address.port}${path}`, options)
  cleanups.push(() => socket.terminate())
  return socket
}

function once<T>(emitter: WebSocket | WebSocketServer, event: string): Promise<T> {
  return new Promise((resolve) => (emitter as EventEmitter).once(event, resolve as never))
}

function onConnection(server: WebSocketServer, handler: (socket: WebSocket) => void): void {
  server.on('connection', handler as never)
}

describe('frame codec', () => {
  test('round-trips small, medium and large payloads', () => {
    for (const size of [0, 5, 125, 126, 65535, 65536, 200_000]) {
      const payload = Buffer.alloc(size, 0x61)
      const frame = encodeFrame(payload, { opcode: OPCODE.binary })
      const decoded = decodeFrame(frame)!
      expect(decoded.header.payloadLength).toBe(size)
      expect(decoded.header.fin).toBe(true)
      expect(decoded.payload.equals(payload)).toBe(true)
      expect(decoded.consumed).toBe(frame.length)
    }
  })

  test('masks and unmasks payloads', () => {
    const payload = Buffer.from('secret payload')
    const key = Buffer.from([1, 2, 3, 4])
    const frame = encodeFrame(payload, { opcode: OPCODE.text, mask: true, maskKey: key })
    const decoded = decodeFrame(frame)!
    expect(decoded.header.masked).toBe(true)
    expect(decoded.payload.toString()).toBe('secret payload')
    const copy = Buffer.from(payload)
    expect(unmask(copy, key).toString()).not.toBe('secret payload')
    expect(unmask(copy, key).toString()).toBe('secret payload')
  })

  test('returns undefined for partial frames', () => {
    const frame = encodeFrame(Buffer.from('hello world'), { opcode: OPCODE.text })
    for (let i = 0; i < frame.length; i++) expect(decodeFrame(frame.subarray(0, i))).toBeUndefined()
    expect(decodeFrame(frame)!.payload.toString()).toBe('hello world')
  })

  test('rejects reserved bits and unknown opcodes', () => {
    expect(() => decodeFrame(Buffer.from([0xf2, 0x00]))).toThrow('reserved bits')
    expect(() => decodeFrame(Buffer.from([0x83, 0x00]))).toThrow('unknown opcode')
  })

  test('requires masking when asked', () => {
    const frame = encodeFrame(Buffer.from('x'), { opcode: OPCODE.text })
    expect(() => decodeFrame(frame, { requireMask: true })).toThrow('must be masked')
  })

  test('random mask keys are four bytes', () => {
    expect(randomMaskKey().length).toBe(4)
  })
})

describe('close payloads', () => {
  test('encodes and decodes code with reason', () => {
    const payload = encodeClosePayload(4001, 'bye')
    expect(decodeClosePayload(payload)).toEqual({ code: 4001, reason: 'bye' })
  })

  test('empty payload means no status', () => {
    expect(decodeClosePayload(Buffer.alloc(0))).toEqual({ code: CLOSE_CODE.noStatus, reason: '' })
  })

  test('validates codes and reason length', () => {
    expect(isValidCloseCode(1000)).toBe(true)
    expect(isValidCloseCode(1005)).toBe(false)
    expect(isValidCloseCode(999)).toBe(false)
    expect(isValidCloseCode(3000)).toBe(true)
    expect(isValidCloseCode(5000)).toBe(false)
    expect(() => encodeClosePayload(1006)).toThrow(RangeError)
    expect(() => encodeClosePayload(1000, 'x'.repeat(124))).toThrow('<= 123')
    expect(() => decodeClosePayload(Buffer.from([0x03]))).toThrow('>= 2 bytes')
  })
})

describe('utf8 validation', () => {
  test('accepts valid and rejects invalid sequences', () => {
    expect(isValidUtf8(Buffer.from('héllo ✓'))).toBe(true)
    expect(isValidUtf8(Buffer.from([0xc3]))).toBe(false)
    expect(isValidUtf8(Buffer.from([0xff, 0xfe]))).toBe(false)
  })
})

describe('permessage-deflate codec', () => {
  test('compresses and restores payloads', () => {
    const input = Buffer.from('a'.repeat(4096))
    const compressed = deflateMessage(input)
    expect(compressed.length).toBeLessThan(input.length)
    expect(inflateMessage(compressed).equals(input)).toBe(true)
  })

  test('round-trips empty payloads', () => {
    expect(inflateMessage(Buffer.alloc(0)).length).toBe(0)
  })

  test('skips compression under the threshold', () => {
    const input = Buffer.from('tiny')
    expect(deflateMessage(input, { threshold: 10 }).equals(input)).toBe(true)
  })
})

describe('handshake helpers', () => {
  test('computes the RFC 6455 accept key', () => {
    expect(acceptKey('dGhlIHNhbXBsZSBub25jZQ==')).toBe('s3pPLMBiTxaQ9kYGzzhZRbK+xOo=')
  })

  test('parses protocol headers', () => {
    expect(parseProtocols('chat, superchat')).toEqual(['chat', 'superchat'])
    expect(parseProtocols(['a', 'b'])).toEqual(['a', 'b'])
    expect(parseProtocols(undefined)).toEqual([])
  })
})

describe('client and server', () => {
  test('echoes text messages and records metrics', async () => {
    const server = await startServer()
    onConnection(server, (socket) =>
      socket.on('message', (data, isBinary) => socket.send(isBinary ? data : data.toString().toUpperCase())),
    )

    const socket = client(server)
    await once(socket, 'open')
    expect(socket.readyState).toBe(WebSocket.OPEN)
    const reply = new Promise<string>((resolve) => socket.on('message', (data) => resolve(data.toString())))
    socket.send('hello')
    expect(await reply).toBe('HELLO')
    expect(socket.metrics.messagesSent).toBe(1)
    expect(socket.metrics.messagesReceived).toBe(1)
    expect(socket.metrics.bytesSent).toBeGreaterThan(0)
  })

  test('echoes binary payloads', async () => {
    const server = await startServer()
    onConnection(server, (socket) => socket.on('message', (data) => socket.send(data)))
    const socket = client(server)
    await once(socket, 'open')
    const reply = new Promise<Buffer>((resolve) => socket.on('message', (data) => resolve(Buffer.from(data))))
    socket.send(new Uint8Array([1, 2, 3, 250]))
    expect([...(await reply)]).toEqual([1, 2, 3, 250])
  })

  test('negotiates a subprotocol', async () => {
    const server = await startServer({ handleProtocols: (protocols) => protocols.find((p) => p === 'chat') })
    const socket = client(server, '/', { protocols: ['other', 'chat'] })
    await once(socket, 'open')
    expect(socket.protocol).toBe('chat')
  })

  test('rejects a connection with an unmatched path', async () => {
    const server = await startServer({ path: '/socket' })
    const socket = client(server, '/wrong')
    const error = await once<Error>(socket, 'error')
    expect(error).toBeInstanceOf(WebSocketError)
    expect(socket.readyState).toBe(WebSocket.CLOSED)
  })

  test('verifyClient can reject with 401', async () => {
    const server = await startServer({ verifyClient: () => false })
    const socket = client(server)
    const error = await once<Error>(socket, 'error')
    expect(error.message).toContain('401')
  })

  test('verifyClient can accept asynchronously', async () => {
    const server = await startServer({ verifyClient: async (info) => info.req.url === '/ok' })
    const socket = client(server, '/ok')
    await once(socket, 'open')
    expect(socket.readyState).toBe(WebSocket.OPEN)
  })

  test('performs the close handshake with code and reason', async () => {
    const server = await startServer()
    const serverClosed = new Promise<[number, string]>((resolve) =>
      onConnection(server, (socket) => socket.on('close', (code, reason) => resolve([code, reason]))),
    )
    const socket = client(server)
    await once(socket, 'open')
    const clientClosed = new Promise<[number, string]>((resolve) => socket.on('close', (code, reason) => resolve([code, reason])))
    socket.close(4000, 'done')
    expect(await clientClosed).toEqual([4000, 'done'])
    expect(await serverClosed).toEqual([4000, 'done'])
    expect(socket.readyState).toBe(WebSocket.CLOSED)
  })

  test('answers pings with pongs', async () => {
    const server = await startServer()
    let pongSeen: Buffer | undefined
    onConnection(server, (socket) => socket.on('pong', (data) => (pongSeen = data)))
    const socket = client(server)
    await once(socket, 'open')
    const pong = new Promise<Buffer>((resolve) => socket.on('pong', (data) => resolve(data)))
    socket.ping('hb')
    expect((await pong).toString()).toBe('hb')
    expect(socket.metrics.pingsSent).toBe(1)
    expect(socket.metrics.pongsReceived).toBe(1)
    expect(pongSeen).toBeUndefined()
  })

  test('broadcasts to all connected clients', async () => {
    const server = await startServer()
    const sockets = [client(server), client(server)]
    await Promise.all(sockets.map((socket) => once(socket, 'open')))
    const received = sockets.map(
      (socket) => new Promise<string>((resolve) => socket.on('message', (data) => resolve(data.toString()))),
    )
    expect(server.broadcast('all')).toBe(2)
    expect(await Promise.all(received)).toEqual(['all', 'all'])
    expect(server.clients.size).toBe(2)
  })

  test('compresses large messages when permessage-deflate is negotiated', async () => {
    const server = await startServer({ perMessageDeflate: { threshold: 64 } })
    onConnection(server, (socket) => socket.on('message', (data) => socket.send(data)))
    const socket = client(server, '/', { perMessageDeflate: { threshold: 64 } })
    await once(socket, 'open')
    expect(socket.extensions).toContain('permessage-deflate')
    const reply = new Promise<Buffer>((resolve) => socket.on('message', (data) => resolve(Buffer.from(data))))
    const payload = 'z'.repeat(8192)
    socket.send(payload)
    expect((await reply).toString()).toBe(payload)
    expect(socket.metrics.compressedMessages).toBeGreaterThan(0)
  })

  test('fragmented messages are reassembled', async () => {
    const server = await startServer()
    const message = new Promise<string>((resolve) =>
      onConnection(server, (socket) => socket.on('message', (data) => resolve(data.toString()))),
    )
    const raw = await rawConnect(server.address()!.port, '/')
    cleanups.push(() => {
      raw.destroy()
    })
    raw.write(encodeFrame(Buffer.from('frag'), { opcode: OPCODE.text, fin: false, mask: true }))
    raw.write(encodeFrame(Buffer.from('mented'), { opcode: OPCODE.continuation, fin: true, mask: true }))
    expect(await message).toBe('fragmented')
  })

  test('closes with 1009 when maxPayload is exceeded', async () => {
    const server = await startServer({ maxPayload: 8 })
    const closed = new Promise<number>((resolve) =>
      onConnection(server, (socket) => socket.on('close', (code) => resolve(code))),
    )
    const raw = await rawConnect(server.address()!.port, '/')
    cleanups.push(() => {
      raw.destroy()
    })
    raw.write(encodeFrame(Buffer.from('x'.repeat(32)), { opcode: OPCODE.text, mask: true }))
    expect(await closed).toBe(CLOSE_CODE.messageTooBig)
  })

  test('closes with 1007 on invalid utf8 text', async () => {
    const server = await startServer()
    const closed = new Promise<number>((resolve) =>
      onConnection(server, (socket) => socket.on('close', (code) => resolve(code))),
    )
    const raw = await rawConnect(server.address()!.port, '/')
    cleanups.push(() => {
      raw.destroy()
    })
    raw.write(encodeFrame(Buffer.from([0xff, 0xfe]), { opcode: OPCODE.text, mask: true }))
    expect(await closed).toBe(CLOSE_CODE.invalidPayload)
  })

  test('rejects unmasked client frames with 1002', async () => {
    const server = await startServer()
    const closed = new Promise<number>((resolve) =>
      onConnection(server, (socket) => socket.on('close', (code) => resolve(code))),
    )
    const raw = await rawConnect(server.address()!.port, '/')
    cleanups.push(() => {
      raw.destroy()
    })
    raw.write(encodeFrame(Buffer.from('oops'), { opcode: OPCODE.text, mask: false }))
    expect(await closed).toBe(CLOSE_CODE.protocolError)
  })

  test('rejects a continuation frame without a start frame', async () => {
    const server = await startServer()
    const closed = new Promise<number>((resolve) =>
      onConnection(server, (socket) => socket.on('close', (code) => resolve(code))),
    )
    const raw = await rawConnect(server.address()!.port, '/')
    cleanups.push(() => {
      raw.destroy()
    })
    raw.write(encodeFrame(Buffer.from('x'), { opcode: OPCODE.continuation, mask: true }))
    expect(await closed).toBe(CLOSE_CODE.protocolError)
  })

  test('rejects fragmented control frames', async () => {
    const server = await startServer()
    const closed = new Promise<number>((resolve) =>
      onConnection(server, (socket) => socket.on('close', (code) => resolve(code))),
    )
    const raw = await rawConnect(server.address()!.port, '/')
    cleanups.push(() => {
      raw.destroy()
    })
    raw.write(encodeFrame(Buffer.from('x'), { opcode: OPCODE.ping, fin: false, mask: true }))
    expect(await closed).toBe(CLOSE_CODE.protocolError)
  })

  test('terminate drops the connection immediately', async () => {
    const server = await startServer()
    const socket = client(server)
    await once(socket, 'open')
    socket.terminate()
    expect(socket.readyState).toBe(WebSocket.CLOSED)
  })

  test('send after close reports an error through the callback', async () => {
    const server = await startServer()
    const socket = client(server)
    await once(socket, 'open')
    socket.close()
    await once(socket, 'close')
    const error = await new Promise<Error | undefined>((resolve) => socket.send('late', resolve))
    expect(error).toBeInstanceOf(WebSocketError)
  })

  test('connect failure surfaces as an error event', async () => {
    const socket = WebSocket.createClient('ws://127.0.0.1:1')
    const error = await once<Error>(socket, 'error')
    expect(error).toBeDefined()
    expect(socket.readyState).toBe(WebSocket.CLOSED)
  })

  test('invalid scheme is rejected synchronously', () => {
    expect(() => WebSocket.createClient('http://example.com')).toThrow('unsupported protocol')
  })

  test('heartbeat terminates unresponsive clients', async () => {
    const server = new WebSocketServer({ port: 0, heartbeatInterval: 20 })
    cleanups.push(() => new Promise<void>((resolve) => server.close(() => resolve())))
    await once(server, 'listening')
    const socket = WebSocket.createClient(`ws://127.0.0.1:${server.address()!.port}`)
    cleanups.push(() => socket.terminate())
    await once(socket, 'open')
    // Suppress the automatic pong so the client looks dead to the heartbeat.
    socket.pong = () => {}
    await once(socket, 'close')
    expect(server.clients.size).toBe(0)
  })
})

/** Perform a raw HTTP upgrade so tests can send hand-crafted frames. */
async function rawConnect(port: number, path: string): Promise<Socket> {
  const socket = connect({ port, host: '127.0.0.1' })
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', () => resolve())
    socket.once('error', reject)
  })
  socket.write(
    [
      `GET ${path} HTTP/1.1`,
      `Host: 127.0.0.1:${port}`,
      'Connection: Upgrade',
      'Upgrade: websocket',
      'Sec-WebSocket-Version: 13',
      'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==',
      '',
      '',
    ].join('\r\n'),
  )
  await new Promise<void>((resolve) => {
    let buffered = ''
    const onData = (chunk: Buffer) => {
      buffered += chunk.toString('latin1')
      if (buffered.includes('\r\n\r\n')) {
        socket.off('data', onData)
        resolve()
      }
    }
    socket.on('data', onData)
  })
  return socket
}
