// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Static file server.
 *
 * Request handling is a pure async function (`handleRequest`) so it can be tested
 * without binding a port; `createServer` wires it into `Bun.serve`.
 *
 * Supports: index files, SPA fallback, directory listings, conditional requests
 * (ETag / Last-Modified), single-range requests, CORS, basic auth, dotfile
 * policies, traversal protection and custom headers.
 */
import { stat, readFile, readdir } from 'node:fs/promises'
import { extname, join, normalize, resolve, sep } from 'node:path'

export interface AuthOptions {
  username: string
  password: string
  realm?: string
}

export interface ServerOptions {
  root: string
  index?: string | string[]
  /** Serve index.html for unmatched routes that accept HTML. */
  spa?: boolean
  cors?: boolean | string
  auth?: AuthOptions
  /** `deny` (default), `allow` or `ignore` (serve as normal files). */
  dotfiles?: 'deny' | 'allow' | 'ignore'
  /** Emit directory listings when no index file exists (default `false`). */
  directoryListing?: boolean
  /** `Cache-Control` header value (default `no-cache`). */
  cacheControl?: string
  /** Enable ETag/304 handling (default `true`). */
  etag?: boolean
  headers?: Record<string, string>
  /** Emit `X-Content-Type-Options: nosniff` (default `true`). */
  nosniff?: boolean
  /** Log each request with this function. */
  log?: (line: string) => void
  /** Clock override for conditional requests. */
  now?: () => number
}

export interface ServerHandle {
  url: string
  port: number
  stop(): Promise<void>
  readonly requests: number
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.cjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.wasm': 'application/wasm',
  '.pdf': 'application/pdf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.zip': 'application/zip',
  '.gz': 'application/gzip',
}

export function contentTypeFor(path: string): string {
  return MIME_TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream'
}

/** Resolve a URL path inside `root`, rejecting traversal attempts. */
export function resolveSafePath(root: string, urlPath: string): string | undefined {
  let decoded: string
  try {
    decoded = decodeURIComponent(urlPath)
  } catch {
    return undefined
  }
  if (decoded.includes('\0')) return undefined
  const base = resolve(root)
  const relative = normalize(decoded.replace(/^[/\\]+/, ''))
  if (relative === '..' || relative.startsWith(`..${sep}`) || relative.startsWith('../')) return undefined
  const target = resolve(base, relative)
  if (target !== base && !target.startsWith(base + sep)) return undefined
  return target
}

export function etagFor(size: number, mtimeMs: number): string {
  return `W/"${size.toString(16)}-${Math.floor(mtimeMs).toString(16)}"`
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function parseRange(header: string, size: number): { start: number; end: number } | undefined | 'invalid' {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!match) return undefined
  const [, rawStart, rawEnd] = match
  if (rawStart === '' && rawEnd === '') return 'invalid'
  let start: number
  let end: number
  if (rawStart === '') {
    const suffix = Number(rawEnd)
    if (suffix <= 0) return 'invalid'
    start = Math.max(0, size - suffix)
    end = size - 1
  } else {
    start = Number(rawStart)
    end = rawEnd === '' ? size - 1 : Math.min(Number(rawEnd), size - 1)
  }
  if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= size) return 'invalid'
  return { start, end }
}

function baseHeaders(options: ServerOptions): Headers {
  const headers = new Headers()
  headers.set('Cache-Control', options.cacheControl ?? 'no-cache')
  if (options.nosniff ?? true) headers.set('X-Content-Type-Options', 'nosniff')
  if (options.cors) headers.set('Access-Control-Allow-Origin', typeof options.cors === 'string' ? options.cors : '*')
  for (const [key, value] of Object.entries(options.headers ?? {})) headers.set(key, value)
  return headers
}

function unauthorized(options: ServerOptions): Response {
  const realm = options.auth?.realm ?? 'zyraxon'
  return new Response('Unauthorized', {
    status: 401,
    headers: { 'WWW-Authenticate': `Basic realm="${realm}", charset="UTF-8"` },
  })
}

function checkAuth(request: Request, options: ServerOptions): boolean {
  if (!options.auth) return true
  const header = request.headers.get('authorization')
  if (!header?.startsWith('Basic ')) return false
  let decoded: string
  try {
    decoded = Buffer.from(header.slice(6), 'base64').toString('utf8')
  } catch {
    return false
  }
  const separator = decoded.indexOf(':')
  if (separator === -1) return false
  const username = decoded.slice(0, separator)
  const password = decoded.slice(separator + 1)
  return username === options.auth.username && password === options.auth.password
}

function isDotfile(path: string, root: string): boolean {
  const relative = path.slice(resolve(root).length)
  return relative.split(/[/\\]/).some((segment) => segment.startsWith('.') && segment !== '')
}

async function directoryListing(dir: string, urlPath: string): Promise<Response> {
  const entries = await readdir(dir, { withFileTypes: true })
  const rows = entries
    .filter((entry) => !entry.name.startsWith('.'))
    .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))
    .map((entry) => {
      const name = entry.isDirectory() ? `${entry.name}/` : entry.name
      const href = `${urlPath.endsWith('/') ? urlPath : `${urlPath}/`}${encodeURIComponent(entry.name)}${entry.isDirectory() ? '/' : ''}`
      return `<li><a href="${escapeHtml(href)}">${escapeHtml(name)}</a></li>`
    })
  const html = `<!doctype html><meta charset="utf-8"><title>Index of ${escapeHtml(urlPath)}</title><h1>Index of ${escapeHtml(urlPath)}</h1><ul>${rows.join('')}</ul>`
  return new Response(html, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } })
}

/** Handle one request against the static root. */
export async function handleRequest(request: Request, options: ServerOptions): Promise<Response> {
  const url = new URL(request.url)
  const method = request.method.toUpperCase()

  if (method === 'OPTIONS' && options.cors) {
    const headers = baseHeaders(options)
    headers.set('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')
    headers.set('Access-Control-Allow-Headers', request.headers.get('access-control-request-headers') ?? '*')
    headers.set('Access-Control-Max-Age', '86400')
    return new Response(null, { status: 204, headers })
  }
  if (method !== 'GET' && method !== 'HEAD') {
    const headers = baseHeaders(options)
    headers.set('Allow', 'GET, HEAD, OPTIONS')
    return new Response('Method Not Allowed', { status: 405, headers })
  }
  if (!checkAuth(request, options)) return unauthorized(options)

  const safePath = resolveSafePath(options.root, url.pathname)
  if (!safePath) return new Response('Bad Request', { status: 400, headers: baseHeaders(options) })

  if (isDotfile(safePath, options.root) && (options.dotfiles ?? 'deny') === 'deny') {
    return new Response('Not Found', { status: 404, headers: baseHeaders(options) })
  }

  const indexes = options.index === undefined ? ['index.html'] : Array.isArray(options.index) ? options.index : [options.index]

  let filePath: string | undefined
  let info: { size: number; mtimeMs: number } | undefined
  try {
    const candidate = await stat(safePath)
    const candidateInfo = { size: Number(candidate.size), mtimeMs: Number(candidate.mtimeMs) }
    if (candidate.isDirectory()) {
      for (const index of indexes) {
        const indexPath = join(safePath, index)
        try {
          const indexInfo = await stat(indexPath)
          if (indexInfo.isFile()) {
            filePath = indexPath
            info = { size: Number(indexInfo.size), mtimeMs: Number(indexInfo.mtimeMs) }
            break
          }
        } catch {
          // keep looking
        }
      }
      if (!filePath) {
        if (options.directoryListing) return directoryListing(safePath, url.pathname)
        return new Response('Not Found', { status: 404, headers: baseHeaders(options) })
      }
    } else {
      filePath = safePath
      info = candidateInfo
    }
  } catch {
    if (options.spa && (request.headers.get('accept') ?? '').includes('text/html')) {
      for (const index of indexes) {
        const indexPath = join(resolve(options.root), index)
        try {
          const indexInfo = await stat(indexPath)
          if (indexInfo.isFile()) {
            filePath = indexPath
            info = { size: Number(indexInfo.size), mtimeMs: Number(indexInfo.mtimeMs) }
            break
          }
        } catch {
          // keep looking
        }
      }
    }
  }

  if (!filePath || !info) return new Response('Not Found', { status: 404, headers: baseHeaders(options) })

  const headers = baseHeaders(options)
  headers.set('Content-Type', contentTypeFor(filePath))
  headers.set('Accept-Ranges', 'bytes')
  const etag = etagFor(info.size, info.mtimeMs)
  if (options.etag ?? true) headers.set('ETag', etag)
  headers.set('Last-Modified', new Date(info.mtimeMs).toUTCString())

  const ifNoneMatch = request.headers.get('if-none-match')
  const ifModifiedSince = request.headers.get('if-modified-since')
  if (options.etag ?? true) {
    if (ifNoneMatch && ifNoneMatch.split(',').map((value) => value.trim()).includes(etag)) {
      return new Response(null, { status: 304, headers })
    }
    if (!ifNoneMatch && ifModifiedSince) {
      const since = Date.parse(ifModifiedSince)
      if (!Number.isNaN(since) && Math.floor(info.mtimeMs / 1000) * 1000 <= since) {
        return new Response(null, { status: 304, headers })
      }
    }
  }

  const rangeHeader = request.headers.get('range')
  if (rangeHeader) {
    const range = parseRange(rangeHeader, info.size)
    if (range === 'invalid') {
      headers.set('Content-Range', `bytes */${info.size}`)
      return new Response('Range Not Satisfiable', { status: 416, headers })
    }
    if (range) {
      const buffer = await readFile(filePath)
      const slice = buffer.subarray(range.start, range.end + 1)
      headers.set('Content-Range', `bytes ${range.start}-${range.end}/${info.size}`)
      headers.set('Content-Length', String(slice.byteLength))
      return new Response(method === 'HEAD' ? null : slice, { status: 206, headers })
    }
  }

  headers.set('Content-Length', String(info.size))
  if (method === 'HEAD') return new Response(null, { status: 200, headers })
  const body = await readFile(filePath)
  return new Response(body, { status: 200, headers })
}

export interface ServeOptions extends ServerOptions {
  port?: number
  hostname?: string
}

/** Bind the static handler to a port. */
export function createServer(options: ServeOptions): ServerHandle {
  let requests = 0
  const server = Bun.serve({
    port: options.port ?? 8080,
    hostname: options.hostname ?? '127.0.0.1',
    async fetch(request) {
      requests++
      const started = performance.now()
      const response = await handleRequest(request, options)
      if (options.log) {
        const duration = (performance.now() - started).toFixed(1)
        options.log(`${request.method} ${new URL(request.url).pathname} ${response.status} ${duration}ms`)
      }
      return response
    },
  })
  const host = options.hostname === '0.0.0.0' ? '127.0.0.1' : (options.hostname ?? '127.0.0.1')
  return {
    url: `http://${host}:${server.port}`,
    port: server.port ?? options.port ?? 8080,
    get requests() {
      return requests
    },
    async stop() {
      await server.stop(true)
    },
  }
}
