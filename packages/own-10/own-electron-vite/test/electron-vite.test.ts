// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  DevServer,
  ElectronBuilder,
  defineConfig,
  envDefines,
  externalPackages,
  resolveConfig,
  resolveEntryPath,
} from '../src/index.ts'

const dirs: string[] = []
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
})

function fixture(): string {
  const root = mkdtempSync(join(tmpdir(), 'own-evite-'))
  dirs.push(root)
  mkdirSync(join(root, 'src'), { recursive: true })
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ name: 'fixture-app', version: '1.0.0', dependencies: { 'left-pad': '1.0.0' }, devDependencies: { typescript: '5.0.0' } }),
  )
  writeFileSync(
    join(root, 'src', 'main.ts'),
    [
      "import { readFileSync } from 'node:fs'",
      "import leftPad from 'left-pad'",
      'export const started = () => leftPad("ok", 5)',
      'export const env = import.meta.env.ZYRAXON_MODE',
      'void readFileSync',
    ].join('\n'),
  )
  writeFileSync(join(root, 'src', 'preload.ts'), 'export const api = { ping: () => 1 }\n')
  return root
}

describe('config resolution', () => {
  test('resolves entries, out dirs and externals', () => {
    const root = fixture()
    const resolved = resolveConfig(
      {
        root,
        main: { entry: 'src/main.ts' },
        preload: { entry: 'src/preload.ts' },
      },
      { ZYRAXON_MODE: 'test' },
    )
    expect(resolved.targets.map((target) => target.name)).toEqual(['main', 'preload'])
    const main = resolved.targets[0]!
    expect(main.entry).toBe(join(root, 'src/main.ts'))
    expect(main.outfile.endsWith('index.mjs')).toBe(true)
    expect(main.external).toContain('left-pad')
    expect(main.external).toContain('typescript')
    expect(main.define['import.meta.env.ZYRAXON_MODE']).toBe('"test"')
    expect(resolved.targets[1]!.outfile.endsWith('index.cjs')).toBe(true)
  })

  test('honours externalizeDeps=false and per-target externals', () => {
    const root = fixture()
    const resolved = resolveConfig(
      { root, externalizeDeps: false, main: { entry: 'src/main.ts', external: ['sharp'] } },
      {},
    )
    expect(resolved.targets[0]!.external).toEqual(['sharp'])
  })

  test('requires at least one target', () => {
    expect(() => resolveConfig({ root: fixture() }, {})).toThrow('at least one of main, preload or renderer')
  })

  test('collects dependency names and env defines', () => {
    const root = fixture()
    expect(externalPackages(root).sort()).toEqual(['left-pad', 'typescript'])
    const defines = envDefines({ ZYRAXON_A: '1', VITE_B: '2', OTHER: '3' })
    expect(defines['import.meta.env.ZYRAXON_A']).toBe('"1"')
    expect(defines['process.env.VITE_B']).toBe('"2"')
    expect(defines['import.meta.env.OTHER']).toBeUndefined()
  })

  test('defineConfig and resolveEntryPath helpers', () => {
    expect(defineConfig({ main: { entry: 'a' } })).toEqual({ main: { entry: 'a' } })
    expect(resolveEntryPath('/root', 'src/a.ts')).toBe('/root/src/a.ts')
    expect(resolveEntryPath('/root', '/abs/a.ts')).toBe('/abs/a.ts')
  })
})

describe('build', () => {
  test('bundles main and preload with real Bun.build', async () => {
    const root = fixture()
    const builder = new ElectronBuilder()
    const result = await builder.build(
      {
        root,
        main: { entry: 'src/main.ts' },
        preload: { entry: 'src/preload.ts' },
      },
      { ZYRAXON_MODE: 'production' },
    )
    const main = result.artifacts.find((artifact) => artifact.target === 'main')!
    expect(main).toBeDefined()
    expect(main.bytes).toBeGreaterThan(0)
    const mainSource = readFileSync(main.path, 'utf8')
    expect(mainSource).toContain('production')
    expect(mainSource).toContain('left-pad')
    const manifest = JSON.parse(readFileSync(join(root, 'dist', 'main', 'package.json'), 'utf8'))
    expect(manifest.main).toBe('index.mjs')
    expect(builder.metrics.builds).toBe(2)
    expect(builder.metrics.files).toBeGreaterThan(0)
  })

  test('warns about missing entries', async () => {
    const root = fixture()
    const builder = new ElectronBuilder()
    const result = await builder.build({ root, main: { entry: 'src/missing.ts' } }, {})
    expect(result.warnings[0]).toContain('missing entry')
    expect(result.artifacts).toHaveLength(0)
  })

  test('surfaces bundler failures through an injected build system', async () => {
    const root = fixture()
    const builder = new ElectronBuilder({
      system: {
        build: async () => ({ success: false, logs: [{ message: 'syntax error' }], outputs: [] }),
      },
    })
    await expect(builder.build({ root, main: { entry: 'src/main.ts' } }, {})).rejects.toThrow('build failed for main')
  })

  test('emits commonjs format when requested', async () => {
    const root = fixture()
    const builder = new ElectronBuilder()
    const result = await builder.build({ root, main: { entry: 'src/main.ts', format: 'cjs' } }, {})
    expect(result.artifacts[0]!.path.endsWith('index.cjs')).toBe(true)
    expect(JSON.parse(readFileSync(join(root, 'dist', 'main', 'package.json'), 'utf8')).type).toBe('commonjs')
  })
})

describe('dev server', () => {
  test('builds, launches and restarts on change', async () => {
    const root = fixture()
    const spawned: string[] = []
    const killed: number[] = []
    const server = new DevServer({
      config: { root, main: { entry: 'src/main.ts' } },
      env: { ZYRAXON_MODE: 'dev' },
      debounceMs: 10,
      spawn: (entry) => {
        spawned.push(entry)
        return {
          pid: spawned.length,
          kill: () => killed.push(spawned.length),
        }
      },
    })
    await server.start()
    expect(spawned).toHaveLength(1)
    expect(server.metrics.builds).toBe(1)

    writeFileSync(join(root, 'src', 'main.ts'), 'export const changed = true\n')
    const deadline = Date.now() + 5000
    while (server.metrics.restarts === 0 && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 25))
    expect(server.metrics.restarts).toBeGreaterThan(0)
    expect(spawned.length).toBeGreaterThan(1)
    expect(killed.length).toBeGreaterThan(0)

    await server.stop()
    expect(server.isStopped).toBe(true)
  })
})
