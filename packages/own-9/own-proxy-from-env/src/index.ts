// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Proxy resolution from environment variables.
 *
 * Implements the widely used `proxy-from-env` semantics: per-scheme variables,
 * `ALL_PROXY` fallback, npm config aliases and `NO_PROXY` matching by host,
 * domain suffix, port, IP address and CIDR block.
 */

export type Env = Record<string, string | undefined>

const PROXY_VARS: Record<string, string[]> = {
  http: ['npm_config_http_proxy', 'http_proxy', 'HTTP_PROXY'],
  https: ['npm_config_https_proxy', 'https_proxy', 'HTTPS_PROXY'],
  ws: ['npm_config_ws_proxy', 'ws_proxy', 'WS_PROXY'],
  wss: ['npm_config_wss_proxy', 'wss_proxy', 'WSS_PROXY'],
  ftp: ['ftp_proxy', 'FTP_PROXY'],
  all: ['npm_config_proxy', 'all_proxy', 'ALL_PROXY'],
}

const NO_PROXY_VARS = ['npm_config_noproxy', 'npm_config_no_proxy', 'no_proxy', 'NO_PROXY']

function parseUrl(input: string | URL): URL {
  if (input instanceof URL) return input
  try {
    return new URL(input)
  } catch {
    return new URL(input, 'http://localhost')
  }
}

type Cidr = { version: 4; base: number; mask: number } | { version: 6; base: bigint; mask: number }

function parseCidr(entry: string): Cidr | undefined {
  const match = /^(.+)\/(\d{1,3})$/.exec(entry)
  if (!match) return undefined
  const address = match[1]!
  const bits = Number(match[2]!)
  if (address.includes(':')) {
    if (bits > 128) return undefined
    return { base: ipv6ToBigInt(address), mask: bits, version: 6 }
  }
  const parts = address.split('.')
  if (parts.length !== 4) return undefined
  let base = 0
  for (const part of parts) {
    const value = Number(part)
    if (!Number.isInteger(value) || value < 0 || value > 255) return undefined
    base = base * 256 + value
  }
  if (bits > 32) return undefined
  return { base, mask: bits, version: 4 }
}

function ipv4ToNumber(address: string): number | undefined {
  const parts = address.split('.')
  if (parts.length !== 4) return undefined
  let value = 0
  for (const part of parts) {
    const byte = Number(part)
    if (!Number.isInteger(byte) || byte < 0 || byte > 255) return undefined
    value = value * 256 + byte
  }
  return value
}

function ipv6ToBigInt(address: string): bigint {
  const expanded = expandIpv6(address)
  let value = 0n
  for (const group of expanded.split(':')) {
    value = value * 65536n + BigInt(parseInt(group || '0', 16))
  }
  return value
}

function expandIpv6(address: string): string {
  const [head, tail = ''] = address.split('::')
  const headParts = head ? head.split(':') : []
  const tailParts = tail ? tail.split(':') : []
  const missing = 8 - headParts.length - tailParts.length
  return [...headParts, ...Array.from({ length: Math.max(0, missing) }, () => '0'), ...tailParts].join(':')
}

function matchCidr(host: string, entry: string): boolean {
  const cidr = parseCidr(entry)
  if (!cidr) return false
  if (cidr.version === 4) {
    const hostValue = ipv4ToNumber(host)
    if (hostValue === undefined) return false
    if (cidr.mask === 0) return true
    const maskBits = 0xffffffff << (32 - cidr.mask)
    return (hostValue & maskBits) >>> 0 === (cidr.base & maskBits) >>> 0
  }
  if (!host.includes(':')) return false
  const hostValue = ipv6ToBigInt(host)
  const shift = BigInt(128 - cidr.mask)
  return hostValue >> shift === cidr.base >> shift
}

function normalizeHost(host: string): string {
  const lowered = host.toLowerCase()
  return lowered.startsWith('[') && lowered.endsWith(']') ? lowered.slice(1, -1) : lowered
}

/** Whether `host` is excluded by a `NO_PROXY` list. */
export function shouldProxy(host: string, port: string, noProxy: string | undefined): boolean {
  if (!noProxy) return true
  const normalizedHost = normalizeHost(host)
  const entries = noProxy
    .split(/[\s,]+/)
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean)

  for (const entry of entries) {
    if (entry === '*') return false
    if (matchCidr(normalizedHost, entry)) return false

    const [entryHost, entryPort] = splitHostPort(entry)
    if (entryPort && entryPort !== port) continue

    if (entryHost.startsWith('*.')) {
      const suffix = entryHost.slice(1)
      if (normalizedHost.endsWith(suffix) || normalizedHost === entryHost.slice(2)) return false
      continue
    }
    if (entryHost.startsWith('.')) {
      if (normalizedHost.endsWith(entryHost) || normalizedHost === entryHost.slice(1)) return false
      continue
    }
    if (normalizedHost === entryHost) return false
    if (normalizedHost.endsWith(`.${entryHost}`)) return false
  }
  return true
}

function splitHostPort(entry: string): [string, string | undefined] {
  if (entry.startsWith('[')) {
    const close = entry.indexOf(']')
    if (close !== -1) {
      const host = entry.slice(1, close)
      const rest = entry.slice(close + 1)
      return [host, rest.startsWith(':') ? rest.slice(1) : undefined]
    }
  }
  const colon = entry.lastIndexOf(':')
  if (colon > 0 && entry.indexOf(':') === colon) return [entry.slice(0, colon), entry.slice(colon + 1)]
  return [entry, undefined]
}

function lookup(env: Env, names: string[]): string | undefined {
  for (const name of names) {
    const value = env[name]
    if (value !== undefined && value !== '') return value
  }
  return undefined
}

/** Resolve the proxy URL for a target URL, or `undefined` for a direct connection. */
export function getProxyForUrl(url: string | URL, env: Env = process.env): string | undefined {
  const parsed = parseUrl(url)
  const protocol = parsed.protocol.replace(/:$/, '').toLowerCase()
  const host = parsed.hostname
  const port = parsed.port || (protocol === 'https' || protocol === 'wss' ? '443' : '80')

  const noProxy = lookup(env, NO_PROXY_VARS)
  if (!shouldProxy(host, port, noProxy)) return undefined

  const schemeProxy = lookup(env, PROXY_VARS[protocol] ?? [])
  if (schemeProxy) return schemeProxy
  return lookup(env, PROXY_VARS.all!)
}

/** Normalise a proxy URL, adding a scheme when missing. */
export function normalizeProxyUrl(proxy: string): string {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(proxy)) return proxy
  return `http://${proxy}`
}

export interface ProxyDetails {
  protocol: string
  hostname: string
  port: number
  auth?: { username: string; password: string }
}

/** Split a proxy URL into connection details. */
export function parseProxy(proxy: string): ProxyDetails {
  const url = new URL(normalizeProxyUrl(proxy))
  const port = url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80
  const details: ProxyDetails = {
    protocol: url.protocol.replace(/:$/, ''),
    hostname: url.hostname,
    port,
  }
  if (url.username) {
    details.auth = {
      username: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
    }
  }
  return details
}
