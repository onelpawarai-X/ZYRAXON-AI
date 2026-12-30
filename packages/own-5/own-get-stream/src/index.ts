// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Stream collection helpers: drain any readable stream into a buffer, string,
 * array, array buffer or parsed JSON with max-buffer limits and cancellation.
 */

export class MaxBufferError extends Error {
  readonly size: number
  readonly maxBuffer: number

  constructor(size: number, maxBuffer: number) {
    super(`maxBuffer exceeded: received ${size} bytes, limit is ${maxBuffer}`)
    this.name = "MaxBufferError"
    this.size = size
    this.maxBuffer = maxBuffer
  }
}

export class AbortError extends Error {
  readonly code = "ABORT_ERR"

  constructor(message = "The operation was aborted") {
    super(message)
    this.name = "AbortError"
  }
}

export class PrematureCloseError extends Error {
  readonly code = "ERR_STREAM_PREMATURE_CLOSE"

  constructor() {
    super("Premature close")
    this.name = "PrematureCloseError"
  }
}

export interface GetStreamOptions {
  /** Decode chunks as strings using this encoding. */
  encoding?: BufferEncoding
  /** Maximum number of bytes/chars to collect. Default Infinity. */
  maxBuffer?: number
  /** Cancels collection and destroys the source stream. */
  signal?: AbortSignal
}

export type StreamInput =
  | NodeJS.ReadableStream
  | AsyncIterable<Uint8Array | string>
  | ReadableStream<Uint8Array>

type Chunk = Buffer | string

function isWebStream(stream: unknown): stream is ReadableStream<Uint8Array> {
  return typeof (stream as { getReader?: unknown })?.getReader === "function"
}

function isAsyncIterable(stream: unknown): stream is AsyncIterable<Uint8Array | string> {
  return typeof (stream as { [Symbol.asyncIterator]?: unknown })?.[Symbol.asyncIterator] === "function"
}

// Node streams are also async iterables, but their iterator hides premature
// closes; the event path below preserves encoding and close semantics.
function isNodeStream(stream: unknown): stream is NodeJS.ReadableStream {
  const candidate = stream as { on?: unknown; once?: unknown; removeListener?: unknown }
  return typeof candidate?.on === "function" && typeof candidate?.once === "function" && typeof candidate?.removeListener === "function"
}

function destroy(stream: unknown, error?: Error): void {
  const candidate = stream as { destroy?: (error?: Error) => void; cancel?: (reason?: unknown) => Promise<void> }
  try {
    if (typeof candidate.destroy === "function") candidate.destroy(error)
    else if (typeof candidate.cancel === "function") void candidate.cancel(error)
  } catch {
    // destruction is best effort
  }
}

function toBuffer(chunk: Uint8Array | string, encoding?: BufferEncoding): Chunk {
  if (typeof chunk === "string") return chunk
  return Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
}

async function collect(stream: StreamInput, options: GetStreamOptions = {}): Promise<Chunk[]> {
  const maxBuffer = options.maxBuffer ?? Infinity
  const encoding = options.encoding
  const signal = options.signal
  const chunks: Chunk[] = []
  let size = 0

  const push = (raw: Uint8Array | string): void => {
    const chunk = toBuffer(raw, encoding)
    size += typeof chunk === "string" ? Buffer.byteLength(chunk, encoding ?? "utf8") : chunk.length
    if (size > maxBuffer) throw new MaxBufferError(size, maxBuffer)
    chunks.push(chunk)
  }

  const throwIfAborted = (): void => {
    if (signal?.aborted) throw new AbortError()
  }

  throwIfAborted()

  if (isWebStream(stream)) {
    const reader = stream.getReader()
    const onAbort = () => void reader.cancel().catch(() => {})
    signal?.addEventListener("abort", onAbort, { once: true })
    try {
      for (;;) {
        throwIfAborted()
        const { done, value } = await reader.read()
        if (done) break
        if (value) push(value)
      }
    } finally {
      signal?.removeEventListener("abort", onAbort)
      reader.releaseLock?.()
    }
    return chunks
  }

  if (isAsyncIterable(stream) && !isNodeStream(stream)) {
    for await (const chunk of stream) {
      throwIfAborted()
      push(chunk)
    }
    return chunks
  }

  await new Promise<void>((resolve, reject) => {
    const source = stream as NodeJS.ReadableStream & {
      readableEnded?: boolean
      destroy?: (error?: Error) => void
      setEncoding?: (encoding: BufferEncoding) => void
    }
    let settled = false

    const cleanup = (): void => {
      source.removeListener("data", onData)
      source.removeListener("end", onEnd)
      source.removeListener("error", onError)
      source.removeListener("close", onClose)
      signal?.removeEventListener("abort", onAbort)
    }
    const finish = (error?: unknown): void => {
      if (settled) return
      settled = true
      cleanup()
      if (error) reject(error)
      else resolve()
    }
    const onData = (chunk: Chunk) => {
      try {
        push(chunk)
      } catch (error) {
        destroy(source)
        finish(error)
      }
    }
    const onEnd = () => finish()
    const onError = (error: Error) =>
      finish((error as { code?: string }).code === "ERR_STREAM_PREMATURE_CLOSE" ? new PrematureCloseError() : error)
    const onClose = () => {
      if (!settled) finish(new PrematureCloseError())
    }
    const onAbort = () => {
      destroy(source)
      finish(new AbortError())
    }

    if (encoding && typeof source.setEncoding === "function") source.setEncoding(encoding)
    signal?.addEventListener("abort", onAbort, { once: true })
    source.on("data", onData)
    source.once("end", onEnd)
    source.once("error", onError)
    source.once("close", onClose)
    if ((source as { readableEnded?: boolean }).readableEnded) finish()
  })

  return chunks
}

function assemble(chunks: Chunk[], encoding?: BufferEncoding): Buffer {
  return Buffer.concat(chunks.map((chunk) => (typeof chunk === "string" ? Buffer.from(chunk, encoding ?? "utf8") : chunk)))
}

/** Drains a stream, returning a string when `encoding` is set, otherwise a Buffer. */
export async function getStream(stream: StreamInput, options: GetStreamOptions = {}): Promise<Buffer | string> {
  const chunks = await collect(stream, options)
  const buffer = assemble(chunks, options.encoding)
  return options.encoding ? buffer.toString(options.encoding) : buffer
}

export async function getStreamAsBuffer(stream: StreamInput, options: GetStreamOptions = {}): Promise<Buffer> {
  return assemble(await collect(stream, options), options.encoding)
}

export async function getStreamAsArrayBuffer(stream: StreamInput, options: GetStreamOptions = {}): Promise<ArrayBuffer> {
  const buffer = await getStreamAsBuffer(stream, options)
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer
}

export async function getStreamAsString(stream: StreamInput, options: GetStreamOptions = {}): Promise<string> {
  const buffer = await getStreamAsBuffer(stream, { ...options, encoding: options.encoding ?? "utf8" })
  return buffer.toString(options.encoding ?? "utf8")
}

export async function getStreamAsArray(stream: StreamInput, options: GetStreamOptions = {}): Promise<Chunk[]> {
  return collect(stream, options)
}

export async function getStreamAsJson<T = unknown>(stream: StreamInput, options: GetStreamOptions = {}): Promise<T> {
  const text = await getStreamAsString(stream, options)
  try {
    return JSON.parse(text) as T
  } catch (error) {
    throw new SyntaxError(`invalid JSON: ${(error as Error).message}`)
  }
}

export async function getStreamAsJsonLines<T = unknown>(stream: StreamInput, options: GetStreamOptions = {}): Promise<T[]> {
  const text = await getStreamAsString(stream, options)
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line) as T)
}

export default getStream
