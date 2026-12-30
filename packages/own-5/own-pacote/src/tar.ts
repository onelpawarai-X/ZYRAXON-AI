// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * POSIX ustar reader/writer with gzip support and zip-slip protection.
 */

import { gunzipSync, gzipSync } from "node:zlib"

export interface TarFile {
  path: string
  data: Buffer | string
  mode?: number
}

const BLOCK = 512

function octal(value: number, length: number): string {
  return `${value.toString(8).padStart(length - 1, "0")}\0`
}

function writeHeader(name: string, size: number, mode: number, typeflag = "0"): Buffer {
  const header = Buffer.alloc(BLOCK, 0)
  let prefix = ""
  let base = name
  if (Buffer.byteLength(name) > 100) {
    const split = name.lastIndexOf("/", 155)
    if (split === -1) throw new Error(`tar entry name too long: ${name}`)
    prefix = name.slice(0, split)
    base = name.slice(split + 1)
  }
  header.write(base, 0, 100, "utf8")
  header.write(octal(mode, 8), 100, 8, "ascii")
  header.write(octal(0, 8), 108, 8, "ascii")
  header.write(octal(0, 8), 116, 8, "ascii")
  header.write(octal(size, 12), 124, 12, "ascii")
  header.write(octal(Math.floor(Date.now() / 1000), 12), 136, 12, "ascii")
  header.write("        ", 148, 8, "ascii")
  header.write(typeflag, 156, 1, "ascii")
  header.write("ustar\0", 257, 6, "ascii")
  header.write("00", 263, 2, "ascii")
  header.write(prefix, 345, 155, "utf8")

  let checksum = 0
  for (const byte of header) checksum += byte
  header.write(`${checksum.toString(8).padStart(6, "0")}\0 `, 148, 8, "ascii")
  return header
}

/** Builds a tar (optionally gzipped) archive from a file map. */
export function createTarball(
  files: Record<string, Buffer | string> | TarFile[],
  options: { gzip?: boolean } = {},
): Buffer {
  const entries: TarFile[] = Array.isArray(files)
    ? files
    : Object.entries(files).map(([path, data]) => ({ path, data }))
  const blocks: Buffer[] = []
  for (const entry of entries) {
    const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data)
    blocks.push(writeHeader(entry.path, data.length, entry.mode ?? 0o644))
    blocks.push(data)
    const padding = (BLOCK - (data.length % BLOCK)) % BLOCK
    if (padding) blocks.push(Buffer.alloc(padding))
  }
  blocks.push(Buffer.alloc(BLOCK * 2))
  const archive = Buffer.concat(blocks)
  return options.gzip === false ? archive : gzipSync(archive)
}

export interface TarEntry {
  path: string
  type: "file" | "directory" | "symlink" | "other"
  mode: number
  data: Buffer
  linkname?: string
}

function parseOctal(buffer: Buffer): number {
  const text = buffer.toString("ascii").replace(/\0.*$/, "").trim()
  return text ? Number.parseInt(text, 8) : 0
}

/** Reads every entry from a tar buffer (gzip is detected automatically). */
export function readTarball(input: Buffer): TarEntry[] {
  const buffer = input[0] === 0x1f && input[1] === 0x8b ? gunzipSync(input) : input
  const entries: TarEntry[] = []
  let offset = 0

  while (offset + BLOCK <= buffer.length) {
    const header = buffer.subarray(offset, offset + BLOCK)
    if (header.every((byte) => byte === 0)) break

    const name = header.toString("utf8", 0, 100).replace(/\0.*$/, "")
    const prefix = header.toString("utf8", 345, 500).replace(/\0.*$/, "")
    const path = prefix ? `${prefix}/${name}` : name
    const size = parseOctal(header.subarray(124, 136))
    const mode = parseOctal(header.subarray(100, 108))
    const typeflag = String.fromCharCode(header[156]!)
    const linkname = header.toString("utf8", 157, 257).replace(/\0.*$/, "")

    const dataStart = offset + BLOCK
    const data = buffer.subarray(dataStart, dataStart + size)
    const type =
      typeflag === "5" ? "directory" : typeflag === "0" || typeflag === "\0" ? "file" : typeflag === "2" ? "symlink" : "other"

    if (path) {
      entries.push({
        path,
        type,
        mode: mode || 0o644,
        data: Buffer.from(data),
        linkname: type === "symlink" ? linkname : undefined,
      })
    }
    offset = dataStart + Math.ceil(size / BLOCK) * BLOCK
  }
  return entries
}

/** Returns true when a tar entry path is safe to extract (no zip-slip). */
export function isSafeTarPath(path: string): boolean {
  if (!path || path.startsWith("/") || /^[a-zA-Z]:[\\/]/.test(path)) return false
  const segments = path.split(/[\\/]+/)
  return !segments.includes("..")
}
