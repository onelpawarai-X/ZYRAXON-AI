// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import {
  decodeDataUri,
  decodeVlq,
  extractSourceMappingURL,
  install,
  mapCallSite,
  mapStackTrace,
  parseStackFrame,
  SourceMapCache,
  SourceMapConsumer,
  type CallSiteLike,
  type RawSourceMap,
} from '../src/index.ts'

const SIMPLE: RawSourceMap = {
  version: 3,
  file: 'gen.js',
  sourceRoot: 'webpack:///src',
  sources: ['orig.ts'],
  sourcesContent: ['export function add(x) {\n  return x + 1\n}\n'],
  names: ['add'],
  mappings: 'AAAA;AACAA',
}

function dataUri(map: RawSourceMap): string {
  return `data:application/json;base64,${Buffer.from(JSON.stringify(map)).toString('base64')}`
}

describe('decodeVlq', () => {
  test('decodes positive, negative and multi-digit values', () => {
    expect(decodeVlq('A', 0)).toEqual({ value: 0, next: 1 })
    expect(decodeVlq('C', 0)).toEqual({ value: 1, next: 1 })
    expect(decodeVlq('D', 0)).toEqual({ value: -1, next: 1 })
    expect(decodeVlq('U', 0)).toEqual({ value: 10, next: 1 })
    expect(decodeVlq('gB', 0)).toEqual({ value: 16, next: 2 })
    expect(decodeVlq('AACA', 1)).toEqual({ value: 0, next: 2 })
    expect(decodeVlq('AACA', 2)).toEqual({ value: 1, next: 3 })
  })

  test('rejects invalid characters and truncation', () => {
    expect(() => decodeVlq('A!', 1)).toThrow('invalid base64 VLQ')
    expect(() => decodeVlq('g', 0)).toThrow('unexpected end')
  })
})

describe('SourceMapConsumer', () => {
  test('maps generated positions to originals', () => {
    const consumer = new SourceMapConsumer(SIMPLE)
    expect(consumer.sources).toEqual(['webpack:///src/orig.ts'])
    expect(consumer.originalPositionFor({ line: 1, column: 0 })).toEqual({
      source: 'webpack:///src/orig.ts',
      line: 1,
      column: 0,
      name: null,
    })
    expect(consumer.originalPositionFor({ line: 2, column: 12 })).toEqual({
      source: 'webpack:///src/orig.ts',
      line: 2,
      column: 0,
      name: 'add',
    })
    expect(consumer.originalPositionFor({ line: 9, column: 0 })).toEqual({
      source: null,
      line: null,
      column: null,
      name: null,
    })
    expect(consumer.metrics.hits).toBe(2)
    expect(consumer.metrics.lookups).toBe(3)
    expect(consumer.metrics.segments).toBe(2)
  })

  test('finds the closest preceding segment on a line', () => {
    const consumer = new SourceMapConsumer({
      version: 3,
      sources: ['a.ts'],
      names: [],
      mappings: 'AAAA,UACK',
    })
    expect(consumer.originalPositionFor({ line: 1, column: 3 }).column).toBe(0)
    expect(consumer.originalPositionFor({ line: 1, column: 10 }).column).toBe(5)
    expect(consumer.originalPositionFor({ line: 1, column: 99 }).column).toBe(5)
  })

  test('resolves absolute and URL sources against the root', () => {
    const consumer = new SourceMapConsumer({
      version: 3,
      sourceRoot: 'https://cdn.example.com/src',
      sources: ['a.ts', '/abs/b.ts', 'webpack://x/c.ts'],
      mappings: 'AAAA',
    })
    expect(consumer.sources).toEqual([
      'https://cdn.example.com/src/a.ts',
      '/abs/b.ts',
      'webpack://x/c.ts',
    ])
  })

  test('supports indexed maps with section offsets', () => {
    const consumer = new SourceMapConsumer({
      version: 3,
      sources: [],
      mappings: '',
      sections: [
        { offset: { line: 0, column: 0 }, map: SIMPLE },
        {
          offset: { line: 2, column: 4 },
          map: { version: 3, sources: ['second.ts'], names: [], mappings: 'AAAA' },
        },
      ],
    })
    expect(consumer.sources).toEqual(['webpack:///src/orig.ts', 'second.ts'])
    expect(consumer.originalPositionFor({ line: 1, column: 0 }).source).toBe('webpack:///src/orig.ts')
    const second = consumer.originalPositionFor({ line: 3, column: 4 })
    expect(second.source).toBe('second.ts')
    expect(second.line).toBe(1)
    expect(consumer.originalPositionFor({ line: 2, column: 0 }).source).toBe('webpack:///src/orig.ts')
  })

  test('exposes source content and iterates mappings', () => {
    const consumer = new SourceMapConsumer(SIMPLE)
    expect(consumer.sourceContentFor('webpack:///src/orig.ts')).toContain('export function add')
    expect(consumer.sourceContentFor('missing.ts')).toBeNull()
    const mappings: string[] = []
    consumer.eachMapping((mapping) => mappings.push(`${mapping.generatedLine}:${mapping.generatedColumn}`))
    expect(mappings).toEqual(['1:0', '2:0'])
  })

  test('rejects unsupported versions and invalid mappings', () => {
    expect(() => new SourceMapConsumer({ ...SIMPLE, version: 2 })).toThrow('unsupported source map version')
    expect(() => new SourceMapConsumer({ ...SIMPLE, mappings: 'A!' })).toThrow('invalid base64 VLQ')
  })
})

describe('retrieval', () => {
  test('extracts inline, file and data URIs', () => {
    expect(extractSourceMappingURL('let a=1\n//# sourceMappingURL=gen.js.map')).toEqual({
      url: 'gen.js.map',
      kind: 'file',
    })
    expect(extractSourceMappingURL('//# sourceMappingURL=data:application/json;base64,AAAA')?.kind).toBe(
      'inline-base64',
    )
    expect(extractSourceMappingURL('/*# sourceMappingURL=data:application/json,{} */')?.kind).toBe('inline-uri')
    expect(extractSourceMappingURL('let a=1')).toBeNull()
  })

  test('decodes base64 and percent-encoded data URIs', () => {
    expect(decodeDataUri(dataUri(SIMPLE))).toContain('webpack:///src')
    expect(decodeDataUri('data:application/json,%7B%22a%22%3A1%7D')).toBe('{"a":1}')
    expect(() => decodeDataUri('http://example.com')).toThrow('not a data URI')
  })

  test('caches maps from inline, external and missing sources', () => {
    const files = new Map<string, string>([
      ['/app/inline.js', `code();\n//# sourceMappingURL=${dataUri(SIMPLE)}`],
      ['/app/external.js', 'code();\n//# sourceMappingURL=maps/external.js.map'],
      ['/app/maps/external.js.map', JSON.stringify(SIMPLE)],
      ['/app/broken.js', 'code();\n//# sourceMappingURL=broken.map'],
      ['/app/broken.map', '{not json'],
      ['/app/none.js', 'code();'],
    ])
    const cache = new SourceMapCache({ readFile: (path) => files.get(path) ?? null, maxEntries: 2 })

    expect(cache.get('/app/inline.js')?.sources).toEqual(['webpack:///src/orig.ts'])
    expect(cache.get('/app/inline.js')?.sources).toEqual(['webpack:///src/orig.ts'])
    expect(cache.metrics.hits).toBe(1)
    expect(cache.get('/app/external.js')?.sources).toEqual(['webpack:///src/orig.ts'])
    expect(cache.get('/app/broken.js')).toBeNull()
    expect(cache.get('/app/none.js')).toBeNull()
    expect(cache.get('/app/missing.js')).toBeNull()
    expect(cache.metrics.mapsLoaded).toBe(2)
    expect(cache.metrics.mapErrors).toBe(1)

    expect(cache.metrics.misses).toBe(5)
    expect(cache.metrics.evictions).toBeGreaterThan(0)
    expect(cache.size).toBeLessThanOrEqual(2)

    cache.clear()
    expect(cache.size).toBe(0)
  })

  test('parses maps from text and supports custom path resolution', () => {
    const consumer = SourceMapCache.parse(JSON.stringify(SIMPLE))
    expect(consumer.file).toBe('gen.js')
    const cache = new SourceMapCache({
      readFile: (path) => (path === '/custom/out.map' ? JSON.stringify(SIMPLE) : path === '/app/a.js' ? '//# sourceMappingURL=out.map' : null),
      resolvePath: () => '/custom/out.map',
    })
    expect(cache.get('/app/a.js')?.sources).toEqual(['webpack:///src/orig.ts'])
  })
})

describe('stack traces', () => {
  test('parses frames in all V8 shapes', () => {
    expect(parseStackFrame('    at add (/app/gen.js:2:12)')).toEqual({
      raw: '    at add (/app/gen.js:2:12)',
      functionName: 'add',
      file: '/app/gen.js',
      line: 2,
      column: 12,
    })
    expect(parseStackFrame('    at /app/gen.js:1:1')).toMatchObject({ functionName: null, line: 1, column: 1 })
    expect(parseStackFrame('Error: boom')).toBeNull()
  })

  test('rewrites mappable frames and leaves the rest untouched', () => {
    const files = new Map<string, string>([
      ['/app/gen.js', `code();\n//# sourceMappingURL=${dataUri(SIMPLE)}`],
    ])
    const cache = new SourceMapCache({ readFile: (path) => files.get(path) ?? null })
    const stack = [
      'Error: boom',
      '    at add (/app/gen.js:2:12)',
      '    at Object.<anonymous> (/app/gen.js:1:1)',
      '    at processTicksAndRejections (node:internal/process/task_queues:95:5)',
    ].join('\n')
    const mapped = mapStackTrace(stack, { cache })
    expect(mapped.split('\n')[0]).toBe('Error: boom')
    expect(mapped).toContain('at add (webpack:///src/orig.ts:2:1)')
    expect(mapped).toContain('at Object.<anonymous> (webpack:///src/orig.ts:1:1)')
    expect(mapped).toContain('node:internal/process/task_queues:95:5')
  })

  test('respects the include filter', () => {
    const files = new Map<string, string>([
      ['/app/gen.js', `code();\n//# sourceMappingURL=${dataUri(SIMPLE)}`],
    ])
    const cache = new SourceMapCache({ readFile: (path) => files.get(path) ?? null })
    const stack = 'Error: x\n    at add (/app/gen.js:2:12)'
    expect(mapStackTrace(stack, { cache, include: () => false })).toContain('/app/gen.js:2:12')
  })

  test('maps CallSite objects and falls back when unmapped', () => {
    const files = new Map<string, string>([
      ['/app/gen.js', `code();\n//# sourceMappingURL=${dataUri(SIMPLE)}`],
    ])
    const cache = new SourceMapCache({ readFile: (path) => files.get(path) ?? null })
    const callSite = (file: string | null, line: number | null, column: number | null, isEval = false): CallSiteLike => ({
      getFileName: () => file,
      getLineNumber: () => line,
      getColumnNumber: () => column,
      getFunctionName: () => 'run',
      isEval: () => isEval,
    })
    expect(mapCallSite(callSite('/app/gen.js', 2, 13), cache)).toEqual({
      fileName: 'webpack:///src/orig.ts',
      lineNumber: 2,
      columnNumber: 1,
      functionName: 'add',
    })
    expect(mapCallSite(callSite('/app/other.js', 1, 1), cache)).toMatchObject({ fileName: '/app/other.js' })
    expect(mapCallSite(callSite('/app/gen.js', 1, 1, true), cache)).toMatchObject({ fileName: '/app/gen.js' })
    expect(mapCallSite(callSite(null, null, null), cache)).toMatchObject({ fileName: null })
  })

  test('install prepares a mapped stack and restores the previous handler', () => {
    const files = new Map<string, string>([
      ['/app/gen.js', `code();\n//# sourceMappingURL=${dataUri(SIMPLE)}`],
    ])
    const cache = new SourceMapCache({ readFile: (path) => files.get(path) ?? null })
    const before = (Error as unknown as Record<string, unknown>).prepareStackTrace
    const restore = install({ cache })
    const prepare = (Error as unknown as Record<string, unknown>).prepareStackTrace as (
      error: Error,
      sites: CallSiteLike[],
    ) => string
    expect(typeof prepare).toBe('function')
    const output = prepare(new TypeError('boom'), [
      {
        getFileName: () => '/app/gen.js',
        getLineNumber: () => 2,
        getColumnNumber: () => 13,
        getFunctionName: () => 'run',
        isEval: () => false,
      },
    ])
    expect(output).toBe('TypeError: boom\n    at add (webpack:///src/orig.ts:2:1)')
    restore()
    expect((Error as unknown as Record<string, unknown>).prepareStackTrace).toBe(before)
  })
})
