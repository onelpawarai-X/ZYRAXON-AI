// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import {
  cacheControl,
  createServerFunction,
  createStartHandler,
  defineIsland,
  h,
  parsePayload,
  raw,
  renderDocument,
  renderIsland,
  renderToStream,
  renderToString,
  resetStartMetrics,
  serializePayload,
  signRequest,
  startMetrics,
  streamToString,
  verifyRequest,
  type RouteDef,
} from '../src/index.ts'

describe('renderToString', () => {
  test('renders elements, attributes and children', () => {
    const node = h('div', { class: 'card', id: 'main', 'data-count': 3 }, h('h1', null, 'Title'), h('p', null, 'Body'))
    expect(renderToString(node)).toBe('<div class="card" id="main" data-count="3"><h1>Title</h1><p>Body</p></div>')
  })

  test('escapes text and attributes, skips handlers', () => {
    const node = h('a', { href: '/x?a=1&b=2', onClick: () => {} }, '<script>alert(1)</script>')
    expect(renderToString(node)).toBe(
      '<a href="/x?a=1&amp;b=2">&lt;script&gt;alert(1)&lt;/script&gt;</a>',
    )
  })

  test('handles void elements, styles, classes and raw html', () => {
    expect(renderToString(h('img', { src: '/a.png', alt: 'a' }))).toBe('<img src="/a.png" alt="a">')
    expect(renderToString(h('div', { style: { backgroundColor: 'red', marginTop: 4 } }))).toBe(
      '<div style="background-color:red;margin-top:4"></div>',
    )
    expect(renderToString(h('div', { class: ['a', 'b'] }))).toBe('<div class="a b"></div>')
    expect(renderToString(h('div', { class: { a: true, b: false } }))).toBe('<div class="a"></div>')
    expect(renderToString(h('div', { innerHTML: '<b>bold</b>' }))).toBe('<div><b>bold</b></div>')
    expect(renderToString(raw('<i>trusted</i>'))).toBe('<i>trusted</i>')
  })

  test('renders arrays, numbers, booleans and function children', () => {
    const node = h('ul', null, [1, 2, 3].map((value) => h('li', null, value)), false, null, () => 'tail')
    expect(renderToString(node)).toBe('<ul><li>1</li><li>2</li><li>3</li>tail</ul>')
  })

  test('rejects async nodes', () => {
    expect(() => renderToString(Promise.resolve('x') as any)).toThrow(/async node/)
  })
})

describe('renderToStream', () => {
  test('streams sync content in order', async () => {
    const html = await streamToString(renderToStream(h('main', null, h('h1', null, 'Hi'), h('p', null, 'There'))))
    expect(html).toBe('<main><h1>Hi</h1><p>There</p></main>')
  })

  test('awaits async nodes in document order', async () => {
    let resolveSlow!: (value: any) => void
    const slow = new Promise((resolve) => {
      resolveSlow = resolve
    })
    const stream = renderToStream(h('div', null, 'start-', slow as any, '-end'))
    const chunks: string[] = []
    const reader = stream.getReader()
    const decoder = new TextDecoder()
    const first = await reader.read()
    chunks.push(decoder.decode(first.value))
    const second = await reader.read()
    chunks.push(decoder.decode(second.value))
    const third = await reader.read()
    chunks.push(decoder.decode(third.value))
    // The synchronous prefix is flushed before the async boundary resolves.
    expect(chunks.join('')).toContain('start-')
    expect(chunks.join('')).toContain('<!--suspense-->')
    resolveSlow(h('span', null, 'async'))
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(decoder.decode(value))
    }
    expect(chunks.join('')).toBe('<div>start-<!--suspense--><span>async</span>-end</div>')
  })
})

describe('payload', () => {
  test('escapes script-breaking characters', () => {
    const serialized = serializePayload({ text: '</script><script>alert(1)</script>' })
    expect(serialized).not.toContain('</script>')
    expect(serialized).toContain('\\u003c')
    expect(parsePayload<{ text: string }>(serialized)).toEqual({ text: '</script><script>alert(1)</script>' })
  })

  test('parses payloads out of documents', () => {
    const document = renderDocument({ head: '', body: '<p>x</p>', payload: { data: 1 } })
    expect(parsePayload<{ data: number }>(document)).toEqual({ data: 1 })
  })
})

describe('renderDocument', () => {
  test('builds the shell with head, payload and entry', () => {
    const html = renderDocument({
      head: '<title>Test</title>',
      body: '<p>hello</p>',
      payload: { user: 'ada' },
      clientEntry: '/assets/client.js',
      styles: ['/assets/app.css'],
      assets: ['/assets/chunk.js'],
      lang: 'de',
    })
    expect(html.startsWith('<!doctype html><html lang="de">')).toBe(true)
    expect(html).toContain('<meta charset="utf-8">')
    expect(html).toContain('<title>Test</title>')
    expect(html).toContain('<link rel="stylesheet" href="/assets/app.css">')
    expect(html).toContain('<link rel="modulepreload" href="/assets/chunk.js">')
    expect(html).toContain('<div id="app"><p>hello</p></div>')
    expect(html).toContain('id="__ZYRAXON_DATA__"')
    expect(html).toContain('<script type="module" src="/assets/client.js"></script>')
  })

  test('cacheControl builds directives', () => {
    expect(cacheControl({ noStore: true })).toBe('no-store')
    expect(cacheControl({ maxAge: 60, sMaxAge: 600, staleWhileRevalidate: 30, immutable: true })).toBe(
      'public, max-age=60, s-maxage=600, stale-while-revalidate=30, immutable',
    )
    expect(cacheControl({ private: true, maxAge: 0 })).toBe('private, max-age=0')
  })
})

describe('islands', () => {
  test('renderIsland emits hydration markers', () => {
    const counter = defineIsland({
      name: 'Counter',
      client: '/islands/counter.js',
      hydrate: 'visible',
      render: (props) => h('span', null, String(props.start)),
    })
    const html = renderToString(renderIsland(counter, { start: 5 }))
    expect(html).toContain('data-island="Counter"')
    expect(html).toContain('data-hydrate="visible"')
    expect(html).toContain('data-props="{&quot;start&quot;:5}"')
    expect(html).toContain('<span>5</span>')
  })
})

describe('createStartHandler', () => {
  const routes: RouteDef[] = [
    { path: '/', id: 'home', load: () => ({ page: 'home' }) },
    { path: '/users/:id', id: 'user', load: async (context) => ({ id: context.params.id }) },
  ]

  test('renders a route with head, data and payload', async () => {
    resetStartMetrics()
    const handler = createStartHandler({
      routes,
      title: (context) => `User ${context.params.id ?? 'home'}`,
      head: (context) => [{ tag: 'meta', props: { name: 'description', content: `page ${context.url.pathname}` } }],
      render: (context) =>
        h('main', null, h('h1', null, String(context.params.id ?? 'home')), h('pre', null, JSON.stringify(context.data))),
      clientEntry: '/client.js',
      cache: { maxAge: 30 },
    })
    const response = await handler(new Request('https://example.com/users/42?tab=posts'))
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/html')
    expect(response.headers.get('cache-control')).toBe('public, max-age=30')
    expect(response.headers.get('x-zyraxon-render')).toBe('ssr')
    const html = await response.text()
    expect(html).toContain('<title>User 42</title>')
    expect(html).toContain('<meta name="description" content="page /users/42">')
    expect(html).toContain('<h1>42</h1>')
    expect(html).toContain('&quot;id&quot;:&quot;42&quot;')
    const payload = parsePayload<{ params: { id: string }; data: unknown }>(html)!
    expect(payload.params.id).toBe('42')
    expect(payload.data).toEqual({ id: '42' })
    expect(startMetrics().requests).toBe(1)
  })

  test('returns 404 with a custom not-found page', async () => {
    const handler = createStartHandler({
      routes,
      notFound: () => h('h1', null, 'Not here'),
      render: () => h('main', null, 'unused'),
    })
    const response = await handler(new Request('https://example.com/missing'))
    expect(response.status).toBe(404)
    expect(await response.text()).toContain('Not here')
  })

  test('rejects non-GET methods', async () => {
    const handler = createStartHandler({ render: () => h('div', null, 'x') })
    const response = await handler(new Request('https://example.com/', { method: 'POST' }))
    expect(response.status).toBe(405)
    expect(response.headers.get('allow')).toBe('GET, HEAD')
  })

  test('HEAD requests return no body', async () => {
    const handler = createStartHandler({ render: () => h('div', null, 'x') })
    const response = await handler(new Request('https://example.com/', { method: 'HEAD' }))
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('')
  })

  test('middleware runs in order and can short-circuit', async () => {
    const order: string[] = []
    const handler = createStartHandler({
      render: () => h('div', null, 'ok'),
      middleware: [
        async (_context, next) => {
          order.push('first:before')
          const response = await next()
          order.push('first:after')
          return response
        },
        (context) => {
          order.push('second')
          if (context.url.pathname === '/blocked') return new Response('blocked', { status: 403 })
        },
      ],
    })
    await handler(new Request('https://example.com/'))
    expect(order).toEqual(['first:before', 'second', 'first:after'])
    const blocked = await handler(new Request('https://example.com/blocked'))
    expect(blocked.status).toBe(403)
    expect(await blocked.text()).toBe('blocked')
  })

  test('errors become 500 responses', async () => {
    const handler = createStartHandler({
      render: () => {
        throw new Error('render exploded')
      },
    })
    const response = await handler(new Request('https://example.com/'))
    expect(response.status).toBe(500)
    expect(await response.text()).toContain('render exploded')
  })

  test('onError can provide a custom response', async () => {
    const handler = createStartHandler({
      render: () => {
        throw new Error('nope')
      },
      onError: () => new Response('custom error', { status: 503 }),
    })
    const response = await handler(new Request('https://example.com/'))
    expect(response.status).toBe(503)
    expect(await response.text()).toBe('custom error')
  })

  test('streaming mode streams the document', async () => {
    const handler = createStartHandler({
      streaming: true,
      title: 'Streamed',
      render: () => h('main', null, h('h1', null, 'streamed content')),
      clientEntry: '/client.js',
    })
    const response = await handler(new Request('https://example.com/'))
    expect(response.headers.get('x-zyraxon-render')).toBe('stream')
    const html = await response.text()
    expect(html.startsWith('<!doctype html>')).toBe(true)
    expect(html).toContain('<title>Streamed</title>')
    expect(html).toContain('<h1>streamed content</h1>')
    expect(html).toContain('__ZYRAXON_DATA__')
    expect(html.trim().endsWith('</html>')).toBe(true)
  })
})

describe('server functions', () => {
  const secret = 'test-secret'

  test('signs and verifies payloads', async () => {
    const timestamp = Date.now()
    const signature = await signRequest(secret, 'greet', timestamp, '{"name":"ada"}')
    expect(await verifyRequest(secret, 'greet', timestamp, '{"name":"ada"}', signature)).toBe(true)
    expect(await verifyRequest(secret, 'greet', timestamp, '{"name":"eve"}', signature)).toBe(false)
    expect(await verifyRequest('other-secret', 'greet', timestamp, '{"name":"ada"}', signature)).toBe(false)
    const stale = timestamp - 120_000
    const staleSignature = await signRequest(secret, 'greet', stale, '{}')
    expect(await verifyRequest(secret, 'greet', stale, '{}', staleSignature)).toBe(false)
  })

  test('call round-trips through the handler', async () => {
    const greet = createServerFunction<{ name: string }, string>(
      'greet',
      (input) => `hello ${input.name}`,
      { secret },
    )
    const fakeFetch = async (input: any, init?: any) => {
      const request = new Request(typeof input === 'string' ? `https://app.local${input}` : input, init)
      return greet.handle(request)
    }
    expect(await greet.call({ name: 'ada' }, { fetch: fakeFetch as any })).toBe('hello ada')
    expect(greet.path).toBe('/_server/greet')
  })

  test('rejects tampered signatures and wrong methods', async () => {
    const greet = createServerFunction<{ name: string }, string>('greet', (input) => `hi ${input.name}`, { secret })
    const body = '{"name":"ada"}'
    const timestamp = Date.now()
    const signature = await signRequest(secret, 'greet', timestamp, body)
    const tampered = await greet.handle(
      new Request('https://app.local/_server/greet', {
        method: 'POST',
        headers: {
          'x-zyraxon-timestamp': String(timestamp),
          'x-zyraxon-signature': signature,
        },
        body: '{"name":"eve"}',
      }),
    )
    expect(tampered.status).toBe(401)
    const valid = await greet.handle(
      new Request('https://app.local/_server/greet', {
        method: 'POST',
        headers: {
          'x-zyraxon-timestamp': String(timestamp),
          'x-zyraxon-signature': signature,
        },
        body,
      }),
    )
    expect(valid.status).toBe(200)
    expect(await valid.json()).toEqual({ result: 'hi ada' })
    const wrongMethod = await greet.handle(new Request('https://app.local/_server/greet'))
    expect(wrongMethod.status).toBe(405)
  })

  test('handler errors become 500 json', async () => {
    const failing = createServerFunction('fail', () => {
      throw new Error('handler failed')
    }, { secret })
    const timestamp = Date.now()
    const body = 'null'
    const signature = await signRequest(secret, 'fail', timestamp, body)
    const response = await failing.handle(
      new Request('https://app.local/_server/fail', {
        method: 'POST',
        headers: { 'x-zyraxon-timestamp': String(timestamp), 'x-zyraxon-signature': signature },
        body,
      }),
    )
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ error: 'handler failed' })
  })
})
