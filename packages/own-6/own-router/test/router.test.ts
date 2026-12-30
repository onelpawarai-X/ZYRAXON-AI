// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import { createEffect, createRoot } from '@zyraxon-ai/own-reactive'
import {
  clearQueryCache,
  createMemoryHistory,
  createRouter,
  parseLocation,
  query,
  queryCacheSize,
  redirect,
  type RouteDef,
  type ScrollAdapter,
} from '../src/index.ts'

const wait = (ms = 5) => new Promise<void>((resolve) => setTimeout(resolve, ms))

function makeRoutes(log: string[] = []): RouteDef[] {
  return [
    { path: '/', id: 'home', load: () => 'home' },
    {
      path: '/users',
      id: 'users',
      load: async () => {
        log.push('users')
        return { section: 'users' }
      },
      children: [
        { path: '', id: 'users-index', load: () => 'users-index' },
        {
          path: ':id',
          id: 'user',
          load: async (context) => {
            log.push(`user:${context.params.id}`)
            return { id: context.params.id, tab: context.query.tab ?? 'profile' }
          },
        },
      ],
    },
    { path: '/admin', id: 'admin', load: () => redirect('/login') },
    { path: '/boom', id: 'boom', load: () => { throw new Error('loader failed') } },
    { path: '*rest', id: 'not-found', load: () => 'not-found' },
  ]
}

describe('parseLocation', () => {
  test('splits pathname, search, hash and query', () => {
    const location = parseLocation('/users/1?tab=posts&page=2#top')
    expect(location.pathname).toBe('/users/1')
    expect(location.search).toBe('?tab=posts&page=2')
    expect(location.hash).toBe('#top')
    expect(location.query).toEqual({ tab: 'posts', page: '2' })
    expect(location.key.startsWith('loc-')).toBe(true)
  })

  test('normalizes duplicate and trailing slashes', () => {
    expect(parseLocation('//users//1/').pathname).toBe('/users/1')
  })
})

describe('memory history', () => {
  test('push, replace, back and forward notify listeners', () => {
    const history = createMemoryHistory('/start')
    const seen: string[] = []
    const off = history.listen((location) => seen.push(location.pathname))
    history.push('/a')
    history.push('/b')
    history.replace('/c')
    history.back()
    history.forward()
    off()
    history.push('/d')
    // replace() rewrites the current entry, so back() lands on /a.
    expect(seen).toEqual(['/a', '/b', '/c', '/a', '/c'])
    expect(history.location().pathname).toBe('/d')
    expect(history.entries().map((entry) => entry.pathname)).toEqual(['/start', '/a', '/c', '/d'])
  })

  test('go clamps to bounds', () => {
    const history = createMemoryHistory('/a')
    history.push('/b')
    history.go(-10)
    expect(history.location().pathname).toBe('/a')
    history.go(10)
    expect(history.location().pathname).toBe('/b')
  })
})

describe('createRouter', () => {
  test('resolves the initial location and loader data', async () => {
    const router = createRoot(() => createRouter({ routes: makeRoutes(), history: createMemoryHistory('/users/7') }))
    await wait()
    expect(router.pathname()).toBe('/users/7')
    expect(router.params()).toEqual({ id: '7' })
    expect(router.data()).toEqual({ id: '7', tab: 'profile' })
    expect(router.results().length).toBe(2)
    expect(router.chain().map((route) => route.id)).toEqual(['users', 'user'])
    expect(router.state()).toBe('idle')
  })

  test('navigate updates location, params and data', async () => {
    const log: string[] = []
    const history = createMemoryHistory('/')
    const router = createRoot(() => createRouter({ routes: makeRoutes(log), history }))
    await wait()
    expect(router.data()).toBe('home')
    const ok = await router.navigate('/users/9?tab=posts')
    expect(ok).toBe(true)
    expect(router.pathname()).toBe('/users/9')
    expect(router.query()).toEqual({ tab: 'posts' })
    expect(router.data()).toEqual({ id: '9', tab: 'posts' })
    expect(log).toEqual(['users', 'user:9'])
  })

  test('unmatched routes resolve to null with a catch-all', async () => {
    const router = createRoot(() =>
      createRouter({ routes: [{ path: '/only', id: 'only' }], history: createMemoryHistory('/missing') }),
    )
    await wait()
    expect(router.match()).toBeNull()
    expect(router.data()).toBeUndefined()
    expect(router.params()).toEqual({})
  })

  test('loader errors surface in state and error', async () => {
    const errors: unknown[] = []
    const router = createRoot(() =>
      createRouter({
        routes: makeRoutes(),
        history: createMemoryHistory('/boom'),
        onError: (error) => errors.push(error),
      }),
    )
    await wait()
    expect(router.state()).toBe('error')
    expect((router.error() as Error).message).toBe('loader failed')
    expect(errors.length).toBe(1)
  })

  test('redirects thrown by loaders navigate', async () => {
    const router = createRoot(() => createRouter({ routes: makeRoutes(), history: createMemoryHistory('/admin') }))
    await wait(10)
    expect(router.pathname()).toBe('/login')
    expect(router.data()).toBe('not-found')
  })

  test('loaders are aborted when a new navigation starts', async () => {
    const signals: AbortSignal[] = []
    const routes: RouteDef[] = [
      {
        path: '/slow/:id',
        load: async (context) => {
          signals.push(context.signal)
          await wait(30)
          return context.params.id
        },
      },
    ]
    const router = createRoot(() =>
      createRouter({ routes, history: createMemoryHistory('/slow/1'), loaders: true }),
    )
    await wait()
    const navigation = router.navigate('/slow/2')
    await wait()
    expect(signals.length).toBe(2)
    expect(signals[0]!.aborted).toBe(true)
    await navigation
    expect(router.data()).toBe('2')
  })

  test('blockers can cancel navigation', async () => {
    const router = createRoot(() =>
      createRouter({ routes: makeRoutes(), history: createMemoryHistory('/') }),
    )
    await wait()
    const unblock = router.block((_from, to) => to.pathname !== '/users/1')
    expect(await router.navigate('/users/1')).toBe(false)
    expect(router.pathname()).toBe('/')
    unblock()
    expect(await router.navigate('/users/1')).toBe(true)
    expect(router.pathname()).toBe('/users/1')
  })

  test('isActive and url helpers', async () => {
    const router = createRoot(() =>
      createRouter({ routes: makeRoutes(), history: createMemoryHistory('/users/1') }),
    )
    await wait()
    expect(router.isActive('/users')).toBe(true)
    expect(router.isActive('/users', { exact: true })).toBe(false)
    expect(router.isActive('/users/1', { exact: true })).toBe(true)
    expect(router.url('/users/:id', { id: 5 }, { tab: 'posts' })).toBe('/users/5?tab=posts')
  })

  test('preload runs route preload hooks', async () => {
    const calls: string[] = []
    const routes: RouteDef[] = [
      { path: '/lazy', preload: async () => { calls.push('lazy') } },
    ]
    const router = createRoot(() =>
      createRouter({ routes, history: createMemoryHistory('/') }),
    )
    await router.preload('/lazy')
    expect(calls).toEqual(['lazy'])
  })

  test('scroll restoration stores and restores positions', async () => {
    let position = { x: 0, y: 0 }
    const scrolls: Array<{ x: number; y: number }> = []
    const adapter: ScrollAdapter = {
      get: () => position,
      set: (x, y) => {
        position = { x, y }
        scrolls.push({ x, y })
      },
    }
    const history = createMemoryHistory('/')
    const router = createRoot(() =>
      createRouter({ routes: makeRoutes(), history, scrollRestoration: adapter }),
    )
    await wait()
    position = { x: 0, y: 400 }
    await router.navigate('/users/1')
    expect(scrolls.at(-1)).toEqual({ x: 0, y: 0 })
    await router.navigate(-1)
    await wait()
    expect(scrolls.at(-1)).toEqual({ x: 0, y: 400 })
  })

  test('reactive consumers observe route changes', async () => {
    const router = createRoot(() =>
      createRouter({ routes: makeRoutes(), history: createMemoryHistory('/') }),
    )
    const seen: string[] = []
    createRoot(() => createEffect(() => seen.push(router.pathname())))
    await wait()
    await router.navigate('/users/3')
    expect(seen).toEqual(['/', '/users/3'])
  })

  test('refresh re-runs the current loader', async () => {
    let calls = 0
    const routes: RouteDef[] = [{ path: '/', load: () => ++calls }]
    const router = createRoot(() =>
      createRouter({ routes, history: createMemoryHistory('/') }),
    )
    await wait()
    expect(router.data()).toBe(1)
    await router.refresh()
    expect(router.data()).toBe(2)
  })

  test('base paths are stripped for matching and preserved in urls', async () => {
    const router = createRoot(() =>
      createRouter({
        routes: makeRoutes(),
        history: createMemoryHistory('/app/users/4'),
        base: '/app',
      }),
    )
    await wait()
    expect(router.pathname()).toBe('/users/4')
    expect(router.params()).toEqual({ id: '4' })
    expect(router.url('/users/:id', { id: 1 })).toBe('/app/users/1')
  })
})

describe('query cache', () => {
  test('caches results and de-duplicates in-flight loads', async () => {
    clearQueryCache()
    let calls = 0
    const load = query(
      async (context) => {
        calls++
        await wait()
        return `data:${context.params.id}`
      },
      { staleTime: 1000 },
    )
    const context = { params: { id: '1' }, query: {}, path: '/x', signal: new AbortController().signal }
    const [first, second] = await Promise.all([load(context), load(context)])
    expect(first).toBe('data:1')
    expect(second).toBe('data:1')
    expect(calls).toBe(1)
    expect(queryCacheSize()).toBe(1)
    await load(context)
    expect(calls).toBe(1)
  })

  test('staleTime controls revalidation', async () => {
    clearQueryCache()
    let calls = 0
    const load = query(
      async () => {
        calls++
        return calls
      },
      { key: 'counter', staleTime: 20 },
    )
    const context = { params: {}, query: {}, path: '/y', signal: new AbortController().signal }
    expect(await load(context)).toBe(1)
    expect(await load(context)).toBe(1)
    await wait(30)
    expect(await load(context)).toBe(2)
  })
})
