// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import {
  isRawSourceMap,
  isSourceMapRetrieverResult,
  normalizeOptions,
  normalizeRetrieverResult,
  type SourceMapSupportOptions,
} from '../src/index.ts'

const map = { version: 3, sources: ['a.ts'], mappings: 'AAAA' }

describe('guards', () => {
  test('accepts valid maps and rejects broken ones', () => {
    expect(isRawSourceMap(map)).toBe(true)
    expect(isRawSourceMap({ ...map, version: '3' })).toBe(true)
    expect(isRawSourceMap({ ...map, sections: [{ offset: { line: 0, column: 0 }, map }] })).toBe(true)
    expect(isRawSourceMap(null)).toBe(false)
    expect(isRawSourceMap({})).toBe(false)
    expect(isRawSourceMap({ version: 3, mappings: 'AAAA' })).toBe(false)
    expect(isRawSourceMap({ ...map, sources: [1] })).toBe(false)
    expect(isRawSourceMap({ version: 3, mappings: '', sections: [{}] })).toBe(false)
  })

  test('validates retriever results', () => {
    expect(isSourceMapRetrieverResult({ url: 'a.map', map: '{}' })).toBe(true)
    expect(isSourceMapRetrieverResult({ url: 1, map: '{}' })).toBe(false)
    expect(isSourceMapRetrieverResult('{}')).toBe(false)
  })
})

describe('normalization', () => {
  test('normalizes retriever results', () => {
    expect(normalizeRetrieverResult({ url: 'u', map: 'm' })).toEqual({ url: 'u', map: 'm' })
    expect(normalizeRetrieverResult('{"version":3}')).toEqual({ url: '', map: '{"version":3}' })
    expect(normalizeRetrieverResult(42)).toBeNull()
  })

  test('normalizes unknown option bags', () => {
    const retrieve = (source: string) => ({ url: source, map: '{}' })
    const filter = (path: string) => path.endsWith('.js')
    const options: SourceMapSupportOptions = normalizeOptions({
      retrieveSourceMap: retrieve,
      handleUncaughtExceptions: true,
      environment: 'node',
      filter,
      ignored: 1,
    })
    expect(options.retrieveSourceMap).toBe(retrieve)
    expect(options.handleUncaughtExceptions).toBe(true)
    expect(options.environment).toBe('node')
    expect(options.filter).toBe(filter)
    expect(Object.keys(options)).toEqual(['retrieveSourceMap', 'handleUncaughtExceptions', 'environment', 'filter'])
    expect(normalizeOptions('nope')).toEqual({})
    expect(normalizeOptions({ environment: 'wat' })).toEqual({})
  })
})
