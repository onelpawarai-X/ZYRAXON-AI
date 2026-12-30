// Copyright (c) 2026 onelpawarai. All rights reserved.

export interface MultipartFile {
  field: string
  data: Uint8Array | string | Blob
  filename: string
  contentType?: string
}

export interface MultipartBody {
  body: Uint8Array
  contentType: string
  boundary: string
}

function encodeField(value: string): Uint8Array {
  return new TextEncoder().encode(value)
}

function randomBoundary(): string {
  const bytes = new Uint8Array(16)
  globalThis.crypto.getRandomValues(bytes)
  return `----zyraxon${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`
}

async function toBytes(data: Uint8Array | string | Blob): Promise<{ bytes: Uint8Array; contentType?: string }> {
  if (typeof data === "string") return { bytes: encodeField(data) }
  if (data instanceof Uint8Array) return { bytes: data }
  if (typeof Blob !== "undefined" && data instanceof Blob) {
    return { bytes: new Uint8Array(await data.arrayBuffer()), contentType: data.type || undefined }
  }
  throw new Error("Unsupported multipart payload")
}

/** Builds a multipart/form-data body without any runtime dependency. */
export async function buildMultipartBody(options: {
  fields?: Record<string, string | number | boolean | undefined>
  files?: MultipartFile[]
  boundary?: string
}): Promise<MultipartBody> {
  const boundary = options.boundary ?? randomBoundary()
  const chunks: Uint8Array[] = []
  const push = (text: string) => chunks.push(encodeField(text))

  for (const [key, value] of Object.entries(options.fields ?? {})) {
    if (value === undefined) continue
    push(`--${boundary}\r\nContent-Disposition: form-data; name="${escapeName(key)}"\r\n\r\n${value}\r\n`)
  }
  for (const file of options.files ?? []) {
    const { bytes, contentType } = await toBytes(file.data)
    const type = file.contentType ?? contentType ?? "application/octet-stream"
    push(
      `--${boundary}\r\nContent-Disposition: form-data; name="${escapeName(file.field)}"; filename="${escapeName(file.filename)}"\r\nContent-Type: ${type}\r\n\r\n`,
    )
    chunks.push(bytes)
    push("\r\n")
  }
  push(`--${boundary}--\r\n`)

  const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0)
  const body = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    body.set(chunk, offset)
    offset += chunk.byteLength
  }
  return { body, contentType: `multipart/form-data; boundary=${boundary}`, boundary }
}

function escapeName(name: string): string {
  return name.replace(/"/g, '\\"').replace(/\r|\n/g, "")
}

export function base64Encode(bytes: Uint8Array): string {
  let binary = ""
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

export function base64Decode(value: string): Uint8Array {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/** Converts `data:` URLs and raw base64 into bytes plus a media type. */
export function parseDataUrl(value: string): { bytes: Uint8Array; mediaType: string } | undefined {
  const match = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(value)
  if (!match) return undefined
  const mediaType = match[1] || "application/octet-stream"
  const isBase64 = match[2] === ";base64"
  const payload = match[3] ?? ""
  return { bytes: isBase64 ? base64Decode(payload) : new TextEncoder().encode(decodeURIComponent(payload)), mediaType }
}
