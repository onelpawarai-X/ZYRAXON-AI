// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  Store,
  StoreError,
  createStore,
  deletePath,
  getPath,
  setPath,
  validate,
  type SchemaProperty,
} from '../src/index.ts'

const dirs: string[] = []
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
})

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'own-store-'))
  dirs.push(dir)
  return dir
}

interface Config extends Record<string, unknown> {
  theme: string
  window: { width: number; height: number }
  recent: string[]
}

const schema: SchemaProperty = {
  type: 'object',
  required: ['theme'],
  properties: {
    theme: { type: 'string', enum: ['light', 'dark'] },
    window: {
      type: 'object',
      properties: { width: { type: 'integer', minimum: 200 }, height: { type: 'integer', minimum: 200 } },
    },
    recent: { type: 'array', items: { type: 'string' }, maxLength: 3 },
  },
}

describe('path helpers', () => {
  test('get/set/delete nested values', () => {
    const object: Record<string, unknown> = {}
    setPath(object, 'a.b.c', 1)
    expect(object).toEqual({ a: { b: { c: 1 } } })
    expect(getPath(object, 'a.b.c')).toBe(1)
    expect(getPath(object, 'a.missing')).toBeUndefined()
    expect(deletePath(object, 'a.b.c')).toBe(true)
    expect(deletePath(object, 'a.b.c')).toBe(false)
  })
})

describe('validation', () => {
  test('accepts valid data and reports every issue', () => {
    expect(validate({ theme: 'dark' }, schema)).toEqual([])
    const issues = validate({ theme: 'neon', window: { width: 10 }, recent: ['a', 'b', 'c', 'd'] }, schema)
    expect(issues.map((issue) => issue.path)).toEqual(['/theme', '/window/width', '/recent'])
    expect(issues[0]!.message).toContain('must be one of')
    expect(issues[1]!.message).toContain('>= 200')
    expect(issues[2]!.message).toContain('at most 3')
  })

  test('checks required keys and type mismatches', () => {
    const issues = validate({ theme: 5 }, schema)
    expect(issues).toEqual([{ path: '/theme', message: 'expected string but got number' }])
    expect(validate({}, { type: 'object', required: ['theme'] })).toEqual([{ path: '/theme', message: 'is required' }])
  })

  test('supports string patterns and lengths', () => {
    const patternSchema: SchemaProperty = { type: 'string', pattern: '^[a-z]+$', minLength: 2, maxLength: 4 }
    expect(validate('abc', patternSchema)).toEqual([])
    expect(validate('A', patternSchema)).toHaveLength(2)
  })
})

describe('store', () => {
  test('applies defaults and persists to disk atomically', () => {
    const dir = tempDir()
    const store = createStore<Config>({
      cwd: dir,
      name: 'config.json',
      defaults: { theme: 'dark', window: { width: 800, height: 600 }, recent: [] },
      schema,
    })
    expect(store.get('theme')).toBe('dark')
    store.set('window.width', 1200)
    const written = JSON.parse(readFileSync(store.path, 'utf8'))
    expect(written.window.width).toBe(1200)
    expect(store.metrics.writes).toBe(1)
    expect(readdirSync(dir).filter((name) => name.includes('.tmp'))).toEqual([])
  })

  test('reloads persisted data and merges new defaults', () => {
    const dir = tempDir()
    const first = createStore<Config>({ cwd: dir, name: 'c.json', defaults: { theme: 'light', window: { width: 800, height: 600 }, recent: [] } })
    first.set('recent', ['a'])
    const second = createStore<Config>({
      cwd: dir,
      name: 'c.json',
      defaults: { theme: 'light', window: { width: 800, height: 600 }, recent: [], extra: true },
    })
    expect(second.get('recent')).toEqual(['a'])
    expect(second.get('extra')).toBe(true)
  })

  test('rejects invalid writes and invalid defaults', () => {
    const dir = tempDir()
    const store = createStore<Config>({
      cwd: dir,
      name: 'v.json',
      defaults: { theme: 'dark', window: { width: 800, height: 600 }, recent: [] },
      schema,
    })
    expect(() => store.set('theme', 'neon')).toThrow(StoreError)
    expect(() => createStore({ cwd: dir, name: 'bad.json', defaults: { theme: 'neon' }, schema })).toThrow('invalid configuration')
  })

  test('warnOnValidationError keeps the store usable', () => {
    const dir = tempDir()
    const store = createStore({ cwd: dir, name: 'warn.json', defaults: { theme: 'neon' }, schema, warnOnValidationError: true })
    expect(store.get('theme')).toBe('neon')
  })

  test('encrypts with AES-256-GCM', () => {
    const dir = tempDir()
    const store = createStore<Config>({
      cwd: dir,
      name: 'secret.json',
      defaults: { theme: 'dark', window: { width: 800, height: 600 }, recent: [] },
      encryptionKey: 'correct horse battery staple',
    })
    store.set('recent', ['secret-value'])
    const raw = readFileSync(store.path, 'utf8')
    expect(raw).not.toContain('secret-value')
    expect(JSON.parse(raw).encrypted).toBe('aes-256-gcm')

    const reopened = createStore<Config>({
      cwd: dir,
      name: 'secret.json',
      encryptionKey: 'correct horse battery staple',
    })
    expect(reopened.get('recent')).toEqual(['secret-value'])

    const wrongKey = () => createStore<Config>({ cwd: dir, name: 'secret.json', encryptionKey: 'wrong' })
    expect(wrongKey).toThrow()
  })

  test('runs migrations in version order', () => {
    const dir = tempDir()
    writeFileSync(join(dir, 'm.json'), JSON.stringify({ legacyTheme: 'dark' }))
    const store = createStore<Config>({
      cwd: dir,
      name: 'm.json',
      defaults: { theme: 'light', window: { width: 800, height: 600 }, recent: [] },
      migrations: [
        { version: 2, up: (data) => ({ ...data, recent: [] }) },
        { version: 1, up: (data) => ({ ...data, theme: data.legacyTheme ?? 'light' }) },
      ],
    })
    expect(store.get('theme')).toBe('dark')
    expect(store.get('recent')).toEqual([])
    expect(store.metrics.migrations).toBe(2)
  })

  test('emits change events and supports delete/clear', () => {
    const dir = tempDir()
    const store = createStore<Config>({
      cwd: dir,
      name: 'e.json',
      defaults: { theme: 'dark', window: { width: 800, height: 600 }, recent: [] },
    })
    const changes: unknown[] = []
    const all: unknown[] = []
    const offChange = store.onDidChange((change) => changes.push(change))
    store.onDidAnyChange((data) => all.push(data))
    store.set('theme', 'light')
    expect(changes).toEqual([{ key: 'theme', value: 'light', oldValue: 'dark' }])
    store.delete('theme')
    expect(store.has('theme')).toBe(false)
    store.clear()
    expect(store.get('theme')).toBe('dark')
    expect(all.length).toBe(3)
    offChange()
    store.set('theme', 'light')
    expect(changes).toHaveLength(2)
  })

  test('accepts JSONC input and clears invalid files on demand', () => {
    const dir = tempDir()
    writeFileSync(join(dir, 'jsonc.json'), '{\n  // comment\n  "theme": "light",\n}')
    const store = createStore<Config>({ cwd: dir, name: 'jsonc.json' })
    expect(store.get('theme')).toBe('light')

    writeFileSync(join(dir, 'broken.json'), '{not json')
    expect(() => createStore({ cwd: dir, name: 'broken.json' })).toThrow(StoreError)
    const cleared = createStore<Config>({ cwd: dir, name: 'broken.json', clearInvalidConfig: true, defaults: { theme: 'dark', window: { width: 1, height: 1 }, recent: [] } })
    expect(cleared.get('theme')).toBe('dark')
    expect(existsSync(join(dir, 'broken.json'))).toBe(false)
  })

  test('exposes size, snapshot and reload', () => {
    const dir = tempDir()
    const store = new Store<Config>({ cwd: dir, name: 'r.json', defaults: { theme: 'dark', window: { width: 800, height: 600 }, recent: [] } })
    store.set('recent', ['x'])
    expect(store.size).toBeGreaterThan(0)
    const snapshot = store.store
    snapshot.theme = 'mutated'
    expect(store.get('theme')).toBe('dark')

    writeFileSync(store.path, JSON.stringify({ theme: 'light' }))
    expect(store.reload().theme).toBe('light')
    expect(store.metrics.reads).toBeGreaterThan(0)
  })
})
