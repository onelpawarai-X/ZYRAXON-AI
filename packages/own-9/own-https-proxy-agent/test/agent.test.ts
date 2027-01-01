// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { createServer as createHttpServer, type Server } from 'node:http'
import { createServer, connect, type Server as NetServer, type Socket } from 'node:net'
import { buildConnectRequest, connectThroughProxy, createProxyAgent, HttpsProxyAgent, ProxyError } from '../src/index.ts'

let target: Server
let targetPort = 0
let proxy: NetServer
let proxyPort = 0
const proxyLog: string[] = []
const sockets: Socket[] = []

beforeAll(async () => {
  target = createHttpServer((request, response) => {
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ path: request.url, via: 'target' }))
  })
  await new Promise<void>((resolve) => target.listen(0, '127.0.0.1', resolve))
  targetPort = (target.address() as { port: number }).port

  proxy = createServer((client) => {
    sockets.push(client)
    let buffer = ''
    const onData = (chunk: Buffer) => {
      buffer += chunk.toString('latin1')
      if (!buffer.includes('\r\n\r\n')) return
      client.off('data', onData)
      const [requestLine] = buffer.split('\r\n')
      proxyLog.push(requestLine!)
      const [method, authority] = requestLine!.split(' ')
      if (method !== 'CONNECT') {
        client.end('HTTP/1.1 405 Method Not Allowed\r\n\r\n')
        return
      }
      const [host, port] = authority!.split(':')
      const upstream = connect(Number(port), host!, () => {
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
        upstream.pipe(client)
        client.pipe(upstream)
      })
      sockets.push(upstream)
      upstream.on('error', () => client.destroy())
    }
    client.on('data', onData)
    client.on('error', () => {})
  })
  await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve))
  proxyPort = (proxy.address() as { port: number }).port
})

afterAll(async () => {
  for (const socket of sockets) socket.destroy()
  await new Promise<void>((resolve) => proxy.close(() => resolve()))
  await new Promise<void>((resolve) => target.close(() => resolve()))
})

describe('CONNECT request', () => {
  test('formats the request line and auth header', () => {
    const request = buildConnectRequest({ host: 'example.com', port: 443 }, { proxy: 'http://user:pass@proxy:3128' })
    expect(request.startsWith('CONNECT example.com:443 HTTP/1.1\r\n')).toBe(true)
    expect(request).toContain('Host: example.com:443')
    expect(request).toContain(`Proxy-Authorization: Basic ${Buffer.from('user:pass').toString('base64')}`)
    expect(request.endsWith('\r\n\r\n')).toBe(true)
  })

  test('brackets IPv6 targets and adds custom headers', () => {
    const request = buildConnectRequest({ host: '::1', port: 8080 }, { proxy: 'proxy:3128', headers: { 'X-Trace': '1' } })
    expect(request).toContain('CONNECT [::1]:8080 HTTP/1.1')
    expect(request).toContain('X-Trace: 1')
  })
})

describe('tunnelling', () => {
  test('opens a tunnel through a real proxy', async () => {
    const events: string[] = []
    const tunnel = await connectThroughProxy(
      { host: '127.0.0.1', port: targetPort },
      { proxy: `http://127.0.0.1:${proxyPort}`, onEvent: (event) => events.push(event.type) },
    )
    expect(tunnel.statusCode).toBe(200)
    expect(events).toEqual(['connect', 'tunnel'])
    tunnel.socket.destroy()
  })

  test('reports proxy errors with the status code', async () => {
    const rejecting = createServer((client) => {
      client.on('data', () => {
        client.end('HTTP/1.1 407 Proxy Authentication Required\r\n\r\n')
      })
    })
    await new Promise<void>((resolve) => rejecting.listen(0, '127.0.0.1', resolve))
    const port = (rejecting.address() as { port: number }).port
    try {
      await expect(connectThroughProxy({ host: '127.0.0.1', port: 80 }, { proxy: `http://127.0.0.1:${port}` })).rejects.toThrow(
        ProxyError,
      )
    } finally {
      (rejecting as unknown as { closeAllConnections?: () => void }).closeAllConnections?.()
      await new Promise<void>((resolve) => rejecting.close(() => resolve()))
    }
  })

  test('times out unresponsive proxies', async () => {
    const held: Socket[] = []
    const silent = createServer((client) => {
      held.push(client)
      client.on('data', () => {})
    })
    await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve))
    const port = (silent.address() as { port: number }).port
    try {
      await expect(
        connectThroughProxy({ host: '127.0.0.1', port: 80 }, { proxy: `http://127.0.0.1:${port}`, timeout: 50 }),
      ).rejects.toThrow(/timeout/)
    } finally {
      for (const socket of held) socket.destroy()
      await new Promise<void>((resolve) => silent.close(() => resolve()))
    }
  })

  test('invalid proxy responses are rejected', async () => {
    const bogus = createServer((client) => {
      client.on('data', () => client.end('NOT HTTP\r\n\r\n'))
    })
    await new Promise<void>((resolve) => bogus.listen(0, '127.0.0.1', resolve))
    const port = (bogus.address() as { port: number }).port
    try {
      await expect(connectThroughProxy({ host: '127.0.0.1', port: 80 }, { proxy: `http://127.0.0.1:${port}` })).rejects.toThrow(
        /invalid proxy response/,
      )
    } finally {
      (bogus as unknown as { closeAllConnections?: () => void }).closeAllConnections?.()
      await new Promise<void>((resolve) => bogus.close(() => resolve()))
    }
  })
})

describe('HttpsProxyAgent', () => {
  test('performs an HTTP request through the tunnel', async () => {
    const agent = new HttpsProxyAgent({ proxy: `http://127.0.0.1:${proxyPort}` })
    const response = await agent.request({ host: '127.0.0.1', port: targetPort, path: '/hello' })
    expect(response.statusCode).toBe(200)
    expect(JSON.parse(response.body)).toEqual({ path: '/hello', via: 'target' })
    expect(agent.metrics.tunnels).toBeGreaterThan(0)
    agent.destroy()
  })

  test('tracks failures', async () => {
    const agent = new HttpsProxyAgent({ proxy: 'http://127.0.0.1:1', timeout: 50 })
    await expect(agent.connect({ host: '127.0.0.1', port: 80 })).rejects.toThrow()
    expect(agent.metrics.failures).toBe(1)
    agent.destroy()
  })

  test('createConnection drives the callback API', async () => {
    const agent = new HttpsProxyAgent({ proxy: `http://127.0.0.1:${proxyPort}` })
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

  test('fromEnv builds an agent or returns undefined', () => {
    expect(HttpsProxyAgent.fromEnv({})).toBeUndefined()
    const agent = HttpsProxyAgent.fromEnv({ https_proxy: 'http://proxy:3128' })
    expect(agent).toBeInstanceOf(HttpsProxyAgent)
    expect(agent?.proxy.hostname).toBe('proxy')
    agent?.destroy()
  })

  test('proxy details are parsed', () => {
    const agent = createProxyAgent('http://user:pw@proxy.local:8080')
    expect(agent.proxy).toMatchObject({ hostname: 'proxy.local', port: 8080, auth: { username: 'user', password: 'pw' } })
    expect(agent.secureAgent('example.com')).toBe(agent.secureAgent('example.com'))
    agent.destroy()
  })
})
