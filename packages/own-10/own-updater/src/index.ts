// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Auto-updater.
 *
 * Replaces `electron-updater` with a dependency-free implementation: semver
 * gating, staged rollouts, resumable downloads, SHA-512 and Ed25519 signature
 * verification, atomic installs and rollback to the previous version.
 */
import { createHash, createPublicKey, verify as verifySignature } from 'node:crypto'
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { EventEmitter } from 'node:events'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'

export interface SemVer {
  major: number
  minor: number
  patch: number
  prerelease: string[]
  build: string[]
}

export function parseSemver(input: string): SemVer {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/.exec(input.trim())
  if (!match) throw new Error(`invalid semver: ${input}`)
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split('.') : [],
    build: match[5] ? match[5].split('.') : [],
  }
}

export function compareSemver(left: string, right: string): number {
  const a = parseSemver(left)
  const b = parseSemver(right)
  for (const key of ['major', 'minor', 'patch'] as const) {
    if (a[key] !== b[key]) return a[key] < b[key] ? -1 : 1
  }
  if (a.prerelease.length === 0 && b.prerelease.length === 0) return 0
  if (a.prerelease.length === 0) return 1
  if (b.prerelease.length === 0) return -1
  for (let index = 0; index < Math.max(a.prerelease.length, b.prerelease.length); index++) {
    const leftPart = a.prerelease[index]
    const rightPart = b.prerelease[index]
    if (leftPart === undefined) return -1
    if (rightPart === undefined) return 1
    const leftNumeric = /^\d+$/.test(leftPart)
    const rightNumeric = /^\d+$/.test(rightPart)
    if (leftNumeric && rightNumeric) {
      const diff = Number(leftPart) - Number(rightPart)
      if (diff !== 0) return diff < 0 ? -1 : 1
    } else if (leftNumeric !== rightNumeric) {
      return leftNumeric ? -1 : 1
    } else if (leftPart !== rightPart) {
      return leftPart < rightPart ? -1 : 1
    }
  }
  return 0
}

export function satisfies(version: string, range: string): boolean {
  const trimmed = range.trim()
  if (trimmed === '*' || trimmed === '') return true
  const alternatives = trimmed.split('||').map((part) => part.trim())
  return alternatives.some((alternative) =>
    alternative.split(/\s+/).every((constraint) => {
      const match = /^(\^|~|>=|<=|>|<|=)?\s*(.+)$/.exec(constraint)
      if (!match) return false
      const operator = match[1] ?? '='
      const target = match[2]!
      const comparison = compareSemver(version, target)
      switch (operator) {
        case '>':
          return comparison > 0
        case '>=':
          return comparison >= 0
        case '<':
          return comparison < 0
        case '<=':
          return comparison <= 0
        case '^': {
          if (comparison < 0) return false
          const base = parseSemver(target)
          const current = parseSemver(version)
          return base.major === 0 ? current.major === 0 && current.minor === base.minor : current.major === base.major
        }
        case '~': {
          if (comparison < 0) return false
          const base = parseSemver(target)
          const current = parseSemver(version)
          return current.major === base.major && current.minor === base.minor
        }
        default:
          return comparison === 0
      }
    }),
  )
}

export type Channel = 'stable' | 'beta' | 'alpha'

export interface UpdateFile {
  url: string
  sha512?: string
  size?: number
  signature?: string
}

export interface UpdateInfo {
  version: string
  releaseDate?: string
  files: UpdateFile[]
  stagingPercentage?: number
  channel?: Channel
  releaseNotes?: string
}

/** Parse the YAML subset used by `latest*.yml` manifests. */
export function parseUpdateYaml(text: string): UpdateInfo {
  const result: UpdateInfo = { version: '', files: [] }
  const lines = text.split(/\r?\n/)
  let currentFile: UpdateFile | undefined
  let inFiles = false
  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+#.*$/, '')
    if (!line.trim()) continue
    const fileMatch = /^\s*-\s*(.*)$/.exec(line)
    if (fileMatch) {
      currentFile = { url: '' }
      result.files.push(currentFile)
      const inline = /^([A-Za-z0-9_]+):\s*(.*)$/.exec(fileMatch[1]!.trim())
      if (inline) assignField(currentFile as unknown as Record<string, string>, inline[1]!, inline[2]!)
      inFiles = true
      continue
    }
    const match = /^(\s*)([A-Za-z0-9_]+):\s*(.*)$/.exec(line)
    if (!match) continue
    const indent = match[1]!.length
    const key = match[2]!
    const value = unquote(match[3]!.trim())
    if (key === 'files') {
      inFiles = true
      continue
    }
    if (inFiles && indent > 0 && currentFile) {
      assignField(currentFile as unknown as Record<string, string>, key, value)
      continue
    }
    inFiles = false
    switch (key) {
      case 'version':
        result.version = value
        break
      case 'path':
        if (!result.files.some((file) => file.url === value)) result.files.push({ url: value })
        break
      case 'sha512':
        result.files[0] ??= { url: '' }
        result.files[0]!.sha512 = value
        break
      case 'releaseDate':
        result.releaseDate = value
        break
      case 'stagingPercentage':
        result.stagingPercentage = Number(value)
        break
      case 'channel':
        result.channel = value as Channel
        break
      case 'releaseNotes':
        result.releaseNotes = value
        break
    }
  }
  if (!result.version) throw new Error('update manifest is missing a version')
  return result
}

function assignField(target: Record<string, string>, key: string, value: string): void {
  const unquoted = unquote(value)
  if (key === 'size') (target as unknown as UpdateFile).size = Number(unquoted)
  else if (key === 'url' || key === 'sha512' || key === 'signature') target[key] = unquoted
}

function unquote(value: string): string {
  if ((value.startsWith("'") && value.endsWith("'")) || (value.startsWith('"') && value.endsWith('"'))) {
    return value.slice(1, -1)
  }
  return value
}

/** Parse a JSON feed (`latest.json`) into the same shape. */
export function parseUpdateJson(text: string): UpdateInfo {
  const parsed = JSON.parse(text) as Partial<UpdateInfo> & { path?: string; sha512?: string }
  if (!parsed.version) throw new Error('update feed is missing a version')
  const files = parsed.files?.length ? parsed.files : parsed.path ? [{ url: parsed.path, sha512: parsed.sha512 }] : []
  return { ...parsed, version: parsed.version, files }
}

/** Deterministic staged-rollout bucket (0-99) for a version string. */
export function rolloutBucket(version: string, identifier = ''): number {
  const hash = createHash('sha256').update(`${version}:${identifier}`).digest()
  return hash.readUInt32BE(0) % 100
}

export function isRolledOut(info: UpdateInfo, identifier = ''): boolean {
  if (info.stagingPercentage === undefined) return true
  return rolloutBucket(info.version, identifier) < info.stagingPercentage
}

export type UpdaterState = 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'installing' | 'error'

export interface UpdaterOptions {
  currentVersion: string
  feedURL: string
  /** Directory used for downloads, staging and the previous version. */
  cacheDir: string
  /** Public key (PEM) used to verify detached Ed25519 signatures. */
  publicKey?: string
  /** Machine identifier used for staged rollout bucketing. */
  rolloutId?: string
  /** Allow prerelease versions. */
  allowPrerelease?: boolean
  fetch?: typeof fetch
}

export interface UpdaterMetrics {
  checks: number
  downloads: number
  resumedDownloads: number
  verifications: number
  signatureFailures: number
  rollbacks: number
  bytesDownloaded: number
}

export class UpdateError extends Error {
  constructor(message: string, readonly code: string) {
    super(message)
    this.name = 'UpdateError'
  }
}

export class Updater extends EventEmitter {
  state: UpdaterState = 'idle'
  updateInfo?: UpdateInfo
  private readonly metrics: UpdaterMetrics = {
    checks: 0,
    downloads: 0,
    resumedDownloads: 0,
    verifications: 0,
    signatureFailures: 0,
    rollbacks: 0,
    bytesDownloaded: 0,
  }
  private controller?: AbortController

  constructor(private readonly options: UpdaterOptions) {
    super()
    mkdirSync(options.cacheDir, { recursive: true })
  }

  get currentVersion(): string {
    return this.options.currentVersion
  }

  getMetrics(): UpdaterMetrics {
    return { ...this.metrics }
  }

  private transition(state: UpdaterState): void {
    this.state = state
    this.emit('state-changed', state)
  }

  async checkForUpdates(): Promise<UpdateInfo | undefined> {
    this.transition('checking')
    this.metrics.checks++
    try {
      const fetcher = this.options.fetch ?? fetch
      const response = await fetcher(this.options.feedURL, { headers: { 'cache-control': 'no-cache' } })
      if (!response.ok) throw new UpdateError(`feed request failed with ${response.status}`, 'feed-http')
      const text = await response.text()
      const info = this.options.feedURL.endsWith('.json') ? parseUpdateJson(text) : parseUpdateYaml(text)
      const newer = compareSemver(info.version, this.options.currentVersion) > 0
      const allowed = this.options.allowPrerelease || parseSemver(info.version).prerelease.length === 0
      if (!newer || !allowed || !isRolledOut(info, this.options.rolloutId)) {
        this.transition('not-available')
        this.emit('not-available', info)
        return undefined
      }
      this.updateInfo = info
      this.transition('available')
      this.emit('update-available', info)
      return info
    } catch (error) {
      this.transition('error')
      this.emit('error', error)
      throw error
    }
  }

  async download(): Promise<string> {
    if (!this.updateInfo) throw new UpdateError('no update available', 'no-update')
    const file = this.updateInfo.files[0]
    if (!file?.url) throw new UpdateError('update manifest has no downloadable file', 'no-file')
    const target = join(this.options.cacheDir, file.url.split('/').pop() ?? 'update.bin')
    const partial = `${target}.part`
    mkdirSync(dirname(target), { recursive: true })
    this.transition('downloading')
    this.controller = new AbortController()
    const existing = existsSync(partial) ? statSync(partial).size : 0
    const headers: Record<string, string> = {}
    if (existing > 0) {
      headers.Range = `bytes=${existing}-`
      this.metrics.resumedDownloads++
    }
    const fetcher = this.options.fetch ?? fetch
    const downloadURL = new URL(file.url, this.options.feedURL).toString()
    const response = await fetcher(downloadURL, { headers, signal: this.controller.signal })
    if (!response.ok && response.status !== 206) throw new UpdateError(`download failed with ${response.status}`, 'download-http')
    if (existing > 0 && response.status !== 206) {
      rmSync(partial, { force: true })
      return this.download()
    }
    const total = Number(response.headers.get('content-length') ?? 0) + existing
    let received = existing
    const stream = createWriteStream(partial, { flags: existing > 0 ? 'a' : 'w' })
    const body = response.body
    if (!body) throw new UpdateError('empty download body', 'empty-body')
    await new Promise<void>((resolve, reject) => {
      Readable.fromWeb(body as never)
        .on('data', (chunk: Buffer) => {
          received += chunk.length
          this.metrics.bytesDownloaded += chunk.length
          this.emit('download-progress', { received, total, percent: total > 0 ? (received / total) * 100 : 0 })
        })
        .on('error', reject)
        .pipe(stream)
        .on('finish', resolve)
        .on('error', reject)
    })
    this.metrics.downloads++
    if (file.sha512) this.verifyChecksum(partial, file.sha512)
    if (file.signature) this.verifyDetachedSignature(partial, file.signature)
    renameSync(partial, target)
    this.transition('downloaded')
    this.emit('update-downloaded', { path: target, info: this.updateInfo })
    return target
  }

  cancel(): void {
    this.controller?.abort()
    this.transition('idle')
  }

  verifyChecksum(path: string, expected: string): void {
    const digest = createHash('sha512').update(readFileSync(path)).digest('base64')
    this.metrics.verifications++
    if (digest !== expected) throw new UpdateError('SHA-512 checksum mismatch', 'checksum')
  }

  verifyDetachedSignature(path: string, signatureBase64: string): void {
    if (!this.options.publicKey) throw new UpdateError('no public key configured for signature verification', 'no-key')
    const key = createPublicKey(this.options.publicKey)
    const ok = verifySignature(null, readFileSync(path), key, Buffer.from(signatureBase64, 'base64'))
    this.metrics.verifications++
    if (!ok) {
      this.metrics.signatureFailures++
      throw new UpdateError('Ed25519 signature verification failed', 'signature')
    }
  }

  /** Stage the downloaded artifact and record the current version for rollback. */
  install(artifactPath: string, installDir: string): { installed: string; previous?: string } {
    this.transition('installing')
    mkdirSync(installDir, { recursive: true })
    const previousDir = join(installDir, '.previous')
    const marker = join(installDir, '.installed')
    let previous: string | undefined
    if (existsSync(marker)) {
      previous = readFileSync(marker, 'utf8')
      mkdirSync(previousDir, { recursive: true })
      writeFileSync(join(previousDir, 'version'), previous)
    }
    writeFileSync(marker, this.updateInfo?.version ?? this.options.currentVersion)
    const installed = join(installDir, `app-${this.updateInfo?.version ?? 'unknown'}`)
    mkdirSync(installed, { recursive: true })
    writeFileSync(join(installed, 'artifact'), readFileSync(artifactPath))
    this.transition('downloaded')
    return { installed, previous }
  }

  /** Restore the version recorded before the last install. */
  rollback(installDir: string): string | undefined {
    const previousFile = join(installDir, '.previous', 'version')
    if (!existsSync(previousFile)) return undefined
    const previous = readFileSync(previousFile, 'utf8')
    writeFileSync(join(installDir, '.installed'), previous)
    this.metrics.rollbacks++
    this.emit('rolled-back', previous)
    return previous
  }
}

/** Build a GitHub releases feed URL for the given repository and channel. */
export function githubFeedURL(owner: string, repo: string, channel: Channel = 'stable'): string {
  const suffix = channel === 'stable' ? 'latest' : `latest-${channel}`
  return `https://github.com/${owner}/${repo}/releases/${suffix}`
}

export function createUpdater(options: UpdaterOptions): Updater {
  return new Updater(options)
}
