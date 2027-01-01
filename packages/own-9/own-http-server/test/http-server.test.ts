// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  contentTypeFor,
  createServer,
  etagFor,
  handleRequest,
  resolveSafePath,
  type ServerHandle,
} from '../src/index.ts'

let root: string

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'http-server-'))
  writeFileSync(join(root, 'index.html'), '<h1>home</h1>')
  writeFileSync(join(root, 'app.js'), 'console.log("app")')
  writeFileSync(join(root, 'data.json'), '{"ok":true}')
  writeFileSync(join(root, 'notes.txt'), 'abcdefghij')
  writeFileSync(join(root, '.env'), 'SECRET=1')
  mkdirSync(join(root, 'sub'))
  writeFileSync(join(root, 'sub', 'index.html'), '<h1>sub</h1>')
  mkdirSync(join(root, 'listing'))
  writeFileSync(join(root, 'listing', 'a.txt'), 'a')
  writeFileSync(join(root, 'listing', 'b.txt'), 'b')
})

afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})

const request = (path: string, init: RequestInit = {}) => new Request(`http://localhost${path}`, init)

describe('helpers', () => {
  test('content types by extension', () => {
    expect(contentTypeFor('a.html')).toBe('text/html; charset=utf-8')
    expect(contentTypeFor('a.woff2')).toBe('font/woff2')
    expect(contentTypeFor('a.unknown')).toBe('application/octet-stream')
  })

  test('resolveSafePath blocks traversal', () => {
    expect(resolveSafePath(root, '/../etc/passwd')).toBeUndefined()
    expect(resolveSafePath(root, '/%2e%2e/%2e%2e/etc/passwd')).toBeUndefined()
    expect(resolveSafePath(root, '/a.txt')).toBe(join(root, 'a.txt'))
    expect(resolveSafePath(root, '/sub/../index.html')).toBe(join(root, 'index.html'))
  })

  test('etagFor is stable and weak', () => {
    expect(etagFor(10, 1000)).toBe('W/"a-3e8"')
  })
})

describe('serving files', () => {
  test('serves the index for the root path', async () => {
    const response = await handleRequest(request('/'), { root })
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('<h1>home</h1>')
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(response.headers.get('etag')).toStartWith('W/"')
    expect(response.headers.get('accept-ranges')).toBe('bytes')
  })

  test('serves nested directories', async () => {
    const response = await handleRequest(request('/sub/'), { root })
    expect(await response.text()).toBe('<h1>sub</h1>')
  })

  test('serves files with the right content type', async () => {
    const response = await handleRequest(request('/data.json'), { root })
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8')
    expect(await response.json()).toEqual({ ok: true })
  })

  test('404 for missing paths', async () => {
    const response = await handleRequest(request('/missing.txt'), { root })
    expect(response.status).toBe(404)
  })

  test('dotfiles are denied by default and can be allowed', async () => {
    expect((await handleRequest(request('/.env'), { root })).status).toBe(404)
    expect((await handleRequest(request('/.env'), { root, dotfiles: 'allow' })).status).toBe(200)
  })

  test('HEAD omits the body but keeps headers', async () => {
    const response = await handleRequest(request('/notes.txt', { method: 'HEAD' }), { root })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-length')).toBe('10')
    expect(await response.text()).toBe('')
  })

  test('unsupported methods return 405', async () => {
    const response = await handleRequest(request('/notes.txt', { method: 'POST' }), { root })
    expect(response.status).toBe(405)
    expect(response.headers.get('allow')).toContain('GET')
  })
})

describe('conditional requests', () => {
  test('ETag match returns 304', async () => {
    const first = await handleRequest(request('/notes.txt'), { root })
    const etag = first.headers.get('etag')!
    const second = await handleRequest(request('/notes.txt', { headers: { 'if-none-match': etag } }), { root })
    expect(second.status).toBe(304)
  })

  test('If-Modified-Since returns 304', async () => {
    const first = await handleRequest(request('/notes.txt'), { root })
    const modified = first.headers.get('last-modified')!
    const second = await handleRequest(request('/notes.txt', { headers: { 'if-modified-since': modified } }), { root })
    expect(second.status).toBe(304)
  })

  test('etag can be disabled', async () => {
    const response = await handleRequest(request('/notes.txt'), { root, etag: false })
    expect(response.headers.get('etag')).toBeNull()
    expect(response.status).toBe(200)
  })
})

describe('range requests', () => {
  test('serves a byte range', async () => {
    const response = await handleRequest(request('/notes.txt', { headers: { range: 'bytes=2-5' } }), { root })
    expect(response.status).toBe(206)
    expect(await response.text()).toBe('cdef')
    expect(response.headers.get('content-range')).toBe('bytes 2-5/10')
  })

  test('open ended and suffix ranges', async () => {
    const openEnded = await handleRequest(request('/notes.txt', { headers: { range: 'bytes=7-' } }), { root })
    expect(await openEnded.text()).toBe('hij')
    const suffix = await handleRequest(request('/notes.txt', { headers: { range: 'bytes=-3' } }), { root })
    expect(await suffix.text()).toBe('hij')
  })

  test('invalid ranges return 416', async () => {
    const response = await handleRequest(request('/notes.txt', { headers: { range: 'bytes=100-200' } }), { root })
    expect(response.status).toBe(416)
    expect(response.headers.get('content-range')).toBe('bytes */10')
  })
})

describe('policies', () => {
  test('CORS headers and preflight', async () => {
    const simple = await handleRequest(request('/notes.txt'), { root, cors: true })
    expect(simple.headers.get('access-control-allow-origin')).toBe('*')
    const preflight = await handleRequest(request('/notes.txt', { method: 'OPTIONS' }), { root, cors: true })
    expect(preflight.status).toBe(204)
    expect(preflight.headers.get('access-control-allow-methods')).toContain('GET')
  })

  test('basic auth', async () => {
    const options = { root, auth: { username: 'u', password: 'p', realm: 'zyraxon' } }
    const denied = await handleRequest(request('/notes.txt'), options)
    expect(denied.status).toBe(401)
    expect(denied.headers.get('www-authenticate')).toContain('realm="zyraxon"')
    const allowed = await handleRequest(
      request('/notes.txt', { headers: { authorization: `Basic ${Buffer.from('u:p').toString('base64')}` } }),
      options,
    )
    expect(allowed.status).toBe(200)
    const wrong = await handleRequest(
      request('/notes.txt', { headers: { authorization: `Basic ${Buffer.from('u:x').toString('base64')}` } }),
      options,
    )
    expect(wrong.status).toBe(401)
  })

  test('directory listings when enabled', async () => {
    const listing = await handleRequest(request('/listing/'), { root, directoryListing: true })
    expect(listing.status).toBe(200)
    const html = await listing.text()
    expect(html).toContain('a.txt')
    expect(html).toContain('b.txt')
    const denied = await handleRequest(request('/listing/'), { root })
    expect(denied.status).toBe(404)
  })

  test('SPA fallback serves index.html for html navigations', async () => {
    const response = await handleRequest(request('/deep/route', { headers: { accept: 'text/html' } }), { root, spa: true })
    expect(response.status).toBe(200)
    expect(await response.text()).toContain('home')
    const api = await handleRequest(request('/deep/route', { headers: { accept: 'application/json' } }), { root, spa: true })
    expect(api.status).toBe(404)
  })

  test('custom headers and nosniff', async () => {
    const response = await handleRequest(request('/notes.txt'), { root, headers: { 'X-Test': 'yes' } })
    expect(response.headers.get('x-test')).toBe('yes')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
  })
})

describe('live server', () => {
  let handle: ServerHandle
  const logs: string[] = []

  beforeAll(() => {
    handle = createServer({ root, port: 0, hostname: '127.0.0.1', log: (line) => logs.push(line) })
  })

  afterAll(async () => {
    await handle.stop()
  })

  test('serves over HTTP', async () => {
    const response = await fetch(`${handle.url}/data.json`)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true })
    expect(handle.requests).toBeGreaterThan(0)
    expect(logs.some((line) => line.includes('/data.json'))).toBe(true)
  })

  test('reports a bound port', () => {
    expect(handle.port).toBeGreaterThan(0)
    expect(handle.url).toContain(String(handle.port))
  })
})
