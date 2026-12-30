// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * MIME lookup with charsets, compressibility and HTTP header helpers, built on
 * the shared `@zyraxon-ai/own-mime` database.
 */

import { mimeDb, types as mimeExtensionTypes } from "@zyraxon-ai/own-mime"

export interface TypeEntry {
  charset?: string
  compressible?: boolean
  extensions: string[]
}

const COMPRESSIBLE_EXTRAS = new Set([
  "application/graphql",
  "application/postscript",
  "application/rtf",
  "application/sql",
  "application/toml",
  "application/x-csh",
  "application/x-ipynb+json",
  "application/x-latex",
  "application/x-ndjson",
  "application/x-perl",
  "application/x-ruby",
  "application/x-sh",
  "application/x-texinfo",
  "model/gltf+json",
])

function inferCharset(type: string): string | undefined {
  if (type.startsWith("text/")) return "UTF-8"
  if (type === "application/json" || type.endsWith("+json")) return "UTF-8"
  if (type === "application/javascript" || type === "application/xml" || type.endsWith("+xml")) return "UTF-8"
  if (type === "application/x-www-form-urlencoded" || type === "application/graphql" || type === "application/toml") {
    return "UTF-8"
  }
  if (type === "application/x-ndjson") return "UTF-8"
  return undefined
}

function inferCompressible(type: string): boolean {
  if (type.startsWith("text/")) return true
  if (type === "application/json" || type.endsWith("+json")) return true
  if (type === "application/javascript" || type === "application/xml" || type.endsWith("+xml")) return true
  if (type.startsWith("font/")) return true
  if (type === "application/vnd.ms-fontobject") return true
  if (type.startsWith("image/")) return type === "image/svg+xml" || type === "image/bmp"
  return COMPRESSIBLE_EXTRAS.has(type)
}

/** `type -> { charset, compressible, extensions }`. */
export const db: Record<string, TypeEntry> = {}
/** `extension -> type`. */
export const types: Record<string, string> = {}
/** `type -> extensions`. */
export const extensions: Record<string, string[]> = {}

for (const [type, typeExtensions] of Object.entries(mimeDb)) {
  const entry: TypeEntry = { extensions: [...typeExtensions] }
  const charset = inferCharset(type)
  if (charset) entry.charset = charset
  entry.compressible = inferCompressible(type)
  db[type] = entry
  extensions[type] = entry.extensions
}

for (const [extension, type] of Object.entries(mimeExtensionTypes)) {
  if (db[type]) types[extension] = type
}

function normalizeExtension(input: string): string | null {
  const value = input.split("?")[0]!.split("#")[0]!.trim()
  if (!value) return null
  const slash = Math.max(value.lastIndexOf("/"), value.lastIndexOf("\\"))
  const base = slash === -1 ? value : value.slice(slash + 1)
  const dot = base.lastIndexOf(".")
  const extension = dot === -1 ? base : base.slice(dot + 1)
  return extension ? extension.toLowerCase() : null
}

function normalizeType(input: string): string {
  return input.split(";")[0]!.trim().toLowerCase()
}

/** Looks up the MIME type for a path or extension. Returns `false` when unknown. */
export function lookup(path: string): string | false {
  const extension = normalizeExtension(path)
  if (!extension) return false
  return types[extension] ?? false
}

/** Like `lookup`, but throws for unknown types. */
export function lookupOrFail(path: string): string {
  const type = lookup(path)
  if (type === false) throw new TypeError(`cannot resolve MIME type for ${JSON.stringify(path)}`)
  return type
}

/** First extension for a MIME type. Returns `false` when unknown. */
export function extension(type: string): string | false {
  return db[normalizeType(type)]?.extensions[0] ?? false
}

/** Charset for a MIME type. Returns `false` when the type is unknown or has none. */
export function charset(type: string): string | false {
  return db[normalizeType(type)]?.charset ?? false
}

/** Whether a MIME type is worth compressing. */
export function compressible(type: string): boolean {
  return Boolean(db[normalizeType(type)]?.compressible)
}

/** Full `Content-Type` value with charset when applicable. */
export function contentType(str: string): string | false {
  const type = lookup(str)
  if (type === false) return false
  const typeCharset = charset(type)
  return typeCharset ? `${type}; charset=${typeCharset.toLowerCase()}` : type
}

export interface ContentDispositionOptions {
  /** `inline` or `attachment`. Default `attachment`. */
  type?: "inline" | "attachment"
  /** ASCII fallback filename, or `false` to omit it. */
  fallback?: string | boolean
}

function encodeRfc5987(value: string): string {
  return encodeURIComponent(value).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
}

function escapeQuotes(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')
}

/** Builds an RFC 6266 `Content-Disposition` header value. */
export function contentDisposition(filename?: string, options: ContentDispositionOptions = {}): string {
  const type = options.type ?? "attachment"
  if (type !== "inline" && type !== "attachment") throw new TypeError(`invalid disposition type: ${type}`)
  if (!filename) return type

  const base = filename.split(/[/\\]/).pop() ?? filename
  const fallback = options.fallback === false ? null : options.fallback === undefined ? base : String(options.fallback)
  const parts: string[] = [type]
  if (fallback !== null) parts.push(`filename="${escapeQuotes(fallback)}"`)
  if (/[^\x20-\x7e]/.test(base)) parts.push(`filename*=UTF-8''${encodeRfc5987(base)}`)
  return parts.join("; ")
}

export const mimeTypes = {
  lookup,
  lookupOrFail,
  extension,
  charset,
  compressible,
  contentType,
  contentDisposition,
  db,
  types,
  extensions,
}

export default mimeTypes
