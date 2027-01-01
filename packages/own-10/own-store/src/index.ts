// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Typed persistent key-value store.
 *
 * Replaces `electron-store` with schema validation, AES-256-GCM encryption,
 * atomic writes, migrations, dot-path access and change notifications.
 */
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { parse as parseJsonc, type ParseError } from '@zyraxon-ai/own-jsonc'

export type SchemaType = 'string' | 'number' | 'integer' | 'boolean' | 'object' | 'array' | 'null'

export interface SchemaProperty {
  type?: SchemaType | SchemaType[]
  default?: unknown
  enum?: unknown[]
  pattern?: string
  minimum?: number
  maximum?: number
  minLength?: number
  maxLength?: number
  items?: SchemaProperty
  properties?: Record<string, SchemaProperty>
  required?: string[]
  description?: string
}

export interface ValidationIssue {
  path: string
  message: string
}

export interface Migration<T> {
  version: number
  up: (data: Record<string, unknown>) => Record<string, unknown> | T
}

export interface StoreOptions<T extends Record<string, unknown>> {
  name?: string
  cwd?: string
  defaults?: T
  schema?: SchemaProperty
  encryptionKey?: string
  migrations?: Migration<T>[]
  clearInvalidConfig?: boolean
  /** Skip schema validation failures instead of throwing. */
  warnOnValidationError?: boolean
}

interface EncryptedFile {
  encrypted: 'aes-256-gcm'
  version: 1
  salt: string
  iv: string
  tag: string
  data: string
}

export class StoreError extends Error {
  constructor(message: string, readonly issues: ValidationIssue[] = []) {
    super(message)
    this.name = 'StoreError'
  }
}

function typeOf(value: unknown): SchemaType {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return typeof value as SchemaType
}

export function validate(value: unknown, schema: SchemaProperty, path = ''): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const types = schema.type ? (Array.isArray(schema.type) ? schema.type : [schema.type]) : undefined
  const actual = typeOf(value)
  if (types && !types.includes(actual) && !(types.includes('integer') && actual === 'number' && Number.isInteger(value))) {
    issues.push({ path: path || '/', message: `expected ${types.join('|')} but got ${actual}` })
    return issues
  }
  if (schema.enum && !schema.enum.some((candidate) => JSON.stringify(candidate) === JSON.stringify(value))) {
    issues.push({ path: path || '/', message: `must be one of ${schema.enum.map((entry) => JSON.stringify(entry)).join(', ')}` })
  }
  if (typeof value === 'string') {
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) issues.push({ path: path || '/', message: `must match ${schema.pattern}` })
    if (schema.minLength !== undefined && value.length < schema.minLength) issues.push({ path: path || '/', message: `must be at least ${schema.minLength} characters` })
    if (schema.maxLength !== undefined && value.length > schema.maxLength) issues.push({ path: path || '/', message: `must be at most ${schema.maxLength} characters` })
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) issues.push({ path: path || '/', message: `must be >= ${schema.minimum}` })
    if (schema.maximum !== undefined && value > schema.maximum) issues.push({ path: path || '/', message: `must be <= ${schema.maximum}` })
  }
  if (Array.isArray(value)) {
    if (schema.minLength !== undefined && value.length < schema.minLength) {
      issues.push({ path: path || '/', message: `must contain at least ${schema.minLength} items` })
    }
    if (schema.maxLength !== undefined && value.length > schema.maxLength) {
      issues.push({ path: path || '/', message: `must contain at most ${schema.maxLength} items` })
    }
    if (schema.items) value.forEach((item, index) => issues.push(...validate(item, schema.items!, `${path}/${index}`)))
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>
    for (const key of schema.required ?? []) {
      if (!(key in record)) issues.push({ path: `${path}/${key}`, message: 'is required' })
    }
    for (const [key, property] of Object.entries(schema.properties ?? {})) {
      if (key in record) issues.push(...validate(record[key], property, `${path}/${key}`))
    }
  }
  return issues
}

export function getPath(object: Record<string, unknown>, path: string): unknown {
  let current: unknown = object
  for (const segment of path.split('.')) {
    if (!current || typeof current !== 'object') return undefined
    current = (current as Record<string, unknown>)[segment]
  }
  return current
}

export function setPath(object: Record<string, unknown>, path: string, value: unknown): void {
  const segments = path.split('.')
  let current = object
  for (const segment of segments.slice(0, -1)) {
    const next = current[segment]
    if (!next || typeof next !== 'object' || Array.isArray(next)) current[segment] = {}
    current = current[segment] as Record<string, unknown>
  }
  current[segments[segments.length - 1]!] = value
}

export function deletePath(object: Record<string, unknown>, path: string): boolean {
  const segments = path.split('.')
  let current: Record<string, unknown> | undefined = object
  for (const segment of segments.slice(0, -1)) {
    const next = current[segment]
    if (!next || typeof next !== 'object') return false
    current = next as Record<string, unknown>
  }
  const key = segments[segments.length - 1]!
  if (!(key in current)) return false
  delete current[key]
  return true
}

function deepMerge<T extends Record<string, unknown>>(base: T, override: Record<string, unknown>): T {
  const result: Record<string, unknown> = { ...base }
  for (const [key, value] of Object.entries(override)) {
    const existing = result[key]
    if (existing && value && typeof existing === 'object' && typeof value === 'object' && !Array.isArray(existing) && !Array.isArray(value)) {
      result[key] = deepMerge(existing as Record<string, unknown>, value as Record<string, unknown>)
    } else {
      result[key] = value
    }
  }
  return result as T
}

export class Store<T extends Record<string, unknown>> {
  readonly path: string
  readonly metrics = { reads: 0, writes: 0, validations: 0, migrations: 0 }
  private data: T
  private readonly defaults: T
  private readonly schema?: SchemaProperty
  private readonly migrations: Migration<T>[]
  private readonly encryptionKey?: string
  private readonly changeListeners: Array<(change: { key: string; value: unknown; oldValue: unknown }) => void> = []
  private readonly anyListeners: Array<(data: T) => void> = []

  constructor(private readonly options: StoreOptions<T> = {}) {
    const cwd = options.cwd ?? process.cwd()
    this.path = join(cwd, options.name ?? 'config.json')
    this.defaults = (options.defaults ?? {}) as T
    this.schema = options.schema
    this.migrations = options.migrations ?? []
    this.encryptionKey = options.encryptionKey
    mkdirSync(dirname(this.path), { recursive: true })
    this.data = this.load()
    this.data = this.applyDefaults(this.data)
  }

  private load(): T {
    if (!existsSync(this.path)) return {} as T
    try {
      const raw = readFileSync(this.path, 'utf8')
      if (this.encryptionKey) return this.runMigrations(this.decrypt(raw) as T)
      const errors: ParseError[] = []
      const parsed = parseJsonc(raw, errors, { allowTrailingComma: true, allowEmptyContent: true }) as Record<string, unknown> | undefined
      if (errors.length > 0) throw new StoreError(`invalid JSON at offset ${errors[0]!.offset}`)
      return this.runMigrations((parsed ?? {}) as T)
    } catch (error) {
      if (this.options.clearInvalidConfig) {
        rmSync(this.path, { force: true })
        return {} as T
      }
      throw new StoreError(`failed to read store at ${this.path}: ${(error as Error).message}`)
    }
  }

  private runMigrations(data: T): T {
    if (this.migrations.length === 0) return data
    const currentVersion = Number((data as Record<string, unknown>).__version ?? 0)
    let migrated: Record<string, unknown> = { ...data }
    for (const migration of [...this.migrations].sort((a, b) => a.version - b.version)) {
      if (migration.version <= currentVersion) continue
      migrated = migration.up(migrated) as Record<string, unknown>
      migrated.__version = migration.version
      this.metrics.migrations++
    }
    return migrated as T
  }

  private applyDefaults(data: T): T {
    const merged = deepMerge(this.defaults, data as Record<string, unknown>)
    const issues = this.schema ? validate(merged, this.schema) : []
    this.metrics.validations++
    if (issues.length > 0) {
      if (this.options.warnOnValidationError) return merged
      throw new StoreError(`invalid configuration for ${this.path}`, issues)
    }
    return merged
  }

  private encrypt(text: string): string {
    const salt = randomBytes(16)
    const key = scryptSync(this.encryptionKey!, salt, 32)
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', key, iv)
    const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()])
    const payload: EncryptedFile = {
      encrypted: 'aes-256-gcm',
      version: 1,
      salt: salt.toString('base64'),
      iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'),
      data: encrypted.toString('base64'),
    }
    return JSON.stringify(payload, null, 2)
  }

  private decrypt(raw: string): Record<string, unknown> {
    const payload = JSON.parse(raw) as EncryptedFile
    if (payload.encrypted !== 'aes-256-gcm') throw new StoreError('unsupported encryption format')
    const salt = Buffer.from(payload.salt, 'base64')
    const key = scryptSync(this.encryptionKey!, salt, 32)
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(payload.iv, 'base64'))
    decipher.setAuthTag(Buffer.from(payload.tag, 'base64'))
    const decrypted = Buffer.concat([decipher.update(Buffer.from(payload.data, 'base64')), decipher.final()])
    return JSON.parse(decrypted.toString('utf8')) as Record<string, unknown>
  }

  private persist(): void {
    const issues = this.schema ? validate(this.data, this.schema) : []
    this.metrics.validations++
    if (issues.length > 0) throw new StoreError(`refusing to write invalid configuration to ${this.path}`, issues)
    const text = JSON.stringify(this.data, null, 2)
    const payload = this.encryptionKey ? this.encrypt(text) : text
    const temporary = `${this.path}.${process.pid}.tmp`
    writeFileSync(temporary, payload, { mode: 0o600 })
    renameSync(temporary, this.path)
    this.metrics.writes++
  }

  get<Key extends keyof T & string>(key: Key): T[Key]
  get<Value = unknown>(key: string, defaultValue?: Value): Value
  get(key: string, defaultValue?: unknown): unknown {
    this.metrics.reads++
    const value = getPath(this.data, key)
    return value === undefined ? defaultValue : value
  }

  set<Key extends keyof T & string>(key: Key, value: T[Key]): void
  set(key: string, value: unknown): void
  set(key: string, value: unknown): void {
    const oldValue = this.get(key)
    setPath(this.data, key, value)
    this.persist()
    for (const listener of this.changeListeners) listener({ key, value, oldValue })
    for (const listener of this.anyListeners) listener(this.data)
  }

  has(key: string): boolean {
    return getPath(this.data, key) !== undefined
  }

  delete(key: string): void {
    const oldValue = this.get(key)
    if (deletePath(this.data, key)) {
      this.persist()
      for (const listener of this.changeListeners) listener({ key, value: undefined, oldValue })
      for (const listener of this.anyListeners) listener(this.data)
    }
  }

  clear(): void {
    this.data = this.applyDefaults({} as T)
    this.persist()
    for (const listener of this.anyListeners) listener(this.data)
  }

  get store(): T {
    return structuredClone(this.data)
  }

  set store(value: T) {
    this.data = this.applyDefaults(value)
    this.persist()
    for (const listener of this.anyListeners) listener(this.data)
  }

  get size(): number {
    return JSON.stringify(this.data).length
  }

  /** Re-read the file from disk (useful with external edits). */
  reload(): T {
    this.data = this.applyDefaults(this.load())
    return this.store
  }

  onDidChange(listener: (change: { key: string; value: unknown; oldValue: unknown }) => void): () => void {
    this.changeListeners.push(listener)
    return () => {
      const index = this.changeListeners.indexOf(listener)
      if (index >= 0) this.changeListeners.splice(index, 1)
    }
  }

  onDidAnyChange(listener: (data: T) => void): () => void {
    this.anyListeners.push(listener)
    return () => {
      const index = this.anyListeners.indexOf(listener)
      if (index >= 0) this.anyListeners.splice(index, 1)
    }
  }
}

export function createStore<T extends Record<string, unknown>>(options: StoreOptions<T> = {}): Store<T> {
  return new Store(options)
}
