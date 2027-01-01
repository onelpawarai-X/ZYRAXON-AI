// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import { getProxyForUrl, normalizeProxyUrl, parseProxy, shouldProxy } from '../src/index.ts'

describe('scheme resolution', () => {
  test('http_proxy and https_proxy', () => {
    const env = { http_proxy: 'http://proxy:3128', https_proxy: 'http://secure:3129' }
    expect(getProxyForUrl('http://example.com', env)).toBe('http://proxy:3128')
    expect(getProxyForUrl('https://example.com', env)).toBe('http://secure:3129')
  })

  test('all_proxy fallback', () => {
    expect(getProxyForUrl('https://example.com', { all_proxy: 'socks5://localhost:1080' })).toBe('socks5://localhost:1080')
  })

  test('npm aliases take precedence', () => {
    const env = { npm_config_http_proxy: 'http://npm:1234', http_proxy: 'http://plain:1234' }
    expect(getProxyForUrl('http://example.com', env)).toBe('http://npm:1234')
  })

  test('uppercase variants are honoured', () => {
    expect(getProxyForUrl('https://example.com', { HTTPS_PROXY: 'http://upper:8080' })).toBe('http://upper:8080')
  })

  test('no proxy configured returns undefined', () => {
    expect(getProxyForUrl('https://example.com', {})).toBeUndefined()
  })

  test('empty values are ignored', () => {
    expect(getProxyForUrl('https://example.com', { https_proxy: '' })).toBeUndefined()
  })
})

describe('NO_PROXY matching', () => {
  test('exact host match', () => {
    expect(shouldProxy('example.com', '443', 'example.com')).toBe(false)
    expect(shouldProxy('other.com', '443', 'example.com')).toBe(true)
  })

  test('subdomain suffix match', () => {
    expect(shouldProxy('api.example.com', '443', 'example.com')).toBe(false)
    expect(shouldProxy('api.example.com', '443', '.example.com')).toBe(false)
    expect(shouldProxy('example.com', '443', '.example.com')).toBe(false)
    expect(shouldProxy('badexample.com', '443', 'example.com')).toBe(true)
  })

  test('wildcard entries', () => {
    expect(shouldProxy('api.example.com', '443', '*.example.com')).toBe(false)
    expect(shouldProxy('example.com', '443', '*.example.com')).toBe(false)
    expect(shouldProxy('anything.dev', '80', '*')).toBe(false)
  })

  test('port specific entries', () => {
    expect(shouldProxy('example.com', '8080', 'example.com:8080')).toBe(false)
    expect(shouldProxy('example.com', '9090', 'example.com:8080')).toBe(true)
  })

  test('multiple comma and space separated entries', () => {
    expect(shouldProxy('a.dev', '80', 'b.dev, a.dev')).toBe(false)
    expect(shouldProxy('c.dev', '80', 'a.dev b.dev')).toBe(true)
  })

  test('IP addresses and CIDR blocks', () => {
    expect(shouldProxy('127.0.0.1', '80', '127.0.0.1')).toBe(false)
    expect(shouldProxy('192.168.1.20', '80', '192.168.1.0/24')).toBe(false)
    expect(shouldProxy('192.168.2.20', '80', '192.168.1.0/24')).toBe(true)
    expect(shouldProxy('10.0.0.5', '80', '10.0.0.0/8')).toBe(false)
  })

  test('localhost defaults are respected by callers', () => {
    const env = { http_proxy: 'http://proxy:8080', no_proxy: 'localhost,127.0.0.1' }
    expect(getProxyForUrl('http://localhost:3000/api', env)).toBeUndefined()
    expect(getProxyForUrl('http://example.com', env)).toBe('http://proxy:8080')
  })

  test('IPv6 hosts', () => {
    expect(shouldProxy('::1', '80', '::1')).toBe(false)
    expect(shouldProxy('2001:db8::1', '80', '2001:db8::/32')).toBe(false)
  })

  test('npm no_proxy aliases', () => {
    expect(getProxyForUrl('http://internal.corp', { http_proxy: 'http://p:1', npm_config_noproxy: 'internal.corp' })).toBeUndefined()
  })
})

describe('proxy parsing', () => {
  test('adds a scheme when missing', () => {
    expect(normalizeProxyUrl('proxy:3128')).toBe('http://proxy:3128')
    expect(normalizeProxyUrl('socks5://proxy:1080')).toBe('socks5://proxy:1080')
  })

  test('parses host, port and auth', () => {
    expect(parseProxy('http://user:pass@proxy.local:3128')).toEqual({
      protocol: 'http',
      hostname: 'proxy.local',
      port: 3128,
      auth: { username: 'user', password: 'pass' },
    })
  })

  test('defaults the port by protocol', () => {
    expect(parseProxy('https://proxy.local').port).toBe(443)
    expect(parseProxy('http://proxy.local').port).toBe(80)
  })
})
