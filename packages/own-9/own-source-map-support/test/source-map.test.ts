// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  decodeMappings,
  decodeVlq,
  defaultRetrieveSourceMap,
  inlineSourceMap,
  install,
  isInstalled,
  mapStackTrace,
  parseFrame,
  SourceMapConsumer,
  StackMapper,
  uninstall,
} from '../src/index.ts'

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

/** Minimal VLQ encoder so tests can build maps without a bundler. */
function encodeVlq(value: number): string {
  let vlq = value < 0 ? (-value << 1) | 1 : value << 1
  let out = ''
  do {
    let digit = vlq & 31
    vlq >>>= 5
    if (vlq > 0) digit |= 32
    out += BASE64[digit]
  } while (vlq > 0)
  return out
}

function encodeMappings(rows: number[][]): string {
  let sourceIndex = 0
  let originalLine = 0
  let originalColumn = 0
  return rows
    .map((row) => {
      let generatedColumn = 0
      const parts: string[] = []
      for (let index = 0; index < row.length; index += 4) {
        const [genCol, srcIndex, origLine, origCol] = row.slice(index, index + 4) as [number, number, number, number]
        let segment = encodeVlq(genCol - generatedColumn)
        generatedColumn = genCol
        segment += encodeVlq(srcIndex - sourceIndex)
        sourceIndex = srcIndex
        segment += encodeVlq(origLine - originalLine)
        originalLine = origLine
        segment += encodeVlq(origCol - originalColumn)
        originalColumn = origCol
        parts.push(segment)
      }
      return parts.join(',')
    })
    .join(';')
}

describe('VLQ decoding', () => {
  test('decodes single values', () => {
    expect(decodeVlq('A', 0)).toEqual({ value: 0, index: 1 })
    expect(decodeVlq('C', 0)).toEqual({ value: 1, index: 1 })
    expect(decodeVlq('D', 0)).toEqual({ value: -1, index: 1 })
    expect(decodeVlq('gB', 0)).toEqual({ value: 16, index: 2 })
  })

  test('rejects invalid input', () => {
    expect(() => decodeVlq('!', 0)).toThrow(RangeError)
    expect(() => decodeVlq('g', 0)).toThrow(RangeError)
  })

  test('decodeMappings handles empty lines', () => {
    const lines = decodeMappings('AAAA;;AAAA')
    expect(lines).toHaveLength(3)
    expect(lines[1]).toEqual([])
    expect(lines[0]![0]).toEqual({ generatedColumn: 0, sourceIndex: 0, originalLine: 0, originalColumn: 0 })
  })

  test('decodeMappings accumulates deltas', () => {
    const mappings = encodeMappings([[0, 0, 0, 0, 10, 0, 2, 5]])
    const lines = decodeMappings(mappings)
    expect(lines[0]).toEqual([
      { generatedColumn: 0, sourceIndex: 0, originalLine: 0, originalColumn: 0 },
      { generatedColumn: 10, sourceIndex: 0, originalLine: 2, originalColumn: 5 },
    ])
  })
})

describe('SourceMapConsumer', () => {
  const map = {
    version: 3,
    file: 'out.js',
    sourceRoot: 'webpack:///src',
    sources: ['a.ts', 'b.ts'],
    names: ['handler'],
    sourcesContent: ['const a = 1', 'const b = 2'],
    mappings: encodeMappings([
      [0, 0, 0, 0],
      [0, 1, 4, 2],
    ]),
  }

  test('maps generated positions to originals', () => {
    const consumer = new SourceMapConsumer(map)
    expect(consumer.originalPositionFor({ line: 1, column: 0 })).toEqual({
      source: 'webpack:///src/a.ts',
      line: 1,
      column: 0,
      name: undefined,
    })
    expect(consumer.originalPositionFor({ line: 2, column: 0 })).toMatchObject({ source: 'webpack:///src/b.ts', line: 5, column: 2 })
  })

  test('unmapped lines and columns return empty positions', () => {
    const consumer = new SourceMapConsumer(map)
    expect(consumer.originalPositionFor({ line: 9, column: 0 })).toEqual({})
    expect(consumer.originalPositionFor({ line: 1, column: -1 })).toEqual({})
  })

  test('finds the closest preceding segment', () => {
    const consumer = new SourceMapConsumer({
      version: 3,
      sources: ['a.ts'],
      mappings: encodeMappings([[0, 0, 0, 0, 20, 0, 3, 0]]),
    })
    expect(consumer.originalPositionFor({ line: 1, column: 25 })).toMatchObject({ line: 4 })
    expect(consumer.originalPositionFor({ line: 1, column: 5 })).toMatchObject({ line: 1 })
  })

  test('exposes sourcesContent', () => {
    const consumer = new SourceMapConsumer(map)
    expect(consumer.sourceContentFor(0)).toBe('const a = 1')
    expect(consumer.sourceContentFor(5)).toBeUndefined()
  })

  test('supports indexed maps with sections', () => {
    const consumer = new SourceMapConsumer({
      version: 3,
      sections: [
        { offset: { line: 0, column: 0 }, map: { version: 3, sources: ['one.ts'], mappings: encodeMappings([[0, 0, 0, 0]]) } },
        { offset: { line: 10, column: 0 }, map: { version: 3, sources: ['two.ts'], mappings: encodeMappings([[0, 0, 7, 1]]) } },
      ],
    })
    expect(consumer.originalPositionFor({ line: 1, column: 0 })).toMatchObject({ source: 'one.ts', line: 1 })
    expect(consumer.originalPositionFor({ line: 11, column: 0 })).toMatchObject({ source: 'two.ts', line: 8, column: 1 })
    expect(consumer.lineCount).toBeGreaterThan(10)
  })

  test('accepts JSON strings and rejects bad versions', () => {
    expect(new SourceMapConsumer(JSON.stringify(map)).map.file).toBe('out.js')
    expect(() => new SourceMapConsumer({ version: 2, sources: [], mappings: '' } as never)).toThrow(TypeError)
  })
})

describe('stack frames', () => {
  test('parseFrame extracts function, file and position', () => {
    expect(parseFrame('    at handler (/app/out.js:12:5)')).toEqual({
      raw: '    at handler (/app/out.js:12:5)',
      functionName: 'handler',
      file: '/app/out.js',
      line: 12,
      column: 5,
    })
    expect(parseFrame('    at /app/out.js:1:1')).toMatchObject({ file: '/app/out.js', line: 1, column: 1 })
    expect(parseFrame('Error: boom')).toBeUndefined()
  })

  test('mapStackTrace rewrites mapped frames only', () => {
    const stack = ['Error: boom', '    at handler (/app/out.js:1:0)', '    at other (/app/unknown.js:1:1)'].join('\n')
    const mapped = mapStackTrace(stack, {
      retrieveSourceMap: (file) =>
        file === '/app/out.js'
          ? { url: file, map: { version: 3, sources: ['src/a.ts'], mappings: encodeMappings([[0, 0, 9, 3]]) } }
          : undefined,
    })
    expect(mapped).toContain('at handler (src/a.ts:10:3)')
    expect(mapped).toContain('at other (/app/unknown.js:1:1)')
    expect(mapped.split('\n')[0]).toBe('Error: boom')
  })

  test('metrics track mapped and missed frames', () => {
    const mapper = new StackMapper({
      retrieveSourceMap: (file) =>
        file === 'x' ? { url: 'x', map: { version: 3, sources: ['a.ts'], mappings: 'AAAA' } } : undefined,
    })
    mapper.map('    at a (x:1:0)\n    at b (y:1:0)')
    expect(mapper.metrics.frames).toBe(2)
    expect(mapper.metrics.mapped).toBe(1)
    expect(mapper.metrics.misses).toBe(1)
  })

  test('cache can be cleared and disabled', () => {
    let calls = 0
    const mapper = new StackMapper({
      cache: false,
      retrieveSourceMap: () => {
        calls++
        return undefined
      },
    })
    mapper.mapLine('    at a (x:1:0)')
    mapper.mapLine('    at a (x:1:0)')
    expect(calls).toBe(2)
    mapper.clearCache()
  })
})

describe('retrieval', () => {
  test('reads sidecar maps and inline maps from disk', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sms-'))
    try {
      const jsFile = join(dir, 'out.js')
      writeFileSync(jsFile, 'console.log(1)\n//# sourceMappingURL=out.js.map\n')
      writeFileSync(
        join(dir, 'out.js.map'),
        JSON.stringify({ version: 3, sources: ['src/in.ts'], mappings: 'AAAA', sourcesContent: ['let x'] }),
      )
      const result = defaultRetrieveSourceMap(jsFile)
      expect(result?.map.sources).toEqual(['src/in.ts'])

      const inlineFile = join(dir, 'inline.js')
      const inlineMap = Buffer.from(JSON.stringify({ version: 3, sources: ['i.ts'], mappings: 'AAAA' })).toString('base64')
      writeFileSync(inlineFile, `console.log(2)\n//# sourceMappingURL=data:application/json;base64,${inlineMap}\n`)
      expect(inlineSourceMap(`//# sourceMappingURL=data:application/json;base64,${inlineMap}`)?.sources).toEqual(['i.ts'])
      expect(defaultRetrieveSourceMap(inlineFile)?.map.sources).toEqual(['i.ts'])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('missing files return undefined', () => {
    expect(defaultRetrieveSourceMap('/definitely/not/here.js')).toBeUndefined()
  })
})

describe('install', () => {
  test('hooks prepareStackTrace and restores it', () => {
    const original = Error.prepareStackTrace
    const mapper = install({
      retrieveSourceMap: () => ({ url: 'self', map: { version: 3, sources: ['mapped.ts'], mappings: 'AAAA' } }),
    })
    expect(isInstalled()).toBe(true)
    expect(install()).toBe(mapper)
    const stack = new Error('boom').stack ?? ''
    expect(stack).toContain('Error: boom')
    uninstall()
    expect(isInstalled()).toBe(false)
    Error.prepareStackTrace = original
  })
})
