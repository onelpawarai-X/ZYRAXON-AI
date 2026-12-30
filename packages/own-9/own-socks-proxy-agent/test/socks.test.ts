// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { createServer as createHttpServer, type Server } from 'node:http'
import { createServer, connect, type Server as NetServer, type Socket } from 'node:net'
import {
  buildAuth,
  buildConnect,
  buildConnect4,
  buildGreeting,
  createSocksAgent,
  encodeSocks5Address,
  parseSocksProxy,
  socksConnect,
  SocksError,
  SocksProxyAgent,
} from '../src/index.ts'

interface SocksServerOptions {
  requireAuth?: boolean
  replyCode?: number
  version?: 4 | 5
}

/** Minimal but real SOCKS5/4 proxy used to exercise the client end to end. */
function startSocksProxy(options: SocksServerOptions = {}) {
  const connections: Socket[] = []
  const requested: string[] = []
  const server: NetServer = createServer((client) => {
    connections.push(client)
    client.on('error', () => {})
    let stage: 'greeting' | 'auth' | 'request' = 'greeting'
    let buffer = Buffer.alloc(0)

    const onData = (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk])
      if (options.version === 4) {
        if (buffer.length < 9) return
        const port = buffer.readUInt16BE(2)
        let offset = 8
        while (buffer[offset] !== 0) offset++
        offset++
        let host = `${buffer[4]}.${buffer[5]}.${buffer[6]}.${buffer[7]}`
        if (buffer[4] === 0 && buffer[5] === 0 && buffer[6] === 0 && buffer[7] !== 0) {
          const end = buffer.indexOf(0, offset)
          host = buffer.subarray(offset, end).toString('utf8')
          offset = end + 1
        }
        requested.push(`${host}:${port}`)
        client.off('data', onData)
        const upstream = connect(port, host, () => {
          client.write(Buffer.from([0x00, 0x5a, 0, 0, 0, 0, 0, 0]))
          upstream.pipe(client)
          client.pipe(upstream)
        })
        upstream.on('error', () => client.destroy())
        connections.push(upstream)
        return
      }

      if (stage === 'greeting') {
        if (buffer.length < 2) return
        const methods = buffer.subarray(2, 2 + buffer[1]!)
        buffer = buffer.subarray(2 + buffer[1]!)
        if (options.requireAuth) {
          if (!methods.includes(0x02)) {
            client.end(Buffer.from([0x05, 0xff]))
            return
          }
          stage = 'auth'
          client.write(Buffer.from([0x05, 0x02]))
          return
        }
        stage = 'request'
        client.write(Buffer.from([0x05, 0x00]))
        return
      }

      if (stage === 'auth') {
        if (buffer.length < 2) return
        const userLength = buffer[1]!
        const user = buffer.subarray(2, 2 + userLength).toString()
        const passLength = buffer[2 + userLength]!
        const pass = buffer.subarray(3 + userLength, 3 + userLength + passLength).toString()
        buffer = buffer.subarray(3 + userLength + passLength)
        const ok = user === 'user' && pass === 'secret'
        client.write(Buffer.from([0x01, ok ? 0x00 : 0x01]))
        if (!ok) {
          client.end()
          return
        }
        stage = 'request'
        return
      }

      if (buffer.length < 5) return
      const addressType = buffer[3]
      let host: string
      let offset: number
      if (addressType === 0x01) {
        host = `${buffer[4]}.${buffer[5]}.${buffer[6]}.${buffer[7]}`
        offset = 8
      } else if (addressType === 0x03) {
        const length = buffer[4]!
        host = buffer.subarray(5, 5 + length).toString('utf8')
        offset = 5 + length
      } else if (addressType === 0x04) {
        const groups: string[] = []
        for (let index = 0; index < 8; index++) groups.push(buffer.readUInt16BE(4 + index * 2).toString(16))
        host = groups.join(':')
        offset = 20
      } else {
        client.end(Buffer.from([0x05, 0x08, 0, 1, 0, 0, 0, 0, 0, 0]))
        return
      }
      const port = buffer.readUInt16BE(offset)
      requested.push(`${host}:${port}`)
      client.off('data', onData)

      if (options.replyCode) {
        client.end(Buffer.from([0x05, options.replyCode, 0, 1, 0, 0, 0, 0, 0, 0]))
        return
      }
      const upstream = connect(port, host, () => {
        client.write(Buffer.from([0x05, 0x00, 0, 1, 127, 0, 0, 1, 0, 0]))
        upstream.pipe(client)
        client.pipe(upstream)
      })
      upstream.on('error', () => {
        client.end(Buffer.from([0x05, 0x05, 0, 1, 0, 0, 0, 0, 0, 0]))
      })
      connections.push(upstream)
    }

    client.on('data', onData)
  })

  return {
    server,
    requested,
    connections,
    async listen(): Promise<number> {
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
      return (server.address() as { port: number }).port
    },
    async close() {
      for (const connection of connections) connection.destroy()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}

let target: Server
let targetPort = 0
let proxy: ReturnType<typeof startSocksProxy>
let proxyPort = 0
let authProxy: ReturnType<typeof startSocksProxy>
let authPort = 0

beforeAll(async () => {
  target = createHttpServer((request, response) => {
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ path: request.url, via: 'socks-target' }))
  })
  await new Promise<void>((resolve) => target.listen(0, '127.0.0.1', resolve))
  targetPort = (target.address() as { port: number }).port

  proxy = startSocksProxy()
  proxyPort = await proxy.listen()
  authProxy = startSocksProxy({ requireAuth: true })
  authPort = await authProxy.listen()
})

afterAll(async () => {
  await proxy.close()
  await authProxy.close()
  await new Promise<void>((resolve) => target.close(() => resolve()))
})

describe('parsing and encoding', () => {
  test('parses proxy URLs', () => {
    expect(parseSocksProxy('socks5://user:pass@proxy.local:1080')).toEqual({
      version: 5,
      host: 'proxy.local',
      port: 1080,
      auth: { username: 'user', password: 'pass' },
    })
    expect(parseSocksProxy('socks4://proxy.local').version).toBe(4)
    expect(parseSocksProxy('proxy.local').port).toBe(1080)
  })

  test('encodes IPv4, IPv6 and hostname addresses', () => {
    expect(encodeSocks5Address({ host: '10.0.0.1', port: 80 }).type).toBe(0x01)
    expect(encodeSocks5Address({ host: '::1', port: 80 }).type).toBe(0x04)
    const domain = encodeSocks5Address({ host: 'example.com', port: 80 })
    expect(domain.type).toBe(0x03)
    expect(domain.buffer[0]).toBe('example.com'.length)
  })

  test('builds greeting, auth and connect packets', () => {
    expect([...buildGreeting()]).toEqual([0x05, 0x01, 0x00])
    expect([...buildGreeting({ username: 'u', password: 'p' })]).toEqual([0x05, 0x02, 0x00, 0x02])
    expect([...buildAuth({ username: 'u', password: 'p' })]).toEqual([0x01, 1, 0x75, 1, 0x70])
    const connect = buildConnect({ host: '127.0.0.1', port: 443 })
    expect([...connect.subarray(0, 4)]).toEqual([0x05, 0x01, 0x00, 0x01])
    expect(connect.readUInt16BE(8)).toBe(443)
  })

  test('builds SOCKS4 and 4a packets', () => {
    const v4 = buildConnect4({ host: '1.2.3.4', port: 80 })
    expect(v4.readUInt16BE(2)).toBe(80)
    expect([...v4.subarray(4, 8)]).toEqual([1, 2, 3, 4])
    const v4a = buildConnect4({ host: 'example.com', port: 80 })
    expect(v4a.includes(Buffer.from('example.com\0'))).toBe(true)
  })

  test('rejects oversized credentials', () => {
    expect(() => buildAuth({ username: 'x'.repeat(300), password: 'p' })).toThrow(SocksError)
  })
})

describe('SOCKS5 tunnelling', () => {
  test('connects through a SOCKS5 proxy', async () => {
    const events: string[] = []
    const tunnel = await socksConnect(
      { host: '127.0.0.1', port: targetPort },
      { proxy: `socks5://127.0.0.1:${proxyPort}`, onEvent: (event) => events.push(event.type) },
    )
    expect(tunnel.version).toBe(5)
    expect(events).toEqual(['connect', 'handshake'])
    tunnel.socket.destroy()
  })

  test('authenticates with username and password', async () => {
    const tunnel = await socksConnect(
      { host: '127.0.0.1', port: targetPort },
      { proxy: `socks5://user:secret@127.0.0.1:${authPort}` },
    )
    expect(tunnel.socket).toBeDefined()
    tunnel.socket.destroy()
  })

  test('wrong credentials are rejected', async () => {
    await expect(
      socksConnect({ host: '127.0.0.1', port: targetPort }, { proxy: `socks5://user:nope@127.0.0.1:${authPort}` }),
    ).rejects.toThrow(/authentication failed/)
  })

  test('missing credentials are rejected', async () => {
    await expect(socksConnect({ host: '127.0.0.1', port: targetPort }, { proxy: `socks5://127.0.0.1:${authPort}` })).rejects.toThrow(/no acceptable authentication method|requires authentication/)
  })

  test('reply codes are surfaced', async () => {
    const refusing = startSocksProxy({ replyCode: 0x05 })
    const port = await refusing.listen()
    try {
      await expect(socksConnect({ host: '127.0.0.1', port: 80 }, { proxy: `socks5://127.0.0.1:${port}` })).rejects.toThrow(
        /connection refused/,
      )
    } finally {
      await refusing.close()
    }
  })

  test('timeouts are reported', async () => {
    const silent = createServer((client) => {
      client.on('data', () => {})
    })
    const held: Socket[] = []
    silent.on('connection', (socket) => held.push(socket))
    await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve))
    const port = (silent.address() as { port: number }).port
    try {
      await expect(socksConnect({ host: '127.0.0.1', port: 80 }, { proxy: `socks5://127.0.0.1:${port}`, timeout: 50 })).rejects.toThrow(
        /timeout/,
      )
    } finally {
      for (const socket of held) socket.destroy()
      await new Promise<void>((resolve) => silent.close(() => resolve()))
    }
  })
})

describe('SOCKS4 tunnelling', () => {
  test('connects through a SOCKS4 proxy', async () => {
    const v4 = startSocksProxy({ version: 4 })
    const port = await v4.listen()
    try {
      const tunnel = await socksConnect({ host: '127.0.0.1', port: targetPort }, { proxy: `socks4://127.0.0.1:${port}` })
      expect(tunnel.version).toBe(4)
      expect(v4.requested[0]).toBe(`127.0.0.1:${targetPort}`)
      tunnel.socket.destroy()
    } finally {
      await v4.close()
    }
  })
})

describe('SocksProxyAgent', () => {
  test('performs an HTTP request through SOCKS', async () => {
    const agent = new SocksProxyAgent({ proxy: `socks5://127.0.0.1:${proxyPort}` })
    const response = await agent.request({ host: '127.0.0.1', port: targetPort, path: '/via-socks' })
    expect(response.statusCode).toBe(200)
    expect(JSON.parse(response.body)).toEqual({ path: '/via-socks', via: 'socks-target' })
    expect(agent.metrics.tunnels).toBe(1)
    agent.destroy()
  })

  test('tracks failures', async () => {
    const agent = new SocksProxyAgent({ proxy: 'socks5://127.0.0.1:1', timeout: 50 })
    await expect(agent.connect({ host: '127.0.0.1', port: 80 })).rejects.toThrow()
    expect(agent.metrics.failures).toBe(1)
    agent.destroy()
  })

  test('createConnection drives the callback API', async () => {
    const agent = new SocksProxyAgent({ proxy: `socks5://127.0.0.1:${proxyPort}` })
    const socket = await new Promise<Socket>((resolve, reject) => {
      agent.createConnection({ host: '127.0.0.1', port: targetPort }, (error, stream) => {
        if (error) reject(error)
        else resolve(stream as unknown as Socket)
      })
    })
    expect(socket.destroyed).toBe(false)
    socket.destroy()
    agent.destroy()
  })

  test('fromEnv only accepts socks proxies', () => {
    expect(SocksProxyAgent.fromEnv({})).toBeUndefined()
    expect(SocksProxyAgent.fromEnv({ all_proxy: 'http://proxy:1' })).toBeUndefined()
    const agent = SocksProxyAgent.fromEnv({ all_proxy: 'socks5://127.0.0.1:1080' })
    expect(agent?.proxy.port).toBe(1080)
    agent?.destroy()
  })

  test('createSocksAgent parses details', () => {
    const agent = createSocksAgent('socks5://user:pw@host:9050')
    expect(agent.proxy).toMatchObject({ host: 'host', port: 9050, version: 5 })
    agent.destroy()
  })
})
