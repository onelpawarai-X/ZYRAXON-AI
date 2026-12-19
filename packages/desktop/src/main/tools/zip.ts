// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Minimal streaming ZIP reader/writer used by the tool-pack pipeline.
 *
 * Packs reach ~200 MB, so neither side may hold an archive in memory: the
 * writer deflates each source file chunk by chunk, and the reader inflates each
 * entry straight to its destination file. Everything here is format-level
 * (local headers, data descriptors, central directory), so the same code runs
 * in the pack builder under Bun and in the Electron main process.
 */

import { createHash } from "node:crypto"
import { createReadStream, createWriteStream } from "node:fs"
import { chmod, mkdir, open, readFile, rename, rm, stat, symlink, type FileHandle } from "node:fs/promises"
import { dirname, resolve, sep } from "node:path"
import { Readable, Transform, Writable } from "node:stream"
import { pipeline } from "node:stream/promises"
import { createDeflateRaw, createInflateRaw } from "node:zlib"

const LOCAL_HEADER = 0x04034b50
const DATA_DESCRIPTOR = 0x08074b50
const CENTRAL_HEADER = 0x02014b50
const END_OF_CENTRAL = 0x06054b50

const STORE = 0
const DEFLATE = 8

const FLAG_DATA_DESCRIPTOR = 0x0008
const FLAG_UTF8 = 0x0800

const S_IFMT = 0o170000
const S_IFLNK = 0o120000

/** Extensions that deflate cannot improve, so they are stored as-is. */
const STORED_EXTENSIONS = new Set([
  ".7z",
  ".aac",
  ".avif",
  ".br",
  ".bz2",
  ".flac",
  ".gif",
  ".gz",
  ".ico",
  ".jpeg",
  ".jpg",
  ".m4a",
  ".mkv",
  ".mov",
  ".mp3",
  ".mp4",
  ".ogg",
  ".otf",
  ".png",
  ".rar",
  ".tgz",
  ".ttf",
  ".wav",
  ".webm",
  ".webp",
  ".woff",
  ".woff2",
  ".xz",
  ".zip",
  ".zst",
])

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let index = 0; index < 256; index++) {
    let value = index
    for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
    table[index] = value >>> 0
  }
  return table
})()

function crc32Update(current: number, chunk: Uint8Array): number {
  let value = current ^ 0xffffffff
  for (let index = 0; index < chunk.length; index++) {
    value = CRC_TABLE[(value ^ chunk[index]!) & 0xff]! ^ (value >>> 8)
  }
  return (value ^ 0xffffffff) >>> 0
}

export function crc32(chunk: Uint8Array): number {
  return crc32Update(0, chunk)
}

function dosDateTime(date: Date): { time: number; date: number } {
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2)
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  return { time, date: day }
}

function shouldStore(name: string): boolean {
  const dot = name.lastIndexOf(".")
  if (dot < 0) return false
  return STORED_EXTENSIONS.has(name.slice(dot).toLowerCase())
}

export type ZipSource = { name: string; file: string }

export type WriteZipOptions = {
  /** Called after each source file is written, with bytes written so far. */
  onProgress?: (written: number, total: number) => void
  signal?: AbortSignal
}

type CentralEntry = {
  name: Buffer
  crc: number
  compressed: number
  uncompressed: number
  method: number
  offset: number
  time: number
  date: number
  mode: number
}

function writeAll(handle: FileHandle, buffer: Buffer) {
  return handle.write(buffer, 0, buffer.length)
}

/**
 * Write `sources` into a ZIP at `destination`. Entry names must be relative and
 * use forward slashes; the reader rejects anything that could escape its target
 * directory, and the writer normalises separators so archives are portable.
 */
export async function writeZip(destination: string, sources: ZipSource[], options: WriteZipOptions = {}) {
  const sizes = await Promise.all(sources.map((source) => stat(source.file)))
  const total = sizes.reduce((sum, value) => sum + value.size, 0)
  const handle = await open(destination, "w")
  const entries: CentralEntry[] = []
  let written = 0

  try {
    for (const [index, source] of sources.entries()) {
      options.signal?.throwIfAborted()
      const info = sizes[index]!
      const name = source.name.split(sep).join("/")
      const nameBuffer = Buffer.from(name, "utf8")
      const method = shouldStore(name) ? STORE : DEFLATE
      const offset = written
      const stamp = dosDateTime(info.mtime)
      const flags = FLAG_DATA_DESCRIPTOR | (/[^\x00-\x7f]/.test(name) ? FLAG_UTF8 : 0)
      const mode = (info.mode & 0o111) !== 0 ? 0o100755 : 0o100644

      const local = Buffer.alloc(30)
      local.writeUInt32LE(LOCAL_HEADER, 0)
      local.writeUInt16LE(20, 4)
      local.writeUInt16LE(flags, 6)
      local.writeUInt16LE(method, 8)
      local.writeUInt16LE(stamp.time, 10)
      local.writeUInt16LE(stamp.date, 12)
      local.writeUInt32LE(0, 14)
      local.writeUInt32LE(0, 18)
      local.writeUInt32LE(0, 22)
      local.writeUInt16LE(nameBuffer.length, 26)
      local.writeUInt16LE(0, 28)

      await writeAll(handle, local)
      await writeAll(handle, nameBuffer)
      written += local.length + nameBuffer.length

      let crc = 0
      let uncompressed = 0
      let compressed = 0

      const counter = new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          crc = crc32Update(crc, chunk)
          uncompressed += chunk.length
          callback(null, chunk)
        },
      })

      const sink = new Writable({
        write(chunk: Buffer, _encoding, callback) {
          handle
            .write(chunk, 0, chunk.length)
            .then(() => {
              compressed += chunk.length
              written += chunk.length
              callback()
            })
            .catch((error: Error) => callback(error))
        },
      })

      const input = createReadStream(source.file)
      if (method === DEFLATE) {
        await pipeline(input, counter, createDeflateRaw({ level: 9 }), sink)
      } else {
        await pipeline(input, counter, sink)
      }

      const descriptor = Buffer.alloc(16)
      descriptor.writeUInt32LE(DATA_DESCRIPTOR, 0)
      descriptor.writeUInt32LE(crc, 4)
      descriptor.writeUInt32LE(compressed, 8)
      descriptor.writeUInt32LE(uncompressed, 12)
      await writeAll(handle, descriptor)
      written += descriptor.length

      entries.push({
        name: nameBuffer,
        crc,
        compressed,
        uncompressed,
        method,
        offset,
        time: stamp.time,
        date: stamp.date,
        mode,
      })
      options.onProgress?.(written, total)
    }

    const centralOffset = written
    let centralSize = 0
    for (const entry of entries) {
      const header = Buffer.alloc(46)
      header.writeUInt32LE(CENTRAL_HEADER, 0)
      // High byte 3 marks the archive as created on Unix, which is what makes
      // the external attributes below readable as a file mode.
      header.writeUInt16LE((3 << 8) | 20, 4)
      header.writeUInt16LE(20, 6)
      header.writeUInt16LE(FLAG_UTF8, 8)
      header.writeUInt16LE(entry.method, 10)
      header.writeUInt16LE(entry.time, 12)
      header.writeUInt16LE(entry.date, 14)
      header.writeUInt32LE(entry.crc, 16)
      header.writeUInt32LE(entry.compressed, 20)
      header.writeUInt32LE(entry.uncompressed, 24)
      header.writeUInt16LE(entry.name.length, 28)
      header.writeUInt16LE(0, 30)
      header.writeUInt16LE(0, 32)
      header.writeUInt16LE(0, 34)
      header.writeUInt16LE(0, 36)
      header.writeUInt32LE((entry.mode << 16) >>> 0, 38)
      header.writeUInt32LE(entry.offset, 42)
      await writeAll(handle, header)
      await writeAll(handle, entry.name)
      centralSize += header.length + entry.name.length
    }

    if (entries.length > 0xffff) throw new Error("too many entries for a non-ZIP64 archive")

    const end = Buffer.alloc(22)
    end.writeUInt32LE(END_OF_CENTRAL, 0)
    end.writeUInt16LE(0, 4)
    end.writeUInt16LE(0, 6)
    end.writeUInt16LE(entries.length, 8)
    end.writeUInt16LE(entries.length, 10)
    end.writeUInt32LE(centralSize, 12)
    end.writeUInt32LE(centralOffset, 16)
    end.writeUInt16LE(0, 20)
    await writeAll(handle, end)
  } finally {
    await handle.close()
  }
}

type DirectoryEntry = {
  name: string
  method: number
  crc: number
  compressed: number
  uncompressed: number
  offset: number
  mode: number
}

async function readDirectory(zipPath: string): Promise<{ entries: DirectoryEntry[]; size: number }> {
  const info = await stat(zipPath)
  const handle = await open(zipPath, "r")
  try {
    const tailLength = Math.min(info.size, 66_000)
    const tail = Buffer.alloc(tailLength)
    await handle.read(tail, 0, tailLength, info.size - tailLength)

    let endOffset = -1
    for (let index = tail.length - 22; index >= 0; index--) {
      if (tail.readUInt32LE(index) === END_OF_CENTRAL) {
        endOffset = index
        break
      }
    }
    if (endOffset < 0) throw new Error(`not a ZIP archive: ${zipPath}`)

    const count = tail.readUInt16LE(endOffset + 10)
    const centralSize = tail.readUInt32LE(endOffset + 12)
    const centralOffset = tail.readUInt32LE(endOffset + 16)
    if (centralOffset === 0xffffffff || centralSize === 0xffffffff) throw new Error("ZIP64 archives are not supported")

    const central = Buffer.alloc(centralSize)
    await handle.read(central, 0, centralSize, centralOffset)

    const entries: DirectoryEntry[] = []
    let cursor = 0
    for (let index = 0; index < count; index++) {
      if (central.readUInt32LE(cursor) !== CENTRAL_HEADER) throw new Error("corrupt central directory")
      const method = central.readUInt16LE(cursor + 10)
      const crc = central.readUInt32LE(cursor + 16)
      const compressed = central.readUInt32LE(cursor + 20)
      const uncompressed = central.readUInt32LE(cursor + 24)
      const nameLength = central.readUInt16LE(cursor + 28)
      const extraLength = central.readUInt16LE(cursor + 30)
      const commentLength = central.readUInt16LE(cursor + 32)
      const external = central.readUInt32LE(cursor + 38)
      const offset = central.readUInt32LE(cursor + 42)
      const name = central.subarray(cursor + 46, cursor + 46 + nameLength).toString("utf8")
      entries.push({ name, method, crc, compressed, uncompressed, offset, mode: (external >>> 16) & 0xffff })
      cursor += 46 + nameLength + extraLength + commentLength
    }
    return { entries, size: info.size }
  } finally {
    await handle.close()
  }
}

function safeTarget(root: string, name: string): string {
  const normalised = name.replace(/\\/g, "/")
  if (normalised.startsWith("/") || /^[a-zA-Z]:/.test(normalised)) throw new Error(`absolute path in archive: ${name}`)
  const target = resolve(root, normalised)
  if (target !== root && !target.startsWith(root + sep)) throw new Error(`path escapes archive root: ${name}`)
  return target
}

export type ExtractZipOptions = {
  onProgress?: (done: number, total: number) => void
  signal?: AbortSignal
}

/**
 * Extract `zipPath` into `destination`. Existing files are overwritten; the
 * caller is responsible for extracting into a staging directory and moving it
 * into place, so a failed download never leaves a half-installed tool.
 */
export async function extractZip(zipPath: string, destination: string, options: ExtractZipOptions = {}) {
  const { entries, size } = await readDirectory(zipPath)
  const root = resolve(destination)
  await mkdir(root, { recursive: true })

  const handle = await open(zipPath, "r")
  let done = 0

  try {
    for (const entry of entries) {
      options.signal?.throwIfAborted()
      const isDirectory = entry.name.endsWith("/")
      const target = safeTarget(root, entry.name)

      if (isDirectory) {
        await mkdir(target, { recursive: true })
        done += entry.compressed
        options.onProgress?.(done, size)
        continue
      }

      const header = Buffer.alloc(30)
      await handle.read(header, 0, 30, entry.offset)
      if (header.readUInt32LE(0) !== LOCAL_HEADER) throw new Error(`corrupt local header for ${entry.name}`)
      const nameLength = header.readUInt16LE(26)
      const extraLength = header.readUInt16LE(28)
      const dataStart = entry.offset + 30 + nameLength + extraLength

      await mkdir(dirname(target), { recursive: true })

      if (entry.mode !== 0 && (entry.mode & S_IFMT) === S_IFLNK) {
        const link = Buffer.alloc(entry.uncompressed)
        await handle.read(link, 0, entry.uncompressed, dataStart)
        await rm(target, { force: true })
        await symlink(link.toString("utf8"), target)
        done += entry.compressed
        options.onProgress?.(done, size)
        continue
      }

      let crc = 0
      const counter = new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          crc = crc32Update(crc, chunk)
          callback(null, chunk)
        },
      })

      const input =
        entry.compressed === 0
          ? Readable.from([])
          : createReadStream(zipPath, { start: dataStart, end: dataStart + entry.compressed - 1 })
      const output = createWriteStream(target)

      // The central directory stores the CRC of the original bytes, so the
      // counter has to sit after the inflater for deflated entries.
      if (entry.method === STORE) await pipeline(input, counter, output)
      else if (entry.method === DEFLATE) await pipeline(input, createInflateRaw(), counter, output)
      else throw new Error(`unsupported compression method ${entry.method} for ${entry.name}`)

      if (entry.crc !== 0 && crc !== entry.crc) throw new Error(`checksum mismatch for ${entry.name}`)
      if (entry.mode !== 0 && (entry.mode & 0o111) !== 0) await chmod(target, entry.mode & 0o777)

      done += entry.compressed
      options.onProgress?.(done, size)
    }
  } finally {
    await handle.close()
  }
}

/** Move a staging directory into place, replacing whatever was there. */
export async function replaceDirectory(staging: string, destination: string) {
  await rm(destination, { recursive: true, force: true })
  await mkdir(dirname(destination), { recursive: true })
  await rename(staging, destination)
}

export async function fileSha256(file: string): Promise<string> {
  const hasher = createHash("sha256")
  const handle = await open(file, "r")
  try {
    const buffer = Buffer.alloc(1024 * 1024)
    let position = 0
    while (true) {
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, position)
      if (bytesRead === 0) break
      hasher.update(buffer.subarray(0, bytesRead))
      position += bytesRead
    }
    return hasher.digest("hex")
  } finally {
    await handle.close()
  }
}

export async function readJsonFile<T>(file: string): Promise<T | undefined> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as T
  } catch {
    return undefined
  }
}
