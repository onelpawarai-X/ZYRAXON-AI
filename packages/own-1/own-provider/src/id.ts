// Copyright (c) 2026 onelpawarai. All rights reserved.

const ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"

export interface IdGeneratorOptions {
  prefix?: string
  size?: number
  separator?: string
  alphabet?: string
}

function randomInts(length: number): Uint8Array {
  const bytes = new Uint8Array(length)
  const cryptoImpl = globalThis.crypto
  if (cryptoImpl?.getRandomValues) {
    cryptoImpl.getRandomValues(bytes)
    return bytes
  }
  for (let i = 0; i < length; i++) bytes[i] = Math.floor(Math.random() * 256)
  return bytes
}

export function generateId(options: IdGeneratorOptions = {}): string {
  const alphabet = options.alphabet ?? ALPHABET
  const size = options.size ?? 16
  const separator = options.separator ?? "_"
  const bytes = randomInts(size)
  let id = ""
  for (let i = 0; i < size; i++) id += alphabet[bytes[i] % alphabet.length]
  return options.prefix ? `${options.prefix}${separator}${id}` : id
}

export function createIdGenerator(options: IdGeneratorOptions = {}): () => string {
  return () => generateId(options)
}

/** Deterministic, monotonic-ish id for tests and logs: prefix + base36 time + counter. */
export function createSequentialId(prefix = "id"): () => string {
  let counter = 0
  const startedAt = Date.now()
  return () => {
    counter += 1
    return `${prefix}_${(Date.now() - startedAt).toString(36)}${counter.toString(36).padStart(3, "0")}`
  }
}
