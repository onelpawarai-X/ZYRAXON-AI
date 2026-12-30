// Copyright (c) 2026 onelpawarai. All rights reserved.

import { beforeEach, describe, expect, test } from 'bun:test'
import {
  configure,
  createDebug,
  createLogger,
  disable,
  enable,
  enabled,
  formatArgs,
  getMetrics,
  getNamespaces,
  namespaceColor,
  redactValue,
  resetMetrics,
} from '../src/index.ts'

function capture() {
  const lines: string[] = []
  return {
    lines,
    sink: { write: (line: string) => void lines.push(line) },
    text: () => lines.join(''),
  }
}

beforeEach(() => {
  configure({ namespaces: '' })
  resetMetrics()
})

describe('enable patterns', () => {
  test('supports wildcards and skips', () => {
    enable('app:*, -app:noisy')
    expect(enabled('app:http')).toBe(true)
    expect(enabled('app:noisy')).toBe(false)
    expect(enabled('other')).toBe(false)
  })

  test('a lone skip does not enable anything else', () => {
    enable('-app:noisy')
    expect(enabled('app:noisy')).toBe(false)
    expect(enabled('app:http')).toBe(false)
  })

  test('* enables everything and disable clears', () => {
    enable('*')
    expect(enabled('anything')).toBe(true)
    expect(disable()).toBe('*')
    expect(enabled('anything')).toBe(false)
    expect(getNamespaces()).toBe('')
  })

  test('skips win over wildcards regardless of order', () => {
    enable('-db:*, db:*')
    expect(enabled('db:query')).toBe(false)
    expect(enabled('db:')).toBe(false)
  })

  test('exact namespaces only match themselves', () => {
    enable('api')
    expect(enabled('api')).toBe(true)
    expect(enabled('api:http')).toBe(false)
  })
})

describe('formatters', () => {
  test('formats primitives, json and objects', () => {
    expect(formatArgs(['a %s b %d c %j', 'x', 3, { k: 1 }])).toBe('a x b 3 c {"k":1}')
    expect(formatArgs(['100%%'])).toBe('100%')
    expect(formatArgs(['obj %o', { a: 1 }])).toContain('a: 1')
    expect(formatArgs(['%s and %s', 1, 2])).toBe('1 and 2')
    expect(formatArgs(['missing %s %s', 'one'])).toBe('missing one %s')
    expect(formatArgs([{ a: 1 }, 'tail'])).toContain('tail')
    expect(formatArgs([])).toBe('')
  })

  test('does not consume arguments for %%', () => {
    expect(formatArgs(['%d%% done', 50])).toBe('50% done')
  })

  test('handles bigint, floats and circular json', () => {
    expect(formatArgs(['%d', 10n])).toBe('10')
    expect(formatArgs(['%f', '1.5px'])).toBe('1.5')
    const circular: Record<string, unknown> = {}
    circular.self = circular
    expect(formatArgs(['%j', circular])).toBe('[Circular]')
  })
})

describe('createDebug', () => {
  test('writes formatted lines only when enabled', () => {
    const out = capture()
    const log = createDebug('app:test', { sink: out.sink, colors: false })
    log('hidden %d', 1)
    expect(out.text()).toBe('')
    enable('app:*')
    log('visible %d', 2)
    expect(out.text()).toBe('app:test visible 2\n')
  })

  test('adds a diff marker on subsequent lines and tracks metrics', () => {
    const out = capture()
    let now = 1000
    const log = createDebug('svc:diff', { sink: out.sink, colors: false, now: () => now })
    enable('svc:*')
    log('one')
    now = 1250
    log('two')
    expect(out.lines[0]).toBe('svc:diff one\n')
    expect(out.lines[1]).toBe('svc:diff +250ms two\n')
    expect(log.diff()).toBe(0)
    expect(getMetrics().lines).toBe(2)
    expect(getMetrics().namespaces['svc:diff']?.lines).toBe(2)
  })

  test('extend and child keep the namespace hierarchy', () => {
    const out = capture()
    enable('svc:*')
    const parent = createDebug('svc', { sink: out.sink, colors: false })
    parent.extend('http')('child line')
    expect(out.text()).toBe('svc:http child line\n')
    expect(parent.color).toBe(namespaceColor('svc'))
    expect(parent.namespace).toBe('svc')
  })

  test('samples deterministically', () => {
    const out = capture()
    const log = createDebug('sampled', { sink: out.sink, colors: false, sample: 0.25 })
    enable('sampled')
    for (let i = 0; i < 8; i++) log('line %d', i)
    expect(out.lines).toHaveLength(2)
    expect(getMetrics().suppressed).toBe(6)
  })

  test('redacts secrets in rendered text', () => {
    const out = capture()
    enable('sec')
    const log = createDebug('sec', { sink: out.sink, colors: false, redact: [/token=\w+/g, 'hunter2'] })
    log('token=abc123 and hunter2 done')
    expect(out.text()).toContain('token=[redacted]')
    expect(out.text()).toContain('[redacted] done')
    expect(out.text()).not.toContain('abc123')
    expect(out.text()).not.toContain('hunter2')
  })

  test('emits json with redacted fields', () => {
    const out = capture()
    enable('json')
    const log = createDebug('json', {
      sink: out.sink,
      json: true,
      fields: { password: 'secret', nested: { apiKey: 'k', ok: 1 } },
      redactKeys: ['password', 'apikey'],
    })
    log('hello %s', 'world')
    const payload = JSON.parse(out.text())
    expect(payload.msg).toBe('hello world')
    expect(payload.ns).toBe('json')
    expect(payload.fields.password).toBe('[redacted]')
    expect(payload.fields.nested.apiKey).toBe('[redacted]')
    expect(payload.fields.nested.ok).toBe(1)
  })

  test('format errors are contained and counted', () => {
    const out = capture()
    enable('boom')
    const log = createDebug('boom', { sink: out.sink, colors: false })
    const hostile = {
      [Symbol.for('nodejs.util.inspect.custom')]() {
        throw new Error('nope')
      },
    }
    log('%s', hostile)
    expect(out.text()).toContain('[format error: nope]')
    expect(getMetrics().errors).toBe(1)
  })

  test('colors can be forced on', () => {
    const out = capture()
    enable('colored')
    createDebug('colored', { sink: out.sink, colors: true })('hi')
    expect(out.text()).toContain('\u001B[38;5;')
  })
})

describe('createLogger', () => {
  test('filters by level and writes json', () => {
    const out = capture()
    enable('svc:*')
    const log = createLogger('svc:api', { sink: out.sink, json: true, level: 'info', fields: { service: 'api' } })
    log.debug('ignored')
    log.info('started', { port: 8080 })
    log.error('failed', { code: 'E1' })
    const lines = out.lines.map((line) => JSON.parse(line))
    expect(lines).toHaveLength(2)
    expect(lines[0].level).toBe('info')
    expect(lines[0].fields).toEqual({ service: 'api', port: 8080 })
    expect(lines[1].level).toBe('error')
    expect(log.enabled('warn')).toBe(true)
    expect(log.enabled('debug')).toBe(false)
  })

  test('child loggers inherit fields and redact keys', () => {
    const out = capture()
    enable('child')
    const log = createLogger('child', { sink: out.sink, json: true, level: 'debug', redactKeys: ['secret'] })
    log.child({ secret: 'abc', keep: true }).warn('careful')
    const payload = JSON.parse(out.text())
    expect(payload.fields.secret).toBe('[redacted]')
    expect(payload.fields.keep).toBe(true)
  })

  test('does not log when namespace disabled', () => {
    const out = capture()
    const log = createLogger('off', { sink: out.sink, json: true })
    log.error('nope')
    expect(out.text()).toBe('')
    expect(log.enabled()).toBe(false)
  })

  test('human format includes level and fields', () => {
    const out = capture()
    enable('human')
    createLogger('human', { sink: out.sink, colors: false, level: 'debug' }).warn('careful', { a: 1 })
    expect(out.text()).toBe('human WARN careful {"a":1}\n')
  })
})

describe('redactValue', () => {
  test('walks nested structures and bounds depth', () => {
    const value = { a: { password: 'x', list: [{ token: 'y' }] } }
    expect(redactValue(value, ['password', 'token'])).toEqual({
      a: { password: '[redacted]', list: [{ token: '[redacted]' }] },
    })
    let deep: Record<string, unknown> = { end: 1 }
    for (let i = 0; i < 10; i++) deep = { next: deep }
    expect(JSON.stringify(redactValue(deep, []))).toContain('depth-limit')
  })
})
