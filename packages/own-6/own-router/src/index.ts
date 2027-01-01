// Copyright (c) 2027 onelpawarai. All rights reserved.

import { batch, createSignal, getOwner, onCleanup, untrack, type Accessor } from '@zyraxon-ai/own-reactive'
import {
  buildPath,
  compilePath,
  joinPaths,
  matchRoutes,
  rankRoutes,
  type RouteContext,
  type RouteDef,
  type RouteMatch,
  type RouteParams,
} from './match.ts'

export * from './match.ts'

export interface Location {
  pathname: string
  search: string
  hash: string
  query: Record<string, string>
  key: string
}

export interface HistoryAdapter {
  location: () => Location
  push: (to: string, state?: unknown) => void
  replace: (to: string, state?: unknown) => void
  back: () => void
  forward: () => void
  go: (delta: number) => void
  listen: (listener: (location: Location) => void) => () => void
  destroy?: () => void
}

let locationKeys = 0

/** Parse a URL or path into a normalized location object. */
export function parseLocation(to: string, key?: string): Location {
  let pathname = to
  let search = ''
  let hash = ''
  const hashIndex = pathname.indexOf('#')
  if (hashIndex >= 0) {
    hash = pathname.slice(hashIndex)
    pathname = pathname.slice(0, hashIndex)
  }
  const searchIndex = pathname.indexOf('?')
  if (searchIndex >= 0) {
    search = pathname.slice(searchIndex)
    pathname = pathname.slice(0, searchIndex)
  }
  if (!pathname.startsWith('/')) pathname = `/${pathname}`
  pathname = pathname.replace(/\/{2,}/g, '/')
  if (pathname.length > 1 && pathname.endsWith('/')) pathname = pathname.slice(0, -1)
  const query: Record<string, string> = {}
  if (search) {
    for (const [name, value] of new URLSearchParams(search)) query[name] = value
  }
  return { pathname, search, hash, query, key: key ?? `loc-${++locationKeys}` }
}

/** In-memory history — the SSR and test transport. */
export function createMemoryHistory(initial = '/'): HistoryAdapter & { entries: () => Location[] } {
  let entries: Location[] = [parseLocation(initial)]
  let index = 0
  const listeners = new Set<(location: Location) => void>()
  const notify = () => {
    const current = entries[index]!
    for (const listener of [...listeners]) listener(current)
  }
  return {
    location: () => entries[index]!,
    entries: () => [...entries],
    push(to, _state) {
      entries = entries.slice(0, index + 1)
      entries.push(parseLocation(to))
      index = entries.length - 1
      notify()
    },
    replace(to, _state) {
      entries[index] = parseLocation(to)
      notify()
    },
    back() {
      if (index === 0) return
      index--
      notify()
    },
    forward() {
      if (index >= entries.length - 1) return
      index++
      notify()
    },
    go(delta) {
      const next = Math.min(entries.length - 1, Math.max(0, index + delta))
      if (next === index) return
      index = next
      notify()
    },
    listen(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    destroy() {
      listeners.clear()
    },
  }
}

/** Browser history backed by `window.history` (falls back to memory on the server). */
export function createBrowserHistory(win?: any): HistoryAdapter {
  const browser = win ?? (typeof window !== 'undefined' ? window : null)
  if (!browser?.history || typeof browser.addEventListener !== 'function') return createMemoryHistory('/')
  const listeners = new Set<(location: Location) => void>()
  let key = `loc-${++locationKeys}`
  const current = () => parseLocation(browser.location.pathname + browser.location.search + browser.location.hash, key)
  const onPop = () => {
    key = `loc-${++locationKeys}`
    const location = current()
    for (const listener of [...listeners]) listener(location)
  }
  browser.addEventListener('popstate', onPop)
  return {
    location: current,
    push(to) {
      key = `loc-${++locationKeys}`
      browser.history.pushState({ key }, '', to)
      const location = current()
      for (const listener of [...listeners]) listener(location)
    },
    replace(to) {
      key = `loc-${++locationKeys}`
      browser.history.replaceState({ key }, '', to)
      const location = current()
      for (const listener of [...listeners]) listener(location)
    },
    back: () => browser.history.back(),
    forward: () => browser.history.forward(),
    go: (delta) => browser.history.go(delta),
    listen(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    destroy() {
      listeners.clear()
      browser.removeEventListener('popstate', onPop)
    },
  }
}

export interface RedirectSignal {
  readonly __redirect: true
  to: string
  replace: boolean
}

/** Throw from a loader to navigate elsewhere. */
export function redirect(to: string, options?: { replace?: boolean }): never {
  const signal: RedirectSignal = { __redirect: true, to, replace: options?.replace ?? true }
  throw signal
}

export function isRedirect(error: unknown): error is RedirectSignal {
  return typeof error === 'object' && error !== null && (error as RedirectSignal).__redirect === true
}

export type RouterState = 'idle' | 'loading' | 'error'

export interface NavigateOptions {
  replace?: boolean
  state?: unknown
  scroll?: boolean
}

export type BlockHandler = (from: Location, to: Location) => boolean | Promise<boolean>

export interface ScrollAdapter {
  get: () => { x: number; y: number }
  set: (x: number, y: number) => void
}

export interface RouterOptions {
  routes: readonly RouteDef[] | Accessor<readonly RouteDef[]>
  history?: HistoryAdapter
  /** Path prefix stripped before matching. */
  base?: string
  /** Enable scroll restoration with an optional adapter. */
  scrollRestoration?: boolean | ScrollAdapter
  onNavigate?: (location: Location, previous: Location | null) => void
  onError?: (error: unknown, location: Location) => void
  /** Run route loaders (default true). */
  loaders?: boolean
}

export interface Router {
  readonly location: Accessor<Location>
  readonly pathname: Accessor<string>
  readonly query: Accessor<Record<string, string>>
  readonly params: Accessor<RouteParams>
  readonly match: Accessor<RouteMatch | null>
  readonly chain: Accessor<RouteDef[]>
  readonly state: Accessor<RouterState>
  readonly data: Accessor<unknown>
  readonly results: Accessor<unknown[]>
  readonly error: Accessor<unknown>
  readonly history: HistoryAdapter
  navigate: (to: string | number, options?: NavigateOptions) => Promise<boolean>
  back: () => void
  forward: () => void
  isActive: (path: string, options?: { exact?: boolean }) => boolean
  url: (
    path: string,
    params?: Record<string, string | number>,
    query?: Record<string, string | number | undefined>,
  ) => string
  preload: (path: string) => Promise<void>
  block: (handler: BlockHandler) => () => void
  refresh: () => Promise<boolean>
  dispose: () => void
}

function defaultScrollAdapter(): ScrollAdapter | null {
  if (typeof window === 'undefined') return null
  return {
    get: () => ({ x: window.scrollX, y: window.scrollY }),
    set: (x, y) => window.scrollTo(x, y),
  }
}

/**
 * Router with nested route ranking, abortable loaders, redirects, navigation
 * blocking, scroll restoration and preloading. History is pluggable, so the
 * same router runs in SSR, tests and the browser.
 */
export function createRouter(options: RouterOptions): Router {
  const history = options.history ?? createBrowserHistory()
  const routes = options.routes
  const resolveRoutes = () => (typeof routes === 'function' ? (routes as Accessor<readonly RouteDef[]> )() : routes)
  const base = options.base ? parseLocation(options.base).pathname : ''
  const scrollAdapter =
    options.scrollRestoration === false
      ? null
      : options.scrollRestoration === true || options.scrollRestoration === undefined
        ? defaultScrollAdapter()
        : options.scrollRestoration

  const [location, setLocation] = createSignal<Location>(history.location())
  const [state, setState] = createSignal<RouterState>('idle')
  const [data, setData] = createSignal<unknown>(undefined)
  const [results, setResults] = createSignal<unknown[]>([])
  const [error, setError] = createSignal<unknown>(null)

  const stripBase = (pathname: string): string => {
    if (!base) return pathname
    if (pathname === base) return '/'
    return pathname.startsWith(`${base}/`) ? pathname.slice(base.length) : pathname
  }

  const [matchSignal, setMatch] = createSignal<RouteMatch | null>(null)
  const [params, setParams] = createSignal<RouteParams>({})
  const [chainSignal, setChain] = createSignal<RouteDef[]>([])

  const blockers = new Set<BlockHandler>()
  const scrollPositions = new Map<string, { x: number; y: number }>()
  let controller: AbortController | null = null
  let lastKey: string | null = null
  let pendingLoad: Promise<boolean> | null = null

  const saveScroll = () => {
    if (!scrollAdapter) return
    const current = untrack(location)
    scrollPositions.set(current.key, scrollAdapter.get())
  }

  const restoreScroll = (next: Location, isNew: boolean) => {
    if (!scrollAdapter) return
    const saved = scrollPositions.get(next.key)
    if (saved) scrollAdapter.set(saved.x, saved.y)
    else if (isNew) scrollAdapter.set(0, 0)
  }

  const runLoaders = async (match: RouteMatch | null, next: Location): Promise<boolean> => {
    controller?.abort()
    controller = typeof AbortController === 'function' ? new AbortController() : null
    const signal = controller?.signal ?? new AbortController().signal
    if (!match || options.loaders === false) {
      batch(() => {
        setData(() => undefined)
        setResults([])
        setState('idle')
        setError(null)
      })
      return true
    }
    setState('loading')
    const loaded: unknown[] = []
    const context: RouteContext = {
      params: match.params,
      query: next.query,
      path: stripBase(next.pathname),
      signal,
    }
    try {
      for (const entry of match.matches) {
        if (!entry.route.load) continue
        const value = await entry.route.load(context)
        if (signal.aborted) return false
        loaded.push(value)
      }
      if (signal.aborted) return false
      batch(() => {
        setResults(loaded)
        setData(() => loaded[loaded.length - 1])
        setState('idle')
        setError(null)
      })
      return true
    } catch (thrown) {
      if (signal.aborted) return false
      if (isRedirect(thrown)) {
        await navigate(thrown.to, { replace: thrown.replace })
        return true
      }
      batch(() => {
        setError(thrown)
        setState('error')
      })
      options.onError?.(thrown, next)
      return false
    }
  }

  const handle = async (next: Location, isInitial = false): Promise<boolean> => {
    const previous = untrack(location)
    const isNewKey = next.key !== lastKey
    if (!isNewKey && !isInitial) return true
    lastKey = next.key
    if (!isInitial) saveScroll()
    const pathname = stripBase(next.pathname)
    const match = matchRoutes(resolveRoutes(), pathname)
    batch(() => {
      setLocation(next)
      setMatch(match)
      setParams(match?.params ?? {})
      setChain(match?.chain ?? [])
    })
    const ok = await runLoaders(match, next)
    if (ok) restoreScroll(next, !isInitial)
    options.onNavigate?.(next, isInitial ? null : previous)
    return ok
  }

  const navigate = async (to: string | number, navigateOptions?: NavigateOptions): Promise<boolean> => {
    if (typeof to === 'number') {
      history.go(to)
      return true
    }
    const target = parseLocation(to)
    const current = untrack(location)
    for (const blocker of [...blockers]) {
      const allowed = await blocker(current, target)
      if (!allowed) return false
    }
    if (navigateOptions?.replace) history.replace(to, navigateOptions?.state)
    else history.push(to, navigateOptions?.state)
    const pending = pendingLoad
    return pending ? await pending : true
  }

  const unsubscribe = history.listen((next) => {
    pendingLoad = handle(next)
  })
  pendingLoad = handle(history.location(), true)

  const router: Router = {
    location,
    pathname: () => stripBase(location().pathname),
    query: () => location().query,
    params,
    match: matchSignal,
    chain: chainSignal,
    state,
    data,
    results,
    error,
    history,
    navigate,
    back: () => history.back(),
    forward: () => history.forward(),
    isActive: (path, isActiveOptions) => {
      const current = stripBase(untrack(location).pathname)
      const normalized = path.startsWith('/') ? path : `/${path}`
      if (isActiveOptions?.exact) return current === normalized
      return current === normalized || current.startsWith(`${normalized}/`)
    },
    url: (path, urlParams, urlQuery) => {
      const resolved = buildPath(path, urlParams ?? {}, urlQuery)
      if (!base) return resolved
      return resolved === '/' ? base : `${base}${resolved}`
    },
    preload: async (path) => {
      const match = matchRoutes(resolveRoutes(), parseLocation(path).pathname)
      if (!match) return
      for (const entry of match.matches) await entry.route.preload?.()
    },
    block: (handler) => {
      blockers.add(handler)
      return () => blockers.delete(handler)
    },
    refresh: async () => {
      const current = untrack(location)
      return runLoaders(untrack(matchSignal), current)
    },
    dispose: () => {
      unsubscribe()
      controller?.abort()
      history.destroy?.()
    },
  }

  if (getOwner()) onCleanup(() => router.dispose())
  return router
}

export interface QueryOptions {
  key?: string | ((context: RouteContext) => string)
  staleTime?: number
  /** Share results between identical keys (default true). */
  cache?: boolean
}

interface CacheEntry {
  value: unknown
  time: number
  promise?: Promise<unknown>
}

const queryCache = new Map<string, CacheEntry>()

export function clearQueryCache(): void {
  queryCache.clear()
}

export function invalidateQuery(key: string): void {
  queryCache.delete(key)
}

export function queryCacheSize(): number {
  return queryCache.size
}

/**
 * Loader factory with caching, in-flight de-duplication and stale-while-
 * revalidate semantics. Returns a function usable as a route `load`.
 */
export function query<T>(
  fetcher: (context: RouteContext) => T | Promise<T>,
  options?: QueryOptions,
): (context: RouteContext) => Promise<T> {
  return async (context) => {
    const key =
      typeof options?.key === 'function'
        ? options.key(context)
        : options?.key ?? `${context.path}?${JSON.stringify(context.params)}`
    const useCache = options?.cache !== false
    const cached = useCache ? queryCache.get(key) : undefined
    const staleTime = options?.staleTime ?? 0
    if (cached) {
      if (cached.promise) return cached.promise as Promise<T>
      if (Date.now() - cached.time < staleTime) return cached.value as T
    }
    let settle: (value: T) => void = () => {}
    let fail: (error: unknown) => void = () => {}
    const promise = new Promise<T>((resolve, reject) => {
      settle = resolve
      fail = reject
    })
    // Register the in-flight promise before invoking the fetcher so concurrent
    // callers with the same key share one request.
    if (useCache) queryCache.set(key, { value: cached?.value, time: cached?.time ?? 0, promise })
    try {
      const value = await fetcher(context)
      settle(value)
      if (useCache) queryCache.set(key, { value, time: Date.now() })
      return value
    } catch (error) {
      fail(error)
      if (useCache && cached) queryCache.set(key, cached)
      else if (useCache) queryCache.delete(key)
      throw error
    }
  }
}

/** Create a router with routes resolved from an accessor (lazy route tables). */
export function createLazyRouter(
  routes: Accessor<readonly RouteDef[]>,
  options?: Omit<RouterOptions, 'routes'>,
): Router {
  return createRouter({ ...options, routes })
}

export { compilePath }
