// Copyright (c) 2027 onelpawarai. All rights reserved.

export interface RouteParams {
  [key: string]: string | undefined
}

export interface CompiledPath {
  pattern: string
  regex: RegExp
  keys: string[]
  /** Higher wins when several routes match. */
  score: number
  wildcard: boolean
}

export interface RouteContext<P = RouteParams> {
  params: P
  query: Record<string, string>
  path: string
  signal: AbortSignal
}

export interface RouteDef {
  /** Path segment relative to the parent route (`/users/:id`). */
  path: string
  /** Stable id (defaults to the full path). */
  id?: string
  children?: RouteDef[]
  /** Data loader. Throw `redirect()` to change location. */
  load?: (context: RouteContext) => unknown | Promise<unknown>
  /** Optional warm-up hook used by `router.preload`. */
  preload?: () => void | Promise<void>
  /** Arbitrary metadata (title, guards, layout names). */
  meta?: Record<string, unknown>
}

export interface RouteMatch {
  route: RouteDef
  params: RouteParams
  /** Path that matched this route (including parent segments). */
  path: string
  /** Root-to-leaf chain, useful for nested layouts. */
  chain: RouteDef[]
  matches: RouteMatch[]
}

const PARAM = /^:(\w+)(\?)?$/
const WILDCARD = /^\*(?:(\w+))?$/

function normalize(path: string): string {
  if (!path) return '/'
  let result = path
  if (!result.startsWith('/')) result = `/${result}`
  result = result.replace(/\/{2,}/g, '/')
  if (result.length > 1 && result.endsWith('/')) result = result.slice(0, -1)
  return result
}

/** Compile a route pattern into a regex plus a specificity score. */
export function compilePath(pattern: string): CompiledPath {
  const normalized = normalize(pattern)
  const keys: string[] = []
  let score = 0
  let wildcard = false
  let source = ''
  const segments = normalized === '/' ? [] : normalized.slice(1).split('/')
  for (const segment of segments) {
    const param = PARAM.exec(segment)
    if (param) {
      keys.push(param[1]!)
      score += param[2] ? 20 : 30
      source += param[2] ? '(?:/([^/]+))?' : '/([^/]+)'
      continue
    }
    const wild = WILDCARD.exec(segment)
    if (wild) {
      wildcard = true
      // Catch-alls must lose against every concrete match.
      score -= 100
      keys.push(wild[1] ?? 'rest')
      source += '/(.*)'
      continue
    }
    score += 40 + segment.length
    source += `/${segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`
  }
  if (!source) source = '/'
  return {
    pattern: normalized,
    regex: new RegExp(`^${source}/?$`),
    keys,
    score,
    wildcard,
  }
}

/** Match a single pattern against a pathname. */
export function matchPath(pattern: string | CompiledPath, pathname: string): RouteParams | null {
  const compiled = typeof pattern === 'string' ? compilePath(pattern) : pattern
  const match = compiled.regex.exec(normalize(pathname))
  if (!match) return null
  const params: RouteParams = {}
  for (let index = 0; index < compiled.keys.length; index++) {
    const value = match[index + 1]
    params[compiled.keys[index]!] = value === undefined ? undefined : decodeURIComponent(value)
  }
  return params
}

export function joinPaths(base: string, path: string): string {
  if (!path) return normalize(base)
  if (path.startsWith('/')) return normalize(path)
  const normalizedBase = normalize(base)
  return normalize(normalizedBase === '/' ? `/${path}` : `${normalizedBase}/${path}`)
}

export interface RankedMatch {
  route: RouteDef
  params: RouteParams
  path: string
  chain: RouteDef[]
  matches: RouteMatch[]
  score: number
  depth: number
}

function patternSegments(path: string): number {
  return normalize(path)
    .split('/')
    .filter((segment) => segment.length > 0).length
}

function prefixOf(pathname: string, count: number): string {
  const segments = normalize(pathname)
    .split('/')
    .filter((segment) => segment.length > 0)
  return `/${segments.slice(0, count).join('/')}`
}

function collect(
  routes: readonly RouteDef[],
  pathname: string,
  parentPath: string,
  parentSegments: number,
  chain: RouteDef[],
  matches: RouteMatch[],
): RankedMatch[] {
  const results: RankedMatch[] = []
  for (const route of routes) {
    const fullPath = joinPaths(parentPath, route.path)
    const compiled = compilePath(fullPath)
    const segments = parentSegments + patternSegments(route.path)
    // Parents that are prefixes of the request still belong to the chain (for
    // nested layouts), so match their own segment prefix rather than the full path.
    const prefixParams = matchPath(compiled, prefixOf(pathname, segments)) ?? {}
    const nextChain = [...chain, route]
    const entry: RouteMatch = {
      route,
      params: prefixParams,
      path: normalize(fullPath),
      chain: nextChain,
      matches: [],
    }
    const nextMatches = [...matches, entry]
    entry.matches = nextMatches
    const fullParams = matchPath(compiled, pathname)
    if (fullParams) {
      results.push({
        route,
        params: fullParams,
        path: normalize(fullPath),
        chain: nextChain,
        matches: nextMatches,
        score: compiled.score + nextChain.length,
        depth: nextChain.length,
      })
    }
    if (route.children?.length) {
      results.push(...collect(route.children, pathname, fullPath, segments, nextChain, nextMatches))
    }
  }
  return results
}

/** Rank all matching routes; the most specific (deepest, most static) wins. */
export function rankRoutes(routes: readonly RouteDef[], pathname: string): RankedMatch[] {
  const matches = collect(routes, pathname, '/', 0, [], [])
  return matches.sort((a, b) => b.score - a.score || b.depth - a.depth)
}

export function matchRoutes(routes: readonly RouteDef[], pathname: string): RouteMatch | null {
  const [best] = rankRoutes(routes, pathname)
  return best ?? null
}

/** Fill `:params` in a pattern. */
export function buildPath(
  pattern: string,
  params: Record<string, string | number> = {},
  query?: Record<string, string | number | undefined>,
): string {
  const normalized = normalize(pattern)
  const segments = normalized === '/' ? [] : normalized.slice(1).split('/')
  const filled: string[] = []
  for (const segment of segments) {
    const param = PARAM.exec(segment)
    if (param) {
      const value = params[param[1]!]
      if (value === undefined) {
        if (param[2]) continue
        throw new Error(`[own-router] missing required param "${param[1]}" for "${pattern}"`)
      }
      filled.push(encodeURIComponent(String(value)))
      continue
    }
    const wild = WILDCARD.exec(segment)
    if (wild) {
      const value = params[wild[1] ?? 'rest']
      if (value !== undefined) filled.push(String(value).split('/').map(encodeURIComponent).join('/'))
      continue
    }
    filled.push(segment)
  }
  let result = `/${filled.join('/')}`
  if (result === '/') result = '/'
  if (query) {
    const search = new URLSearchParams()
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) search.set(key, String(value))
    }
    const serialized = search.toString()
    if (serialized) result += `?${serialized}`
  }
  return result
}
