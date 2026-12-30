// Copyright (c) 2026 onelpawarai. All rights reserved.

export interface AsyncQueue<T> {
  push(value: T): void
  close(): void
  fail(error: unknown): void
  readonly closed: boolean
  [Symbol.asyncIterator](): AsyncIterator<T>
  toReadableStream(): ReadableStream<T>
}

/** Unbounded async queue bridging callback producers and async consumers. */
export function createAsyncQueue<T>(): AsyncQueue<T> {
  const values: T[] = []
  let closed = false
  let failure: unknown
  let resolveNext: (() => void) | undefined

  const wake = () => {
    const resolve = resolveNext
    resolveNext = undefined
    resolve?.()
  }

  return {
    push(value: T) {
      if (closed) return
      values.push(value)
      wake()
    },
    close() {
      closed = true
      wake()
    },
    fail(error: unknown) {
      failure = error
      closed = true
      wake()
    },
    get closed() {
      return closed
    },
    async *[Symbol.asyncIterator]() {
      for (;;) {
        if (values.length > 0) {
          yield values.shift() as T
          continue
        }
        if (failure !== undefined) throw failure
        if (closed) return
        await new Promise<void>((resolve) => {
          resolveNext = resolve
        })
      }
    },
    toReadableStream() {
      const iterator = this[Symbol.asyncIterator]()
      return new ReadableStream<T>({
        async pull(controller) {
          const { done, value } = await iterator.next()
          if (done) controller.close()
          else controller.enqueue(value)
        },
      })
    },
  }
}

export async function* asyncIterableFromReadable<T>(stream: ReadableStream<T>): AsyncGenerator<T> {
  const reader = stream.getReader()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return
      yield value
    }
  } finally {
    reader.releaseLock()
  }
}

export function readableFromAsyncIterable<T>(iterable: AsyncIterable<T>): ReadableStream<T> {
  const iterator = iterable[Symbol.asyncIterator]()
  return new ReadableStream<T>({
    async pull(controller) {
      const { done, value } = await iterator.next()
      if (done) controller.close()
      else controller.enqueue(value)
    },
    async cancel() {
      await iterator.return?.()
    },
  })
}

export function readableFromArray<T>(values: T[]): ReadableStream<T> {
  return new ReadableStream<T>({
    start(controller) {
      for (const value of values) controller.enqueue(value)
      controller.close()
    },
  })
}

export async function* mapAsync<T, U>(iterable: AsyncIterable<T>, fn: (value: T) => U | Promise<U>): AsyncGenerator<U> {
  for await (const value of iterable) yield await fn(value)
}

export async function* filterAsync<T>(iterable: AsyncIterable<T>, predicate: (value: T) => boolean | Promise<boolean>): AsyncGenerator<T> {
  for await (const value of iterable) if (await predicate(value)) yield value
}

export async function collectAsync<T>(iterable: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = []
  for await (const value of iterable) out.push(value)
  return out
}

export async function collectReadable<T>(stream: ReadableStream<T>): Promise<T[]> {
  return collectAsync(asyncIterableFromReadable(stream))
}

/** Tees a stream into a second consumer (useful for logging raw chunks). */
export function tapStream<T>(stream: ReadableStream<T>, onChunk: (chunk: T) => void): ReadableStream<T> {
  const [a, b] = stream.tee()
  void (async () => {
    for await (const chunk of asyncIterableFromReadable(b)) onChunk(chunk)
  })()
  return a
}

export function concatUint8Arrays(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}

/** Decodes a byte stream into text chunks without splitting multi-byte characters. */
export async function* decodeTextStream(stream: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder()
  for await (const chunk of asyncIterableFromReadable(stream)) {
    const text = decoder.decode(chunk, { stream: true })
    if (text.length > 0) yield text
  }
  const tail = decoder.decode()
  if (tail.length > 0) yield tail
}

export function encodeTextStream(text: string, chunkSize = 64): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  const chunks: Uint8Array[] = []
  for (let i = 0; i < text.length; i += chunkSize) chunks.push(encoder.encode(text.slice(i, i + chunkSize)))
  return readableFromArray(chunks)
}
