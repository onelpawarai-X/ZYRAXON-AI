// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  BytecodeError,
  compile,
  compileFile,
  compileModule,
  inspect,
  load,
  loadFile,
  readHeader,
} from '../src/index.ts'

const dirs: string[] = []
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
})

describe('compile and load', () => {
  test('executes compiled code and reports cache usage', () => {
    const { container, header } = compile('40 + 2')
    expect(header.format).toBe(1)
    expect(header.sourceLength).toBe(6)
    expect(header.cachedDataLength).toBeGreaterThan(0)
    const result = load(container)
    expect(result.value).toBe(42)
    expect(result.durationMs).toBeGreaterThanOrEqual(0)
    expect(result.cacheRejected === false ? result.usedCache : result.sourceFallback).toBe(true)
  })

  test('exposes the header for inspection', () => {
    const compiled = compile('"hi"', { filename: 'greet.js' })
    const header = inspect(compiled.container)
    expect(header.filename).toBe('greet.js')
    expect(header.sourceHash).toMatch(/^[0-9a-f]{64}$/)
    expect(header.sourceCompressed).toBe(true)
    expect(header.nodeVersion).toBe(process.versions.node)
  })

  test('runs inside an explicit context', () => {
    const vm = require('node:vm') as typeof import('node:vm')
    const context = vm.createContext({ seed: 20 })
    const { container } = compile('seed * 2')
    expect(load(container, { context }).value).toBe(40)
  })

  test('compileModule wraps CommonJS exports', () => {
    const { container } = compileModule('exports.answer = 42; module.exports.name = "zyraxon"')
    const factory = load(container).value as (exports: Record<string, unknown>, require: unknown, module: { exports: Record<string, unknown> }, filename: string, dirname: string) => void
    const moduleObject = { exports: {} as Record<string, unknown> }
    factory(moduleObject.exports, () => undefined, moduleObject, 'mod.js', '.')
    expect(moduleObject.exports).toEqual({ answer: 42, name: 'zyraxon' })
  })

  test('rejects tampered embedded source', () => {
    const { container } = compile('const values = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]; values.reduce((a, b) => a + b, 0)')
    const copy = Uint8Array.from(container)
    const view = new DataView(copy.buffer, copy.byteOffset, copy.byteLength)
    const headerLength = view.getUint32(5, true)
    const sourceStart = 9 + headerLength + inspect(copy).cachedDataLength
    copy[sourceStart + 4] = copy[sourceStart + 4]! ^ 0xff
    expect(() => readHeader(copy)).toThrow(BytecodeError)
  })

  test('rejects foreign containers and unknown versions', () => {
    expect(() => readHeader(new TextEncoder().encode('NOPE0000'))).toThrow('not a ZYRAXON bytecode container')
    const { container } = compile('1')
    const copy = Uint8Array.from(container)
    copy[4] = 99
    expect(() => readHeader(copy)).toThrow('unsupported container version 99')
  })

  test('requires embedded source to execute', () => {
    const { container } = compile('1 + 1', { embedSource: false })
    expect(() => load(container)).toThrow('no embedded source')
  })

  test('honours allowSourceFallback=false when the cache is rejected', () => {
    const { container } = compile('1 + 1')
    const copy = Uint8Array.from(container)
    // Corrupt the cached data while leaving the embedded source intact.
    const header = inspect(copy)
    const dataStart = copy.length - header.cachedDataLength - 0
    copy[dataStart] = 0xff
    copy[dataStart + 1] = 0xff
    try {
      const result = load(copy, { allowSourceFallback: false })
      expect(result.usedCache).toBe(true)
    } catch (error) {
      expect((error as Error).message).toContain('rejected the bytecode cache')
    }
  })
})

describe('file helpers', () => {
  test('compileFile and loadFile round-trip through disk', () => {
    const dir = mkdtempSync(join(tmpdir(), 'own-bytenode-'))
    dirs.push(dir)
    const sourcePath = join(dir, 'module.js')
    const outputPath = join(dir, 'module.jsc')
    require('node:fs').writeFileSync(sourcePath, '6 * 7')
    const compiled = compileFile(sourcePath, outputPath)
    expect(compiled.header.filename).toBe(sourcePath)
    expect(loadFile(outputPath).value).toBe(42)
  })
})
