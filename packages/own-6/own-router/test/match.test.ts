// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import { buildPath, compilePath, joinPaths, matchPath, matchRoutes, rankRoutes, type RouteDef } from '../src/match.ts'

describe('compilePath and matchPath', () => {
  test('static paths match exactly', () => {
    expect(matchPath('/about', '/about')).toEqual({})
    expect(matchPath('/about', '/about/')).toEqual({})
    expect(matchPath('/about', '/about/team')).toBeNull()
  })

  test('params are decoded', () => {
    expect(matchPath('/users/:id', '/users/42')).toEqual({ id: '42' })
    expect(matchPath('/users/:id', '/users/a%20b')).toEqual({ id: 'a b' })
    expect(matchPath('/users/:id/posts/:postId', '/users/1/posts/2')).toEqual({ id: '1', postId: '2' })
  })

  test('optional params', () => {
    expect(matchPath('/users/:id?', '/users')).toEqual({ id: undefined })
    expect(matchPath('/users/:id?', '/users/7')).toEqual({ id: '7' })
  })

  test('wildcards capture the remainder', () => {
    expect(matchPath('/files/*rest', '/files/a/b/c.txt')).toEqual({ rest: 'a/b/c.txt' })
    expect(matchPath('/files/*', '/files/x')).toEqual({ rest: 'x' })
  })

  test('compiled score favours static segments', () => {
    expect(compilePath('/users/new').score).toBeGreaterThan(compilePath('/users/:id').score)
    expect(compilePath('/users/:id').score).toBeGreaterThan(compilePath('/users/*rest').score)
  })
})

describe('route ranking', () => {
  const routes: RouteDef[] = [
    { path: '/', id: 'home' },
    { path: '/users', id: 'users', children: [{ path: ':id', id: 'user' }, { path: 'new', id: 'new-user' }] },
    { path: '/users/:id/posts', id: 'posts' },
    { path: '/files/*rest', id: 'files' },
    { path: '*notFound', id: 'not-found' },
  ]

  test('prefers static over param routes', () => {
    expect(matchRoutes(routes, '/users/new')!.route.id).toBe('new-user')
    expect(matchRoutes(routes, '/users/42')!.route.id).toBe('user')
  })

  test('nested routes report their chain', () => {
    const match = matchRoutes(routes, '/users/42')!
    expect(match.chain.map((route) => route.id)).toEqual(['users', 'user'])
    expect(match.params).toEqual({ id: '42' })
    expect(match.matches.length).toBe(2)
  })

  test('wildcards act as a catch-all', () => {
    expect(matchRoutes(routes, '/unknown/path')!.route.id).toBe('not-found')
    expect(matchRoutes(routes, '/files/a/b')!.params).toEqual({ rest: 'a/b' })
  })

  test('rankRoutes returns every match sorted by specificity', () => {
    const ranked = rankRoutes(routes, '/users/42')
    expect(ranked[0]!.route.id).toBe('user')
    expect(ranked.map((match) => match.route.id)).toContain('not-found')
  })

  test('joinPaths normalizes', () => {
    expect(joinPaths('/', 'users')).toBe('/users')
    expect(joinPaths('/admin', '/users')).toBe('/users')
    expect(joinPaths('/admin/', 'users/:id')).toBe('/admin/users/:id')
  })
})

describe('buildPath', () => {
  test('fills params and query', () => {
    expect(buildPath('/users/:id', { id: 7 })).toBe('/users/7')
    expect(buildPath('/users/:id', { id: 'a b' })).toBe('/users/a%20b')
    expect(buildPath('/users/:id?', {})).toBe('/users')
    expect(buildPath('/users', {}, { page: 2, sort: 'name', skip: undefined })).toBe('/users?page=2&sort=name')
    expect(buildPath('/files/*rest', { rest: 'a/b' })).toBe('/files/a/b')
  })

  test('throws for missing required params', () => {
    expect(() => buildPath('/users/:id', {})).toThrow(/missing required param/)
  })
})
