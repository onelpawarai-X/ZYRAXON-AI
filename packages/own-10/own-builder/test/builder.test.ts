// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterEach, describe, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ZipReader } from '@zyraxon-ai/own-zip'
import { FUSE_MAGIC, FUSE_TABLE, FuseState, readFuses } from '@zyraxon-ai/own-fuses'
import { parseUpdateYaml } from '@zyraxon-ai/own-updater'
import {
  Packager,
  artifactName,
  createAsar,
  createBlockmap,
  extractAsar,
  latestYaml,
  listAsar,
  parseBlockmap,
  readAsarFile,
  serializeBlockmap,
} from '../src/index.ts'

const dirs: string[] = []
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
})

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'own-builder-'))
  dirs.push(dir)
  return dir
}

function appFixture(): string {
  const root = tempDir()
  mkdirSync(join(root, 'resources'), { recursive: true })
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'zyraxon-desktop', version: '1.2.3', main: 'main.js' }))
  writeFileSync(join(root, 'main.js'), 'console.log("hello from main")\n')
  writeFileSync(join(root, 'resources', 'config.json'), '{"theme":"dark"}\n')
  return root
}

const encoder = new TextEncoder()

describe('asar archives', () => {
  test('round-trips files and directories', () => {
    const archive = createAsar([
      { path: 'main.js', data: encoder.encode('console.log(1)') },
      { path: 'resources/config.json', data: encoder.encode('{"a":1}') },
      { path: 'bin/tool', data: encoder.encode('#!/bin/sh'), executable: true },
    ])
    const listing = listAsar(archive)
    expect(listing.map((entry) => entry.path)).toEqual(['bin/tool', 'main.js', 'resources/config.json'])
    expect(listing.find((entry) => entry.path === 'bin/tool')!.executable).toBe(true)
    expect(new TextDecoder().decode(readAsarFile(archive, 'resources/config.json'))).toBe('{"a":1}')
    expect(() => readAsarFile(archive, 'missing.js')).toThrow('no such file')
  })

  test('detects tampering via per-file and block integrity', () => {
    const archive = createAsar([{ path: 'a.txt', data: encoder.encode('payload') }])
    const corrupted = Uint8Array.from(archive)
    corrupted[corrupted.length - 1] = corrupted[corrupted.length - 1]! ^ 0xff
    expect(() => readAsarFile(corrupted, 'a.txt')).toThrow('integrity mismatch')
    expect(new TextDecoder().decode(readAsarFile(corrupted, 'a.txt', false))).not.toBe('payload')
  })

  test('extracts to disk', () => {
    const archive = createAsar([
      { path: 'main.js', data: encoder.encode('x') },
      { path: 'nested/deep/file.txt', data: encoder.encode('deep') },
    ])
    const target = tempDir()
    const written = extractAsar(archive, target)
    expect(written).toHaveLength(2)
    expect(readFileSync(join(target, 'nested/deep/file.txt'), 'utf8')).toBe('deep')
  })

  test('rejects malformed archives', () => {
    expect(() => listAsar(new Uint8Array(4))).toThrow('too small')
    const bogus = new Uint8Array(16)
    new DataView(bogus.buffer).setUint32(0, 9999, true)
    expect(() => listAsar(bogus)).toThrow('invalid header size')
  })
})

describe('blockmaps and metadata', () => {
  test('creates deterministic block checksums', () => {
    const data = new Uint8Array(10)
    const blockmap = createBlockmap([{ name: 'app.zip', data }], 4)
    expect(blockmap.files[0]!.checksums).toHaveLength(3)
    expect(blockmap.files[0]!.checksums[0]).toBe(createHash('sha256').update(data.subarray(0, 4)).digest('hex'))
    expect(parseBlockmap(serializeBlockmap(blockmap))).toEqual(blockmap)
    expect(() => parseBlockmap('{"version":"1","files":[]}')).toThrow('unsupported format')
  })

  test('names artifacts and writes latest.yml consumable by the updater', () => {
    expect(artifactName({ name: 'ZYRAXON', version: '1.0.0', platform: 'darwin', arch: 'arm64', ext: 'zip' })).toBe(
      'ZYRAXON-1.0.0-darwin-arm64.zip',
    )
    const yaml = latestYaml({
      version: '1.0.0',
      artifact: 'ZYRAXON-1.0.0-linux-x64.zip',
      sha512: 'hash==',
      size: 123,
      releaseDate: '2024-01-01T00:00:00.000Z',
    })
    const parsed = parseUpdateYaml(yaml)
    expect(parsed.version).toBe('1.0.0')
    expect(parsed.files[0]).toEqual({ url: 'ZYRAXON-1.0.0-linux-x64.zip', sha512: 'hash==', size: 123 })
  })
})

describe('packager', () => {
  test('builds a directory target with an asar archive', async () => {
    const appDir = appFixture()
    const outDir = tempDir()
    const packager = new Packager()
    const result = await packager.build({ appDir, outDir, name: 'ZYRAXON', version: '1.0.0', platform: 'linux', arch: 'x64' })
    expect(result.asar?.files).toBe(3)
    expect(result.artifacts).toHaveLength(1)
    expect(result.artifacts[0]!.size).toBeGreaterThan(0)
    const staging = result.artifacts[0]!.path
    const archive = new Uint8Array(readFileSync(join(staging, 'app.asar')))
    const listing = listAsar(archive)
    expect(listing.map((entry) => entry.path)).toEqual(['main.js', 'package.json', 'resources/config.json'])
    expect(readdirSync(join(staging, 'app.asar.unpacked'))).toContain('main.js')
    expect(packager.metrics.builds).toBe(1)
  })

  test('builds a zip target with blockmap and latest.yml', async () => {
    const appDir = appFixture()
    const outDir = tempDir()
    const packager = new Packager()
    const result = await packager.build({
      appDir,
      outDir,
      name: 'ZYRAXON',
      version: '1.0.0',
      platform: 'linux',
      arch: 'x64',
      targets: ['zip'],
      releaseDate: new Date('2024-06-01T00:00:00.000Z'),
      stagingPercentage: 40,
    })
    const artifact = result.artifacts[0]!
    expect(artifact.path.endsWith('ZYRAXON-1.0.0-linux-x64.zip')).toBe(true)
    const zip = new Uint8Array(readFileSync(artifact.path))
    const reader = ZipReader.open(zip)
    const names = reader.entries.map((entry) => entry.name)
    expect(names).toContain('app.asar')
    expect(names).toContain('app.asar.unpacked/package.json')
    const archived = new TextDecoder().decode(readAsarFile(reader.read('app.asar'), 'package.json'))
    expect(archived).toContain('zyraxon-desktop')
    expect(readFileSync(`${artifact.path}.blockmap`, 'utf8')).toContain('"version": "2"')
    const latest = parseUpdateYaml(readFileSync(result.latest!, 'utf8'))
    expect(latest.stagingPercentage).toBe(40)
    expect(latest.files[0]!.url).toBe('ZYRAXON-1.0.0-linux-x64.zip')
  })

  test('honours excludes and unpacked-free builds', async () => {
    const appDir = appFixture()
    writeFileSync(join(appDir, 'debug.log'), 'noise')
    const outDir = tempDir()
    const result = await new Packager().build({
      appDir,
      outDir,
      name: 'ZYRAXON',
      version: '1.0.0',
      platform: 'linux',
      arch: 'x64',
      asar: false,
      exclude: ['debug.log'],
    })
    const staging = result.artifacts[0]!.path
    expect(readdirSync(staging)).not.toContain('debug.log')
    expect(readdirSync(staging)).toContain('main.js')
    expect(result.asar).toBeUndefined()
  })

  test('patches fuses on the bundled electron binary', async () => {
    const appDir = appFixture()
    const outDir = tempDir()
    const binaryDir = tempDir()
    const magic = encoder.encode(FUSE_MAGIC)
    const binary = new Uint8Array(magic.length + 2 + FUSE_TABLE.length + 8)
    binary.set(magic, 0)
    binary[magic.length] = 1
    binary[magic.length + 1] = FUSE_TABLE.length
    binary.fill(FuseState.Enable, magic.length + 2, magic.length + 2 + FUSE_TABLE.length)
    const binaryPath = join(binaryDir, 'electron')
    writeFileSync(binaryPath, binary)

    const result = await new Packager().build({
      appDir,
      outDir,
      name: 'ZYRAXON',
      version: '1.0.0',
      platform: 'linux',
      arch: 'x64',
      electronBinary: binaryPath,
      fuses: { RunAsNode: 'disable', OnlyLoadAppFromAsar: 'enable' },
    })
    const staged = readFuses(new Uint8Array(readFileSync(join(result.artifacts[0]!.path, 'electron')))).fuses
    expect(staged.RunAsNode).toBe('disable')
    expect(staged.OnlyLoadAppFromAsar).toBe('enable')
  })

  test('refuses directories without package.json', async () => {
    await expect(
      new Packager().build({ appDir: tempDir(), outDir: tempDir(), name: 'X', version: '1.0.0' }),
    ).rejects.toThrow('no package.json')
  })
})
