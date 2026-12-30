// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterEach, describe, expect, test } from 'bun:test'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  UpdateError,
  Updater,
  compareSemver,
  githubFeedURL,
  isRolledOut,
  parseSemver,
  parseUpdateJson,
  parseUpdateYaml,
  rolloutBucket,
  satisfies,
} from '../src/index.ts'

const cleanups: Array<() => void> = []
afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!()
})

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'own-updater-'))
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

const PAYLOAD = new TextEncoder().encode('zyraxon desktop artifact '.repeat(400))
const PAYLOAD_SHA = createHash('sha512').update(PAYLOAD).digest('base64')

interface Served {
  url: string
  requests: string[]
  ranges: string[]
  close(): void
}

function serveFeed(options: { version?: string; withSignature?: string; staging?: number; failFirstChunk?: boolean } = {}): Served {
  const requests: string[] = []
  const ranges: string[] = []
  const version = options.version ?? '2.0.0'
  const yaml = [
    `version: ${version}`,
    'files:',
    '  - url: app-2.0.0.zip',
    `    sha512: ${PAYLOAD_SHA}`,
    `    size: ${PAYLOAD.length}`,
    ...(options.withSignature ? [`    signature: ${options.withSignature}`] : []),
    ...(options.staging !== undefined ? [`stagingPercentage: ${options.staging}`] : []),
    "releaseDate: '2024-05-01T00:00:00.000Z'",
  ].join('\n')
  const server = Bun.serve({
    port: 0,
    fetch(request) {
      const url = new URL(request.url)
      requests.push(url.pathname)
      if (url.pathname === '/latest.yml') return new Response(yaml, { headers: { 'content-type': 'text/yaml' } })
      if (url.pathname === '/app-2.0.0.zip') {
        const range = request.headers.get('range')
        if (range) {
          ranges.push(range)
          const start = Number(/bytes=(\d+)-/.exec(range)?.[1] ?? 0)
          return new Response(PAYLOAD.subarray(start), {
            status: 206,
            headers: { 'content-length': String(PAYLOAD.length - start) },
          })
        }
        return new Response(PAYLOAD, { headers: { 'content-length': String(PAYLOAD.length) } })
      }
      return new Response('not found', { status: 404 })
    },
  })
  const served: Served = {
    url: `http://127.0.0.1:${server.port}`,
    requests,
    ranges,
    close: () => server.stop(true),
  }
  cleanups.push(() => served.close())
  return served
}

describe('semver', () => {
  test('parses and compares versions', () => {
    expect(parseSemver('v1.2.3-beta.1+build')).toMatchObject({ major: 1, minor: 2, patch: 3, prerelease: ['beta', '1'] })
    expect(compareSemver('1.0.0', '1.0.1')).toBe(-1)
    expect(compareSemver('1.0.0', '1.0.0')).toBe(0)
    expect(compareSemver('1.0.0-beta', '1.0.0')).toBe(-1)
    expect(compareSemver('1.0.0-beta.2', '1.0.0-beta.10')).toBe(-1)
    expect(compareSemver('2.0.0-alpha', '1.9.9')).toBe(1)
    expect(() => parseSemver('nope')).toThrow('invalid semver')
  })

  test('evaluates ranges', () => {
    expect(satisfies('1.2.3', '^1.0.0')).toBe(true)
    expect(satisfies('2.0.0', '^1.0.0')).toBe(false)
    expect(satisfies('1.2.9', '~1.2.0')).toBe(true)
    expect(satisfies('1.3.0', '~1.2.0')).toBe(false)
    expect(satisfies('1.5.0', '>=1.0.0 <2.0.0')).toBe(true)
    expect(satisfies('2.0.0', '>=1.0.0 <2.0.0')).toBe(false)
    expect(satisfies('1.0.0', '2.0.0 || 1.0.0')).toBe(true)
    expect(satisfies('1.0.0', '*')).toBe(true)
    expect(satisfies('0.2.5', '^0.2.0')).toBe(true)
    expect(satisfies('0.3.0', '^0.2.0')).toBe(false)
  })
})

describe('feeds', () => {
  test('parses latest.yml manifests', () => {
    const info = parseUpdateYaml(
      [
        'version: 3.1.4',
        'files:',
        '  - url: ZYRAXON-3.1.4.zip',
        '    sha512: abc==',
        '    size: 2048',
        "releaseDate: '2024-02-02T00:00:00.000Z'",
        'stagingPercentage: 25',
        'channel: beta',
      ].join('\n'),
    )
    expect(info.version).toBe('3.1.4')
    expect(info.files[0]).toEqual({ url: 'ZYRAXON-3.1.4.zip', sha512: 'abc==', size: 2048 })
    expect(info.stagingPercentage).toBe(25)
    expect(info.channel).toBe('beta')
  })

  test('parses legacy path/sha512 manifests', () => {
    const info = parseUpdateYaml('version: 1.0.1\npath: app.zip\nsha512: xyz==')
    expect(info.files[0]).toEqual({ url: 'app.zip', sha512: 'xyz==' })
  })

  test('rejects manifests without a version', () => {
    expect(() => parseUpdateYaml('files: []')).toThrow('missing a version')
    expect(() => parseUpdateJson('{}')).toThrow('missing a version')
  })

  test('parses JSON feeds with files and legacy paths', () => {
    expect(parseUpdateJson(JSON.stringify({ version: '2.0.0', files: [{ url: 'a.zip' }] })).files).toHaveLength(1)
    expect(parseUpdateJson(JSON.stringify({ version: '2.0.0', path: 'b.zip', sha512: 's' })).files[0]).toEqual({ url: 'b.zip', sha512: 's' })
  })

  test('staged rollout is deterministic and bounded', () => {
    const info = { version: '1.2.3', files: [], stagingPercentage: 50 }
    expect(rolloutBucket('1.2.3', 'machine-a')).toBe(rolloutBucket('1.2.3', 'machine-a'))
    expect(isRolledOut(info, 'machine-a')).toBe(isRolledOut(info, 'machine-a'))
    expect(isRolledOut({ ...info, stagingPercentage: 100 }, 'x')).toBe(true)
    expect(isRolledOut({ ...info, stagingPercentage: 0 }, 'x')).toBe(false)
    expect(isRolledOut({ version: '1.0.0', files: [] }, 'x')).toBe(true)
  })

  test('builds GitHub feed URLs per channel', () => {
    expect(githubFeedURL('zyraxon', 'desktop')).toBe('https://github.com/zyraxon/desktop/releases/latest')
    expect(githubFeedURL('zyraxon', 'desktop', 'beta')).toBe('https://github.com/zyraxon/desktop/releases/latest-beta')
  })
})

describe('checking', () => {
  test('reports an available update', async () => {
    const served = serveFeed()
    const updater = new Updater({ currentVersion: '1.0.0', feedURL: `${served.url}/latest.yml`, cacheDir: tempDir() })
    const states: string[] = []
    updater.on('state-changed', (state) => states.push(state))
    const info = await updater.checkForUpdates()
    expect(info?.version).toBe('2.0.0')
    expect(states).toEqual(['checking', 'available'])
    expect(updater.getMetrics().checks).toBe(1)
  })

  test('reports not-available for the same or older version', async () => {
    const served = serveFeed({ version: '1.0.0' })
    const updater = new Updater({ currentVersion: '1.0.0', feedURL: `${served.url}/latest.yml`, cacheDir: tempDir() })
    expect(await updater.checkForUpdates()).toBeUndefined()
    expect(updater.state).toBe('not-available')
  })

  test('skips prereleases unless allowed', async () => {
    const served = serveFeed({ version: '2.0.0-beta.1' })
    const strict = new Updater({ currentVersion: '1.0.0', feedURL: `${served.url}/latest.yml`, cacheDir: tempDir() })
    expect(await strict.checkForUpdates()).toBeUndefined()
    const loose = new Updater({ currentVersion: '1.0.0', feedURL: `${served.url}/latest.yml`, cacheDir: tempDir(), allowPrerelease: true })
    expect((await loose.checkForUpdates())?.version).toBe('2.0.0-beta.1')
  })

  test('surfaces feed errors', async () => {
    const updater = new Updater({ currentVersion: '1.0.0', feedURL: 'http://127.0.0.1:1/latest.yml', cacheDir: tempDir() })
    await expect(updater.checkForUpdates()).rejects.toBeDefined()
    expect(updater.state).toBe('error')
  })
})

describe('downloading', () => {
  test('downloads, verifies and reports progress', async () => {
    const served = serveFeed()
    const cacheDir = tempDir()
    const updater = new Updater({ currentVersion: '1.0.0', feedURL: `${served.url}/latest.yml`, cacheDir })
    await updater.checkForUpdates()
    const progress: number[] = []
    updater.on('download-progress', (event: { percent: number }) => progress.push(event.percent))
    const path = await updater.download()
    expect(readFileSync(path).equals(PAYLOAD)).toBe(true)
    expect(progress.length).toBeGreaterThan(0)
    expect(progress.at(-1)).toBe(100)
    expect(updater.state).toBe('downloaded')
    expect(updater.getMetrics().downloads).toBe(1)
  })

  test('resumes a partial download with a Range request', async () => {
    const served = serveFeed()
    const cacheDir = tempDir()
    const updater = new Updater({ currentVersion: '1.0.0', feedURL: `${served.url}/latest.yml`, cacheDir })
    await updater.checkForUpdates()
    const half = Math.floor(PAYLOAD.length / 2)
    writeFileSync(join(cacheDir, 'app-2.0.0.zip.part'), PAYLOAD.subarray(0, half))
    const path = await updater.download()
    expect(readFileSync(path).equals(PAYLOAD)).toBe(true)
    expect(served.ranges).toEqual([`bytes=${half}-`])
    expect(updater.getMetrics().resumedDownloads).toBe(1)
  })

  test('rejects a checksum mismatch', async () => {
    const served = serveFeed()
    const cacheDir = tempDir()
    const updater = new Updater({ currentVersion: '1.0.0', feedURL: `${served.url}/latest.yml`, cacheDir })
    await updater.checkForUpdates()
    updater.updateInfo!.files[0]!.sha512 = 'wrong=='
    await expect(updater.download()).rejects.toThrow(UpdateError)
  })

  test('verifies Ed25519 signatures', async () => {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519')
    const signature = sign(null, PAYLOAD, privateKey).toString('base64')
    const served = serveFeed({ withSignature: signature })
    const cacheDir = tempDir()
    const updater = new Updater({
      currentVersion: '1.0.0',
      feedURL: `${served.url}/latest.yml`,
      cacheDir,
      publicKey: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    })
    await updater.checkForUpdates()
    const path = await updater.download()
    expect(existsSync(path)).toBe(true)
    expect(updater.getMetrics().verifications).toBeGreaterThan(0)

    const tampered = join(cacheDir, 'tampered.bin')
    writeFileSync(tampered, 'tampered')
    expect(() => updater.verifyDetachedSignature(tampered, signature)).toThrow('signature verification failed')
    expect(updater.getMetrics().signatureFailures).toBe(1)
  })

  test('requires a public key when a signature is present', async () => {
    const served = serveFeed({ withSignature: 'AAAA' })
    const updater = new Updater({ currentVersion: '1.0.0', feedURL: `${served.url}/latest.yml`, cacheDir: tempDir() })
    await updater.checkForUpdates()
    await expect(updater.download()).rejects.toThrow('no public key')
  })

  test('requires a prior check and cancel resets state', async () => {
    const updater = new Updater({ currentVersion: '1.0.0', feedURL: 'http://x/latest.yml', cacheDir: tempDir() })
    await expect(updater.download()).rejects.toThrow('no update available')
    updater.cancel()
    expect(updater.state).toBe('idle')
  })
})

describe('install and rollback', () => {
  test('installs, records the previous version and rolls back', async () => {
    const served = serveFeed()
    const cacheDir = tempDir()
    const installDir = tempDir()
    const updater = new Updater({ currentVersion: '1.0.0', feedURL: `${served.url}/latest.yml`, cacheDir })
    await updater.checkForUpdates()
    const artifact = await updater.download()
    const first = updater.install(artifact, installDir)
    expect(first.installed).toContain('app-2.0.0')
    expect(first.previous).toBeUndefined()

    const second = updater.install(artifact, installDir)
    expect(second.previous).toBe('2.0.0')
    expect(updater.rollback(installDir)).toBe('2.0.0')
    expect(updater.getMetrics().rollbacks).toBe(1)
    expect(updater.rollback(tempDir())).toBeUndefined()
  })
})
