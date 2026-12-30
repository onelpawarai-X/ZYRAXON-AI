// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Application packager.
 *
 * Replaces `electron-builder` for ZYRAXON desktop releases: asar archives with
 * per-file integrity, app assembly, blockmaps for delta downloads, publish
 * metadata (`latest.yml`), deterministic artifact naming and platform targets
 * (directory and zip) built on `@zyraxon-ai/own-zip`.
 */
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { ZipWriter } from '@zyraxon-ai/own-zip'
import { flipFuses, type FuseMap } from '@zyraxon-ai/own-fuses'

export const ASAR_BLOCK_SIZE = 4 * 1024 * 1024

export interface AsarEntry {
  /** POSIX-style path inside the archive. */
  path: string
  data: Uint8Array
  executable?: boolean
  unpacked?: boolean
}

interface AsarFileHeader {
  size: number
  offset: string
  integrity?: { algorithm: 'SHA256'; hash: string; blockSize: number; blocks: string[] }
  executable?: boolean
  unpacked?: boolean
}

interface AsarDirectoryHeader {
  files: Record<string, AsarFileHeader | AsarDirectoryHeader>
}

export interface AsarListing {
  path: string
  size: number
  executable: boolean
  unpacked: boolean
}

function sha256(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex')
}

function integrityBlocks(data: Uint8Array): { hash: string; blocks: string[] } {
  const blocks: string[] = []
  for (let offset = 0; offset < data.length; offset += ASAR_BLOCK_SIZE) {
    blocks.push(sha256(data.subarray(offset, Math.min(offset + ASAR_BLOCK_SIZE, data.length))))
  }
  return { hash: sha256(data), blocks: blocks.length > 0 ? blocks : [sha256(new Uint8Array(0))] }
}

/** Build an asar archive (Chromium Pickle-compatible header layout). */
export function createAsar(entries: AsarEntry[]): Uint8Array {
  const root: AsarDirectoryHeader = { files: {} }
  const payloads: Uint8Array[] = []
  let offset = 0
  for (const entry of entries) {
    const segments = entry.path.split('/').filter(Boolean)
    if (segments.length === 0) continue
    let directory = root
    for (const segment of segments.slice(0, -1)) {
      const existing = directory.files[segment]
      if (existing && 'files' in existing) directory = existing
      else {
        const created: AsarDirectoryHeader = { files: {} }
        directory.files[segment] = created
        directory = created
      }
    }
    const { hash, blocks } = integrityBlocks(entry.data)
    directory.files[segments[segments.length - 1]!] = {
      size: entry.data.length,
      offset: String(offset),
      integrity: { algorithm: 'SHA256', hash, blockSize: ASAR_BLOCK_SIZE, blocks },
      executable: entry.executable === true ? true : undefined,
      unpacked: entry.unpacked === true ? true : undefined,
    }
    payloads.push(entry.data)
    offset += entry.data.length
  }
  const headerJson = new TextEncoder().encode(JSON.stringify(root))
  const paddedLength = Math.ceil(headerJson.length / 4) * 4
  const headerSize = 4 + 4 + paddedLength
  const archive = new Uint8Array(4 + headerSize + offset)
  const view = new DataView(archive.buffer)
  view.setUint32(0, headerSize, true)
  view.setUint32(4, headerJson.length, true)
  view.setUint32(8, paddedLength, true)
  archive.set(headerJson, 12)
  let cursor = 4 + headerSize
  for (const payload of payloads) {
    archive.set(payload, cursor)
    cursor += payload.length
  }
  return archive
}

export function readAsarHeader(archive: Uint8Array): { header: AsarDirectoryHeader; dataOffset: number } {
  if (archive.length < 12) throw new Error('asar: archive is too small')
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength)
  const headerSize = view.getUint32(0, true)
  const stringSize = view.getUint32(4, true)
  if (headerSize < 8 || 4 + headerSize > archive.length) throw new Error('asar: invalid header size')
  const header = JSON.parse(new TextDecoder().decode(archive.subarray(12, 12 + stringSize))) as AsarDirectoryHeader
  return { header, dataOffset: 4 + headerSize }
}

export function listAsar(archive: Uint8Array): AsarListing[] {
  const { header } = readAsarHeader(archive)
  const result: AsarListing[] = []
  const walk = (directory: AsarDirectoryHeader, prefix: string) => {
    for (const [name, entry] of Object.entries(directory.files)) {
      const path = prefix ? `${prefix}/${name}` : name
      if ('files' in entry) walk(entry, path)
      else result.push({ path, size: entry.size, executable: entry.executable === true, unpacked: entry.unpacked === true })
    }
  }
  walk(header, '')
  return result.sort((left, right) => left.path.localeCompare(right.path))
}

export function readAsarFile(archive: Uint8Array, path: string, verify = true): Uint8Array {
  const { header, dataOffset } = readAsarHeader(archive)
  let directory = header
  const segments = path.split('/')
  for (const segment of segments.slice(0, -1)) {
    const next = directory.files[segment]
    if (!next || !('files' in next)) throw new Error(`asar: no such file: ${path}`)
    directory = next
  }
  const entry = directory.files[segments[segments.length - 1]!]
  if (!entry || 'files' in entry) throw new Error(`asar: no such file: ${path}`)
  if (entry.unpacked) throw new Error(`asar: ${path} is unpacked`)
  const start = dataOffset + Number(entry.offset)
  const data = archive.subarray(start, start + entry.size)
  if (verify && entry.integrity) {
    const expected = entry.integrity
    const { hash, blocks } = integrityBlocks(data)
    if (hash !== expected.hash) throw new Error(`asar: integrity mismatch for ${path}`)
    if (blocks.length !== expected.blocks.length || blocks.some((block, index) => block !== expected.blocks[index])) {
      throw new Error(`asar: block integrity mismatch for ${path}`)
    }
  }
  return data
}

export function extractAsar(archive: Uint8Array, targetDir: string): string[] {
  const listing = listAsar(archive)
  for (const entry of listing) {
    if (entry.unpacked) continue
    const target = join(targetDir, ...entry.path.split('/'))
    mkdirSync(join(target, '..'), { recursive: true })
    writeFileSync(target, readAsarFile(archive, entry.path))
  }
  return listing.map((entry) => entry.path)
}

export interface BlockmapFile {
  name: string
  offset: number
  size: number
  checksums: string[]
}

export interface Blockmap {
  version: '2'
  files: BlockmapFile[]
}

export function createBlockmap(files: { name: string; data: Uint8Array }[], blockSize = ASAR_BLOCK_SIZE): Blockmap {
  return {
    version: '2',
    files: files.map((file) => {
      const checksums: string[] = []
      for (let offset = 0; offset < file.data.length; offset += blockSize) {
        checksums.push(sha256(file.data.subarray(offset, Math.min(offset + blockSize, file.data.length))))
      }
      return { name: file.name, offset: 0, size: file.data.length, checksums }
    }),
  }
}

export function serializeBlockmap(blockmap: Blockmap): string {
  return `${JSON.stringify(blockmap, null, 2)}\n`
}

export function parseBlockmap(text: string): Blockmap {
  const parsed = JSON.parse(text) as Blockmap
  if (parsed.version !== '2' || !Array.isArray(parsed.files)) throw new Error('blockmap: unsupported format')
  return parsed
}

export function artifactName(options: { name: string; version: string; platform: string; arch: string; ext: string }): string {
  return `${options.name}-${options.version}-${options.platform}-${options.arch}.${options.ext}`
}

export interface PublishInfo {
  version: string
  artifact: string
  sha512: string
  size: number
  releaseDate: string
}

export function latestYaml(info: PublishInfo, stagingPercentage?: number): string {
  return [
    `version: ${info.version}`,
    'files:',
    `  - url: ${info.artifact}`,
    `    sha512: ${info.sha512}`,
    `    size: ${info.size}`,
    `releaseDate: '${info.releaseDate}'`,
    ...(stagingPercentage !== undefined ? [`stagingPercentage: ${stagingPercentage}`] : []),
    '',
  ].join('\n')
}

export type Target = 'dir' | 'zip'

export interface BuildOptions {
  appDir: string
  outDir: string
  name: string
  version: string
  platform?: NodeJS.Platform | string
  arch?: string
  targets?: Target[]
  asar?: boolean
  /** Files (relative to appDir) to exclude. */
  exclude?: string[]
  /** Electron binary to patch fuses on (optional). */
  electronBinary?: string
  fuses?: FuseMap
  stagingPercentage?: number
  releaseDate?: Date
}

export interface BuildArtifact {
  target: Target
  path: string
  size: number
  sha512: string
  blockmap?: Blockmap
}

export interface BuildResult {
  artifacts: BuildArtifact[]
  asar?: { path: string; files: number; bytes: number }
  latest?: string
  durationMs: number
}

function collectFiles(root: string, base = root): AsarEntry[] {
  const entries: AsarEntry[] = []
  for (const name of readdirSync(root)) {
    const full = join(root, name)
    const stats = statSync(full)
    if (stats.isDirectory()) {
      entries.push(...collectFiles(full, base))
      continue
    }
    const relativePath = relative(base, full).split(sep).join('/')
    entries.push({
      path: relativePath,
      data: new Uint8Array(readFileSync(full)),
      executable: (stats.mode & 0o111) !== 0,
    })
  }
  return entries.sort((left, right) => left.path.localeCompare(right.path))
}

export class Packager {
  readonly metrics = { builds: 0, files: 0, asarBytes: 0, targets: 0 }

  async build(options: BuildOptions): Promise<BuildResult> {
    const started = performance.now()
    const appDir = options.appDir
    if (!existsSync(join(appDir, 'package.json'))) throw new Error(`packager: ${appDir} has no package.json`)
    const platform = options.platform ?? process.platform
    const arch = options.arch ?? process.arch
    const targets = options.targets ?? ['dir']
    const staging = join(options.outDir, `${options.name}-${options.version}-${platform}-${arch}`)
    rmSync(staging, { recursive: true, force: true })
    mkdirSync(staging, { recursive: true })

    const exclude = new Set(options.exclude ?? [])
    const entries = collectFiles(appDir).filter((entry) => {
      const top = entry.path.split('/')[0]!
      return !exclude.has(top) && !exclude.has(entry.path)
    })

    const result: BuildResult = { artifacts: [], durationMs: 0 }

    if (options.asar !== false) {
      const archive = createAsar(entries)
      const asarPath = join(staging, 'app.asar')
      writeFileSync(asarPath, archive)
      result.asar = { path: asarPath, files: entries.length, bytes: archive.length }
      this.metrics.asarBytes += archive.length
      for (const entry of entries) {
        const target = join(staging, 'app.asar.unpacked', ...entry.path.split('/'))
        mkdirSync(join(target, '..'), { recursive: true })
        writeFileSync(target, entry.data)
      }
    } else {
      for (const entry of entries) {
        const target = join(staging, ...entry.path.split('/'))
        mkdirSync(join(target, '..'), { recursive: true })
        writeFileSync(target, entry.data)
      }
    }

    if (options.electronBinary && options.fuses) {
      const binary = new Uint8Array(readFileSync(options.electronBinary))
      const patched = flipFuses(binary, Object.entries(options.fuses).map(([fuse, state]) => ({ fuse: fuse as never, state: state as never })))
      writeFileSync(join(staging, 'electron'), patched.binary, { mode: 0o755 })
    }

    const releaseDate = options.releaseDate ?? new Date()
    for (const target of targets) {
      if (target === 'dir') {
        result.artifacts.push(this.artifact('dir', staging, staging))
        continue
      }
      if (target === 'zip') {
        const name = artifactName({ name: options.name, version: options.version, platform: String(platform), arch, ext: 'zip' })
        const zipPath = join(options.outDir, name)
        const writer = new ZipWriter()
        for (const entry of collectFiles(staging)) {
          writer.add({ name: entry.path, data: entry.data, method: 'deflate', executable: entry.executable })
        }
        writeFileSync(zipPath, writer.build())
        const artifact = this.artifact('zip', zipPath, staging)
        artifact.blockmap = createBlockmap([{ name, data: new Uint8Array(readFileSync(zipPath)) }])
        writeFileSync(`${zipPath}.blockmap`, serializeBlockmap(artifact.blockmap))
        result.artifacts.push(artifact)
        result.latest = join(options.outDir, 'latest.yml')
        writeFileSync(
          result.latest,
          latestYaml(
            {
              version: options.version,
              artifact: name,
              sha512: artifact.sha512,
              size: artifact.size,
              releaseDate: releaseDate.toISOString(),
            },
            options.stagingPercentage,
          ),
        )
        continue
      }
      throw new Error(`packager: unsupported target ${target}`)
    }

    this.metrics.builds++
    this.metrics.targets += result.artifacts.length
    this.metrics.files += entries.length
    result.durationMs = performance.now() - started
    return result
  }

  private artifact(target: Target, path: string, staging: string): BuildArtifact {
    if (target === 'dir') {
      const files = collectFiles(staging)
      const digest = createHash('sha512')
      for (const file of files) digest.update(file.path).update(String(file.data.length))
      return { target, path, size: files.reduce((sum, file) => sum + file.data.length, 0), sha512: digest.digest('base64') }
    }
    const data = new Uint8Array(readFileSync(path))
    return { target, path, size: data.length, sha512: createHash('sha512').update(data).digest('base64') }
  }
}

export function createPackager(): Packager {
  return new Packager()
}
