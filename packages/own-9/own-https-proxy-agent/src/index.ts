// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * HTTP CONNECT tunnelling.
 *
 * `connectThroughProxy` opens a TCP connection to the proxy, performs the CONNECT
 * handshake and returns the raw socket (plus any bytes the proxy already sent).
 * `HttpsProxyAgent` wraps that in an `http.Agent` so Node-style clients can use it
 * directly; `Bun`'s `fetch` has no agent option, so `fetchThroughProxy` is offered
 * for one-shot requests.
 */
import { Agent as HttpAgent, request as httpRequest, type AgentOptions, type ClientRequest } from 'node:http'
import { Agent as HttpsAgent } from 'node:https'
import { connect as netConnect, type Socket } from 'node:net'
import { connect as tlsConnect } from 'node:tls'
import { parseProxy, type ProxyDetails } from '@zyraxon-ai/own-proxy-from-env'

export interface ProxyAgentOptions extends AgentOptions {
  proxy: string | ProxyDetails
  /** Milliseconds allowed for the CONNECT handshake (default `10000`). */
  timeout?: number
  headers?: Record<string, string>
  /** Called for diagnostics. */
  onEvent?: (event: ProxyEvent) => void
}

export interface ProxyEvent {
  type: 'connect' | 'error' | 'tunnel'
  message?: string
  details?: Record<string, unknown>
}

export interface TunnelResult {
  socket: Socket
  statusCode: number
  headers: Record<string, string>
  /** Bytes received after the headers (should be empty for CONNECT). */
  rest: Buffer
  proxy: ProxyDetails
}

export class ProxyError extends Error {
  readonly statusCode?: number
  constructor(message: string, statusCode?: number) {
    super(message)
    this.name = 'ProxyError'
    this.statusCode = statusCode
  }
}

function encodeBasicAuth(username: string, password: string): string {
  return `Basic ${Buffer.from(`${username}:${password}`, 'utf8').toString('base64')}`
}

/** Split `host:port` headers, tolerating IPv6 literals. */
function splitAuthority(authority: string): { host: string; port: number } {
  if (authority.startsWith('[')) {
    const close = authority.indexOf(']')
    const host = authority.slice(1, close)
    const port = authority.slice(close + 2)
    return { host, port: Number(port || 80) }
  }
  const index = authority.lastIndexOf(':')
  if (index === -1) return { host: authority, port: 80 }
  return { host: authority.slice(0, index), port: Number(authority.slice(index + 1) || 80) }
}

export function buildConnectRequest(target: { host: string; port: number }, options: ProxyAgentOptions): string {
  const proxy = typeof options.proxy === 'string' ? parseProxy(options.proxy) : options.proxy
  const authority = target.host.includes(':') ? `[${target.host}]:${target.port}` : `${target.host}:${target.port}`
  const lines = [`CONNECT ${authority} HTTP/1.1`, `Host: ${authority}`]
  if (proxy.auth) lines.push(`Proxy-Authorization: ${encodeBasicAuth(proxy.auth.username, proxy.auth.password)}`)
  for (const [key, value] of Object.entries(options.headers ?? {})) lines.push(`${key}: ${value}`)
  lines.push('', '')
  return lines.join('\r\n')
}

/** Perform the CONNECT handshake and resolve with the tunnelled socket. */
export function connectThroughProxy(
  target: { host: string; port: number },
  options: ProxyAgentOptions,
): Promise<TunnelResult> {
  const proxy = typeof options.proxy === 'string' ? parseProxy(options.proxy) : options.proxy
  const timeout = options.timeout ?? 10_000

  return new Promise<TunnelResult>((resolve, reject) => {
    const socket = netConnect({ host: proxy.hostname, port: proxy.port })
    let buffer = Buffer.alloc(0)
    let settled = false

    const finish = (error: Error | undefined, result?: TunnelResult) => {
      if (settled) return
      settled = true
      socket.off('data', onData)
      socket.setTimeout(0)
      if (error) {
        options.onEvent?.({ type: 'error', message: error.message })
        socket.destroy()
        reject(error)
        return
      }
      options.onEvent?.({ type: 'tunnel', details: { target, proxy: `${proxy.hostname}:${proxy.port}` } })
      resolve(result!)
    }

    const onData = (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk])
      const end = buffer.indexOf('\r\n\r\n')
      if (end === -1) {
        if (buffer.length > 64 * 1024) finish(new ProxyError('proxy response too large'))
        return
      }
      const head = buffer.subarray(0, end).toString('latin1')
      const rest = buffer.subarray(end + 4)
      const [statusLine, ...headerLines] = head.split('\r\n')
      const match = /^HTTP\/\d\.\d\s+(\d{3})/.exec(statusLine ?? '')
      if (!match) {
        finish(new ProxyError(`invalid proxy response: ${statusLine}`))
        return
      }
      const statusCode = Number(match[1])
      const headers: Record<string, string> = {}
      for (const line of headerLines) {
        const separator = line.indexOf(':')
        if (separator === -1) continue
        headers[line.slice(0, separator).trim().toLowerCase()] = line.slice(separator + 1).trim()
      }
      if (statusCode !== 200) {
        const reason = statusCode === 407 ? 'proxy authentication required' : `proxy returned ${statusCode}`
        finish(new ProxyError(reason, statusCode))
        return
      }
      finish(undefined, { socket, statusCode, headers, rest, proxy })
    }

    socket.setTimeout(timeout, () => finish(new ProxyError('proxy connect timeout')))
    socket.on('error', (error) => finish(error))
    socket.on('data', onData)
    socket.once('connect', () => {
      options.onEvent?.({ type: 'connect', details: { proxy: `${proxy.hostname}:${proxy.port}` } })
      socket.write(buildConnectRequest(target, options))
    })
  })
}

/** Wrap the tunnel in TLS when the target uses https. */
export function secureSocket(socket: Socket, target: { host: string }, servername?: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const secure = tlsConnect({ socket, servername: servername ?? target.host, rejectUnauthorized: true })
    secure.once('secureConnect', () => resolve(secure))
    secure.once('error', reject)
  })
}

export interface AgentMetrics {
  tunnels: number
  failures: number
  secured: number
  active: number
}

export class HttpsProxyAgent extends HttpAgent {
  readonly proxy: ProxyDetails
  readonly metrics: AgentMetrics = { tunnels: 0, failures: 0, secured: 0, active: 0 }
  private readonly proxyOptions: ProxyAgentOptions
  private readonly secureAgents = new Map<string, HttpsAgent>()

  constructor(options: ProxyAgentOptions | string) {
    const resolved = typeof options === 'string' ? { proxy: options } : options
    super({ keepAlive: true, ...resolved })
    this.proxyOptions = resolved
    this.proxy = typeof resolved.proxy === 'string' ? parseProxy(resolved.proxy) : resolved.proxy
  }

  /** Create an agent from `http_proxy`/`https_proxy` style environment variables. */
  static fromEnv(env: Record<string, string | undefined> = process.env, extra: Partial<ProxyAgentOptions> = {}): HttpsProxyAgent | undefined {
    const proxy = env.https_proxy ?? env.HTTPS_PROXY ?? env.http_proxy ?? env.HTTP_PROXY ?? env.all_proxy ?? env.ALL_PROXY
    if (!proxy) return undefined
    return new HttpsProxyAgent({ proxy, ...extra })
  }

  /** Open a tunnel for the given target. */
  async connect(target: { host: string; port: number; secure?: boolean }): Promise<Socket> {
    try {
      const tunnel = await connectThroughProxy(target, this.proxyOptions)
      this.metrics.tunnels++
      this.metrics.active++
      const cleanup = () => {
        this.metrics.active = Math.max(0, this.metrics.active - 1)
      }
      tunnel.socket.once('close', cleanup)
      if (!target.secure) return tunnel.socket
      const secure = await secureSocket(tunnel.socket, target)
      this.metrics.secured++
      return secure
    } catch (error) {
      this.metrics.failures++
      throw error
    }
  }

  override createConnection(
    options: { host?: string; port?: number | string; secureEndpoint?: boolean } & Record<string, unknown>,
    callback?: (error: Error | null, stream: import('node:stream').Duplex) => void,
  ): undefined {
    const host = options.host ?? 'localhost'
    const port = Number(options.port ?? 80)
    const secure = options.secureEndpoint === true || port === 443
    this.connect({ host, port, secure })
      .then((socket) => callback?.(null, socket))
      .catch((error: Error) => callback?.(error, undefined as never))
    return undefined
  }

  /** Perform a single HTTP(S) request through the tunnel. */
  request(options: { host: string; port?: number; path?: string; method?: string; headers?: Record<string, string>; body?: string; secure?: boolean }): Promise<{
    statusCode: number
    headers: Record<string, string | string[] | undefined>
    body: string
  }> {
    const port = options.port ?? (options.secure ? 443 : 80)
    return new Promise((resolve, reject) => {
      this.connect({ host: options.host, port, secure: options.secure })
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

  /** Agent for https targets (created lazily and cached). */
  secureAgent(servername: string): HttpsAgent {
    const existing = this.secureAgents.get(servername)
    if (existing) return existing
    const agent = new HttpsAgent({ keepAlive: true })
    this.secureAgents.set(servername, agent)
    return agent
  }

  override destroy(): void {
    for (const agent of this.secureAgents.values()) agent.destroy()
    this.secureAgents.clear()
    super.destroy()
  }
}

export function createProxyAgent(options: ProxyAgentOptions | string): HttpsProxyAgent {
  return new HttpsProxyAgent(options)
}
