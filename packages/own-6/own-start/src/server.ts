// Copyright (c) 2027 onelpawarai. All rights reserved.

import { createHead, serializeTag, type HeadManager, type HeadTag } from '@zyraxon-ai/own-meta'
import { matchRoutes, type RouteDef } from '@zyraxon-ai/own-router'
import { escapeHtml } from '@zyraxon-ai/own-meta'
import { h, raw, renderToStream, renderToString, streamToString, type HtmlNode } from './html.ts'
import { payloadScript } from './payload.ts'

export interface StartContext {
  request: Request
  url: URL
  params: Record<string, string | undefined>
  query: Record<string, string>
  data: unknown
  head: HeadManager
  status: number
  locals: Record<string, unknown>
  setStatus: (status: number) => void
  setHeader: (name: string, value: string) => void
  readonly headers: Headers
}

export type Middleware = (
  context: StartContext,
  next: () => Promise<Response>,
) => Response | void | Promise<Response | void>

export interface CacheOptions {
  maxAge?: number
  sMaxAge?: number
  staleWhileRevalidate?: number
  immutable?: boolean
  private?: boolean
  noStore?: boolean
}

export interface Island {
  name: string
  client: string
  hydrate: 'load' | 'idle' | 'visible' | 'media'
  render?: (props: Record<string, unknown>) => HtmlNode
}

export function defineIsland(options: Island): Island {
  return { ...options }
}

/** Island markup: a host element with serialized props for the client runtime. */
export function renderIsland(
  island: Island,
  props: Record<string, unknown> = {},
  children?: HtmlNode,
): HtmlNode {
  const serialized = JSON.stringify(props).replace(/</g, '\\u003c')
  return h(
    'div',
    {
      'data-island': island.name,
      'data-props': serialized,
      'data-hydrate': island.hydrate,
    },
    children ?? (island.render ? island.render(props) : null),
  )
}

export interface DocumentOptions {
  head: string
  body: string
  lang?: string
  payload?: unknown
  clientEntry?: string
  assets?: string[]
  styles?: string[]
  bodyId?: string
  nonce?: string
}

/** Full HTML document shell. */
export function renderDocument(options: DocumentOptions): string {
  const lang = options.lang ?? 'en'
  const nonce = options.nonce ? ` nonce="${escapeHtml(options.nonce)}"` : ''
  const styles = (options.styles ?? [])
    .map((href) => `<link rel="stylesheet" href="${escapeHtml(href)}">`)
    .join('')
  const assets = (options.assets ?? [])
    .map((src) => `<link rel="modulepreload" href="${escapeHtml(src)}">`)
    .join('')
  const payload = options.payload === undefined ? '' : payloadScript(options.payload)
  const entry = options.clientEntry
    ? `<script type="module" src="${escapeHtml(options.clientEntry)}"${nonce}></script>`
    : ''
  const bodyId = options.bodyId ?? 'app'
  return `<!doctype html><html lang="${escapeHtml(lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${styles}${assets}${options.head}</head><body><div id="${escapeHtml(bodyId)}">${options.body}</div>${payload}${entry}</body></html>`
}

/** Serialize a `Cache-Control` header from structured options. */
export function cacheControl(options: CacheOptions): string {
  if (options.noStore) return 'no-store'
  const parts: string[] = [options.private ? 'private' : 'public']
  if (options.maxAge !== undefined) parts.push(`max-age=${options.maxAge}`)
  if (options.sMaxAge !== undefined) parts.push(`s-maxage=${options.sMaxAge}`)
  if (options.staleWhileRevalidate !== undefined) {
    parts.push(`stale-while-revalidate=${options.staleWhileRevalidate}`)
  }
  if (options.immutable) parts.push('immutable')
  return parts.join(', ')
}

export interface StartOptions {
  render: (context: StartContext) => HtmlNode | Promise<HtmlNode>
  routes?: readonly RouteDef[]
  notFound?: (context: StartContext) => HtmlNode
  title?: string | ((context: StartContext) => string)
  titleTemplate?: string
  head?: (context: StartContext) => HeadTag[] | void
  lang?: string
  clientEntry?: string
  assets?: string[]
  styles?: string[]
  middleware?: Middleware[]
  cache?: CacheOptions
  streaming?: boolean
  bodyId?: string
  onError?: (error: unknown, context: StartContext) => Response | HtmlNode | void
  loaders?: boolean
}

const stats = { requests: 0, streamed: 0, buffered: 0, errors: 0, totalMs: 0 }

export interface StartMetrics {
  requests: number
  streamed: number
  buffered: number
  errors: number
  totalMs: number
  averageMs: number
}

export function startMetrics(): StartMetrics {
  return { ...stats, averageMs: stats.requests === 0 ? 0 : stats.totalMs / stats.requests }
}

export function resetStartMetrics(): void {
  stats.requests = 0
  stats.streamed = 0
  stats.buffered = 0
  stats.errors = 0
  stats.totalMs = 0
}

function createContext(request: Request, url: URL): StartContext {
  const headers = new Headers()
  let status = 200
  return {
    request,
    url,
    params: {},
    query: Object.fromEntries(url.searchParams),
    data: undefined,
    head: createHead(),
    get status() {
      return status
    },
    locals: {},
    headers,
    setStatus: (next) => {
      status = next
    },
    setHeader: (name, value) => headers.set(name, value),
  } as StartContext
}

/**
 * Web-standard SSR handler: route matching, loaders, head collection, streaming
 * or buffered rendering, middleware and cache headers. Runs unchanged on Bun,
 * Node, Deno and workers.
 */
export function createStartHandler(options: StartOptions): (request: Request) => Promise<Response> {
  const runLoaders = async (context: StartContext): Promise<void> => {
    if (!options.routes) return
    const match = matchRoutes(options.routes, context.url.pathname)
    if (!match) {
      context.setStatus(404)
      return
    }
    context.params = match.params
    if (options.loaders === false) return
    const signal = typeof AbortSignal === 'function' ? AbortSignal.timeout(30_000) : undefined
    let data: unknown
    for (const entry of match.matches) {
      if (!entry.route.load) continue
      data = await entry.route.load({
        params: match.params,
        query: context.query,
        path: context.url.pathname,
        signal: signal as AbortSignal,
      })
    }
    context.data = data
  }

  const handle = async (context: StartContext): Promise<Response> => {
    const started = performance.now()
    stats.requests++
    const method = context.request.method.toUpperCase()
    if (method !== 'GET' && method !== 'HEAD') {
      return new Response('Method Not Allowed', { status: 405, headers: { allow: 'GET, HEAD' } })
    }
    await runLoaders(context)
    if (options.title) {
      const title = typeof options.title === 'function' ? options.title(context) : options.title
      context.head.setTitle(title)
    }
    const extraTags = options.head?.(context)
    if (extraTags) for (const tag of extraTags) context.head.add(tag)

    const node = context.status === 404 && options.notFound ? options.notFound(context) : await options.render(context)
    const headHtml = context.head.render()
    const payload = { params: context.params, data: context.data ?? null }

    const headers = context.headers
    headers.set('content-type', 'text/html; charset=utf-8')
    if (options.cache) headers.set('cache-control', cacheControl(options.cache))
    headers.set('x-zyraxon-render', options.streaming ? 'stream' : 'ssr')

    if (options.streaming) {
      stats.streamed++
      const prefix = `<!doctype html><html lang="${escapeHtml(options.lang ?? 'en')}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${headHtml}</head><body><div id="${escapeHtml(options.bodyId ?? 'app')}">`
      const stream = renderToStream([raw(prefix), node])
      const body = new ReadableStream<Uint8Array>({
        async start(controller) {
          const encoder = new TextEncoder()
          const reader = stream.getReader()
          for (;;) {
            const { done, value } = await reader.read()
            if (done) break
            controller.enqueue(value)
          }
          controller.enqueue(
            encoder.encode(
              `</div>${payloadScript(payload)}${options.clientEntry ? `<script type="module" src="${escapeHtml(options.clientEntry)}"></script>` : ''}</body></html>`,
            ),
          )
          controller.close()
          stats.totalMs += performance.now() - started
        },
      })
      return new Response(method === 'HEAD' ? null : body, { status: context.status, headers })
    }

    stats.buffered++
    const bodyHtml = renderToString(node)
    const html = renderDocument({
      head: headHtml,
      body: bodyHtml,
      lang: options.lang,
      payload,
      clientEntry: options.clientEntry,
      assets: options.assets,
      styles: options.styles,
      bodyId: options.bodyId,
    })
    stats.totalMs += performance.now() - started
    return new Response(method === 'HEAD' ? null : html, { status: context.status, headers })
  }

  const middleware = options.middleware ?? []

  const compose = (context: StartContext): Promise<Response> => {
    const dispatch = async (index: number): Promise<Response> => {
      if (index >= middleware.length) return handle(context)
      const current = middleware[index]!
      const result = await current(context, () => dispatch(index + 1))
      if (result instanceof Response) return result
      return dispatch(index + 1)
    }
    return dispatch(0)
  }

  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url)
    const context = createContext(request, url)
    try {
      return await compose(context)
    } catch (error) {
      stats.errors++
      const handled = options.onError?.(error, context)
      if (handled instanceof Response) return handled
      const body =
        handled !== undefined
          ? renderDocument({ head: '', body: renderToString(handled) })
          : `<!doctype html><html><body><h1>500</h1><pre>${escapeHtml(
              error instanceof Error ? error.message : String(error),
            )}</pre></body></html>`
      return new Response(body, { status: 500, headers: { 'content-type': 'text/html; charset=utf-8' } })
    }
  }
}

export interface ServerFunctionOptions {
  secret: string
  ttlMs?: number
  basePath?: string
}

export interface ServerFunction<I = unknown, O = unknown> {
  name: string
  readonly path: string
  call: (input: I, options?: { fetch?: typeof fetch; baseUrl?: string }) => Promise<O>
  handle: (request: Request) => Promise<Response>
}

function toBase64Url(bytes: ArrayBuffer): string {
  const binary = String.fromCharCode(...new Uint8Array(bytes))
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function hmac(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload))
  return toBase64Url(signature)
}

export async function signRequest(secret: string, name: string, timestamp: number, body: string): Promise<string> {
  return hmac(secret, `${name}.${timestamp}.${body}`)
}

export async function verifyRequest(
  secret: string,
  name: string,
  timestamp: number,
  body: string,
  signature: string,
  ttlMs = 60_000,
): Promise<boolean> {
  if (!Number.isFinite(timestamp) || Math.abs(Date.now() - timestamp) > ttlMs) return false
  const expected = await signRequest(secret, name, timestamp, body)
  if (expected.length !== signature.length) return false
  let mismatch = 0
  for (let index = 0; index < expected.length; index++) {
    mismatch |= expected.charCodeAt(index) ^ signature.charCodeAt(index)
  }
  return mismatch === 0
}

/**
 * Signed RPC endpoint: the client stub signs the payload, the server verifies
 * the HMAC and timestamp window before invoking the handler.
 */
export function createServerFunction<I = unknown, O = unknown>(
  name: string,
  handler: (input: I, request: Request) => O | Promise<O>,
  options: ServerFunctionOptions,
): ServerFunction<I, O> {
  const path = `${options.basePath ?? '/_server'}/${name}`
  const ttlMs = options.ttlMs ?? 60_000

  const handle = async (request: Request): Promise<Response> => {
    if (request.method !== 'POST') {
      return new Response('Method Not Allowed', { status: 405, headers: { allow: 'POST' } })
    }
    const body = await request.text()
    const timestamp = Number(request.headers.get('x-zyraxon-timestamp') ?? '0')
    const signature = request.headers.get('x-zyraxon-signature') ?? ''
    const valid = await verifyRequest(options.secret, name, timestamp, body, signature, ttlMs)
    if (!valid) return new Response('Invalid signature', { status: 401 })
    let input: I
    try {
      input = body ? (JSON.parse(body) as I) : (undefined as I)
    } catch {
      return new Response('Invalid JSON', { status: 400 })
    }
    try {
      const result = await handler(input, request)
      return new Response(JSON.stringify({ result: result ?? null }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    } catch (error) {
      return new Response(
        JSON.stringify({ error: error instanceof Error ? error.message : String(error) }),
        { status: 500, headers: { 'content-type': 'application/json' } },
      )
    }
  }

  return {
    name,
    path,
    handle,
    async call(input, callOptions) {
      const body = JSON.stringify(input ?? null)
      const timestamp = Date.now()
      const signature = await signRequest(options.secret, name, timestamp, body)
      const doFetch = callOptions?.fetch ?? fetch
      const response = await doFetch(`${callOptions?.baseUrl ?? ''}${path}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-zyraxon-timestamp': String(timestamp),
          'x-zyraxon-signature': signature,
        },
        body,
      })
      const payload = (await response.json()) as { result?: O; error?: string }
      if (!response.ok) throw new Error(payload.error ?? `server function ${name} failed with ${response.status}`)
      return payload.result as O
    },
  }
}

/** Convenience: `await streamToString(renderToStream(node))`. */
export { streamToString }
