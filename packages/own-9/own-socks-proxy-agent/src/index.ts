// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * SOCKS proxy client.
 *
 * Implements SOCKS5 (no auth and username/password) plus SOCKS4/4a fallback, the
 * way `socks-proxy-agent` does, but with explicit reply-code handling, timeouts
 * and metrics. `SocksProxyAgent` exposes the tunnel as an `http.Agent`.
 */
import { Agent as HttpAgent, request as httpRequest, type AgentOptions, type ClientRequest } from 'node:http'
import { connect as netConnect, isIP, type Socket } from 'node:net'

export type SocksVersion = 4 | 5

export interface SocksProxyOptions {
  /** `socks5://user:pass@host:1080` or `host:1080`. */
  proxy: string
  /** Force a SOCKS version instead of reading it from the scheme. */
  version?: SocksVersion
  timeout?: number
  /** Extra SOCKS5 methods to offer (default `[0x00]`, plus `[0x02]` with auth). */
  onEvent?: (event: SocksEvent) => void
}

export interface SocksEvent {
  type: 'connect' | 'handshake' | 'error'
  message?: string
  details?: Record<string, unknown>
}

export interface SocksTarget {
  host: string
  port: number
}

export interface SocksTunnel {
  socket: Socket
  version: SocksVersion
  proxyHost: string
  proxyPort: number
}

export class SocksError extends Error {
  readonly code?: number
  constructor(message: string, code?: number) {
    super(message)
    this.name = 'SocksError'
    this.code = code
  }
}

const REPLY_MESSAGES: Record<number, string> = {
  0x01: 'general SOCKS server failure',
  0x02: 'connection not allowed by ruleset',
  0x03: 'network unreachable',
  0x04: 'host unreachable',
  0x05: 'connection refused',
  0x06: 'TTL expired',
  0x07: 'command not supported',
  0x08: 'address type not supported',
}

export interface ParsedSocksProxy {
  version: SocksVersion
  host: string
  port: number
  auth?: { username: string; password: string }
}

/** Parse a SOCKS proxy URL into connection details. */
export function parseSocksProxy(proxy: string): ParsedSocksProxy {
  const withScheme = /^[a-z0-9+.-]+:\/\//i.test(proxy) ? proxy : `socks5://${proxy}`
  const url = new URL(withScheme)
  const scheme = url.protocol.replace(/:$/, '').toLowerCase()
  const version: SocksVersion = scheme === 'socks4' || scheme === 'socks4a' ? 4 : 5
  const parsed: ParsedSocksProxy = {
    version,
    host: url.hostname.replace(/^\[|\]$/g, ''),
    port: url.port ? Number(url.port) : 1080,
  }
  if (url.username) {
    parsed.auth = { username: decodeURIComponent(url.username), password: decodeURIComponent(url.password) }
  }
  return parsed
}

function ipv4ToBuffer(host: string): Buffer {
  return Buffer.from(host.split('.').map((part) => Number(part)))
}

function ipv6ToBuffer(host: string): Buffer {
  const groups = host.split(':')
  const expanded: string[] = []
  const emptyIndex = groups.indexOf('')
  if (emptyIndex !== -1) {
    const head = groups.slice(0, emptyIndex)
    const tail = groups.slice(emptyIndex + 1).filter((group) => group !== '')
    const missing = 8 - head.length - tail.length
    expanded.push(...head, ...Array.from({ length: missing }, () => '0'), ...tail)
  } else {
    expanded.push(...groups)
  }
  const buffer = Buffer.alloc(16)
  expanded.forEach((group, index) => {
    buffer.writeUInt16BE(parseInt(group || '0', 16), index * 2)
  })
  return buffer
}

/** Encode the SOCKS5 destination address. */
export function encodeSocks5Address(target: SocksTarget): { type: number; buffer: Buffer } {
  const ipVersion = isIP(target.host)
  if (ipVersion === 4) return { type: 0x01, buffer: ipv4ToBuffer(target.host) }
  if (ipVersion === 6) return { type: 0x04, buffer: ipv6ToBuffer(target.host) }
  const host = Buffer.from(target.host, 'utf8')
  if (host.length > 255) throw new SocksError('SOCKS5 hostname too long')
  return { type: 0x03, buffer: Buffer.concat([Buffer.from([host.length]), host]) }
}

/** Build the SOCKS5 greeting for the configured authentication. */
export function buildGreeting(auth?: { username: string; password: string }): Buffer {
  return auth ? Buffer.from([0x05, 0x02, 0x00, 0x02]) : Buffer.from([0x05, 0x01, 0x00])
}

/** Build a SOCKS5 username/password sub-negotiation packet. */
export function buildAuth(auth: { username: string; password: string }): Buffer {
  const user = Buffer.from(auth.username, 'utf8')
  const pass = Buffer.from(auth.password, 'utf8')
  if (user.length > 255 || pass.length > 255) throw new SocksError('SOCKS5 credentials too long')
  return Buffer.concat([Buffer.from([0x01, user.length]), user, Buffer.from([pass.length]), pass])
}

/** Build the SOCKS5 CONNECT request. */
export function buildConnect(target: SocksTarget): Buffer {
  const address = encodeSocks5Address(target)
  const port = Buffer.alloc(2)
  port.writeUInt16BE(target.port, 0)
  return Buffer.concat([Buffer.from([0x05, 0x01, 0x00, address.type]), address.buffer, port])
}

/** Build a SOCKS4 (or 4a, for hostnames) CONNECT request. */
export function buildConnect4(target: SocksTarget, userId = ''): Buffer {
  const user = Buffer.from(userId, 'utf8')
  const port = Buffer.alloc(2)
  port.writeUInt16BE(target.port, 0)
  const isV4 = isIP(target.host) === 4
  const tail = isV4
    ? ipv4ToBuffer(target.host)
    : Buffer.concat([Buffer.from([0, 0, 0, 1]), Buffer.from(`${target.host}\0`, 'utf8')])
  return Buffer.concat([Buffer.from([0x04, 0x01]), port, tail, user, Buffer.from([0])])
}

class Reader {
  private buffer = Buffer.alloc(0)
  constructor(private readonly socket: Socket) {}

  /** Wait until at least `count` bytes are available. */
  async read(count: number): Promise<Buffer> {
    while (this.buffer.length < count) {
      const chunk = await this.next()
      if (!chunk) throw new SocksError('SOCKS proxy closed the connection')
      this.buffer = Buffer.concat([this.buffer, chunk])
    }
    const slice = this.buffer.subarray(0, count)
    this.buffer = this.buffer.subarray(count)
    return slice
  }

  private next(): Promise<Buffer | undefined> {
    return new Promise((resolve, reject) => {
      const onData = (chunk: Buffer) => {
        cleanup()
        resolve(chunk)
      }
      const onEnd = () => {
        cleanup()
        resolve(undefined)
      }
      const onError = (error: Error) => {
        cleanup()
        reject(error)
      }
      const cleanup = () => {
        this.socket.off('data', onData)
        this.socket.off('end', onEnd)
        this.socket.off('error', onError)
      }
      this.socket.once('data', onData)
      this.socket.once('end', onEnd)
      this.socket.once('error', onError)
    })
  }

  release(): Buffer {
    const rest = this.buffer
    this.buffer = Buffer.alloc(0)
    return rest
  }
}

/** Establish a SOCKS tunnel to `target`. */
export async function socksConnect(target: SocksTarget, options: SocksProxyOptions): Promise<SocksTunnel> {
  const proxy = parseSocksProxy(options.proxy)
  const version = options.version ?? proxy.version
  const timeout = options.timeout ?? 10_000

  const socket = netConnect({ host: proxy.host, port: proxy.port })
  options.onEvent?.({ type: 'connect', details: { proxy: `${proxy.host}:${proxy.port}`, version } })

  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      socket.destroy()
      reject(new SocksError('SOCKS connect timeout'))
    }, timeout)
  })

  const handshake = async (): Promise<SocksTunnel> => {
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', () => resolve())
      socket.once('error', reject)
      socket.once('close', () => reject(new SocksError('SOCKS proxy closed the connection')))
    })

    const reader = new Reader(socket)
    if (version === 5) {
      socket.write(buildGreeting(proxy.auth))
      const [versionByte, method] = await reader.read(2)
      if (versionByte !== 0x05) throw new SocksError(`unexpected SOCKS version ${versionByte}`)
      if (method === 0xff) throw new SocksError('SOCKS5: no acceptable authentication method', method)
      if (method === 0x02) {
        if (!proxy.auth) throw new SocksError('SOCKS5: proxy requires authentication')
        socket.write(buildAuth(proxy.auth))
        const [, status] = await reader.read(2)
        if (status !== 0x00) throw new SocksError('SOCKS5: authentication failed', status)
      }
      socket.write(buildConnect(target))
      const head = await reader.read(4)
      if (head[0] !== 0x05) throw new SocksError(`unexpected SOCKS version ${head[0]}`)
      if (head[1] !== 0x00) throw new SocksError(`SOCKS5: ${REPLY_MESSAGES[head[1]!] ?? 'request failed'}`, head[1])
      const addressType = head[3]
      if (addressType === 0x01) await reader.read(4)
      else if (addressType === 0x04) await reader.read(16)
      else if (addressType === 0x03) {
        const [length] = await reader.read(1)
        await reader.read(length!)
      } else throw new SocksError(`SOCKS5: unknown address type ${addressType}`)
      await reader.read(2)
    } else {
      socket.write(buildConnect4(target))
      const response = await reader.read(8)
      if (response[0] !== 0x00 && response[0] !== 0x04) throw new SocksError(`SOCKS4: unexpected reply ${response[0]}`)
      if (response[1] !== 0x5a) throw new SocksError('SOCKS4: request rejected', response[1])
    }
    options.onEvent?.({ type: 'handshake', details: { target: `${target.host}:${target.port}` } })
    const rest = reader.release()
    if (rest.length > 0) socket.unshift(rest)
    return { socket, version, proxyHost: proxy.host, proxyPort: proxy.port }
  }

  try {
    return await Promise.race([handshake(), deadline])
  } catch (error) {
    socket.destroy()
    options.onEvent?.({ type: 'error', message: (error as Error).message })
    throw error
  } finally {
    clearTimeout(timer)
  }
}

export interface SocksAgentOptions extends AgentOptions {
  proxy: string
  version?: SocksVersion
  timeout?: number
}

export class SocksProxyAgent extends HttpAgent {
  readonly proxy: ParsedSocksProxy
  readonly metrics = { tunnels: 0, failures: 0, active: 0 }
  private readonly socksOptions: SocksAgentOptions

  constructor(options: SocksAgentOptions | string) {
    const resolved = typeof options === 'string' ? { proxy: options } : options
    super({ keepAlive: true, ...resolved })
    this.socksOptions = resolved
    this.proxy = parseSocksProxy(resolved.proxy)
  }

  static fromEnv(env: Record<string, string | undefined> = process.env, extra: Partial<SocksAgentOptions> = {}): SocksProxyAgent | undefined {
    const proxy = env.all_proxy ?? env.ALL_PROXY ?? env.socks_proxy ?? env.SOCKS_PROXY
    if (!proxy || !/^socks/i.test(proxy)) return undefined
    return new SocksProxyAgent({ proxy, ...extra })
  }

  async connect(target: SocksTarget): Promise<Socket> {
    try {
      const tunnel = await socksConnect(target, this.socksOptions)
      this.metrics.tunnels++
      this.metrics.active++
      tunnel.socket.once('close', () => {
        this.metrics.active = Math.max(0, this.metrics.active - 1)
      })
      return tunnel.socket
    } catch (error) {
      this.metrics.failures++
      throw error
    }
  }

  override createConnection(
    options: { host?: string; port?: number | string } & Record<string, unknown>,
    callback?: (error: Error | null, stream: import('node:stream').Duplex) => void,
  ): undefined {
    this.connect({ host: options.host ?? 'localhost', port: Number(options.port ?? 80) })
      .then((socket) => callback?.(null, socket))
      .catch((error: Error) => callback?.(error, undefined as never))
    return undefined
  }

  request(options: {
    host: string
    port?: number
    path?: string
    method?: string
    headers?: Record<string, string>
    body?: string
  }): Promise<{ statusCode: number; headers: Record<string, string | string[] | undefined>; body: string }> {
    const port = options.port ?? 80
    return new Promise((resolve, reject) => {
      this.connect({ host: options.host, port })
        .then((socket) => {
          const request: ClientRequest = httpRequest(
            {
              host: options.host,
              port,
              path: options.path ?? '/',
              method: options.method ?? 'GET',
              headers: { host: options.host, ...options.headers },
              createConnection: () => socket,
              agent: false,
            },
            (response) => {
              const chunks: Buffer[] = []
              response.on('data', (chunk: Buffer) => chunks.push(chunk))
              response.on('end', () =>
                resolve({
                  statusCode: response.statusCode ?? 0,
                  headers: response.headers,
                  body: Buffer.concat(chunks).toString('utf8'),
                }),
              )
            },
          )
          request.on('error', reject)
          if (options.body) request.write(options.body)
          request.end()
        })
        .catch(reject)
    })
  }
}

export function createSocksAgent(options: SocksAgentOptions | string): SocksProxyAgent {
  return new SocksProxyAgent(options)
}
