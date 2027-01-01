// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  FileTransport,
  Logger,
  MemoryTransport,
  StreamTransport,
  createLogger,
  formatRecord,
  installCrashHandlers,
  isLogLevel,
  redact,
  serializeError,
} from '../src/index.ts'

const dirs: string[] = []
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
})

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'own-log-'))
  dirs.push(dir)
  return dir
}

describe('level filtering', () => {
  test('drops records below the configured level', () => {
    const memory = new MemoryTransport()
    const logger = createLogger({ level: 'warn', transports: [memory] })
    logger.error('e')
    logger.warn('w')
    logger.info('i')
    logger.debug('d')
    expect(memory.records.map((record) => record.level)).toEqual(['error', 'warn'])
    expect(logger.metrics.filtered).toBe(2)
    expect(logger.isEnabled('warn')).toBe(true)
    expect(logger.isEnabled('debug')).toBe(false)
  })

  test('validates level names', () => {
    expect(isLogLevel('info')).toBe(true)
    expect(isLogLevel('trace')).toBe(false)
    expect(isLogLevel(3)).toBe(false)
  })

  test('setLevel changes filtering at runtime', () => {
    const memory = new MemoryTransport()
    const logger = new Logger({ transports: [memory] })
    logger.debug('hidden')
    logger.setLevel('silly')
    logger.debug('shown')
    expect(memory.lines).toHaveLength(1)
  })
})

describe('records', () => {
  test('captures scope, timestamp, pid and data', () => {
    const memory = new MemoryTransport()
    const logger = createLogger({ transports: [memory], now: () => new Date('2024-01-02T03:04:05.000Z'), pid: 4242 })
    logger.info('started', { port: 8080 })
    const record = memory.records[0]!
    expect(record.scope).toBe('app')
    expect(record.timestamp).toBe('2024-01-02T03:04:05.000Z')
    expect(record.pid).toBe(4242)
    expect(record.message).toBe('started {"port":8080}')
    expect(record.data).toEqual(['started', { port: 8080 }])
  })

  test('child scopes inherit transports and extend the name', () => {
    const memory = new MemoryTransport()
    const logger = createLogger({ transports: [memory], scope: 'app' })
    const child = logger.scopeFor('updater')
    child.info('checking')
    expect(memory.records[0]!.scope).toBe('app:updater')
    logger.info('root')
    expect(memory.records).toHaveLength(2)
  })

  test('serializes errors and attaches stacks', () => {
    const memory = new MemoryTransport()
    const logger = createLogger({ transports: [memory] })
    const error = new Error('boom', { cause: new Error('root') })
    logger.error('failed', error)
    const record = memory.records[0]!
    expect(record.error?.name).toBe('Error')
    expect(record.error?.message).toBe('boom')
    expect(record.error?.stack).toContain('boom')
    expect(record.error?.cause).toBe('root')
    expect(serializeError('plain').name).toBe('NonError')
  })

  test('redacts secrets recursively', () => {
    const value = redact({ user: 'a', password: 'p', nested: { apiKey: 'k', list: [{ token: 't' }] } })
    expect(value).toEqual({
      user: 'a',
      password: '[redacted]',
      nested: { apiKey: '[redacted]', list: [{ token: '[redacted]' }] },
    })
    const memory = new MemoryTransport()
    createLogger({ transports: [memory] }).info({ secret: 's', keep: 1 })
    expect(memory.records[0]!.data).toEqual([{ secret: '[redacted]', keep: 1 }])
  })

  test('hooks can rewrite records and observe writes', () => {
    const memory = new MemoryTransport()
    const seen: string[] = []
    const logger = createLogger({
      transports: [memory],
      hooks: {
        beforeWrite: (record) => ({ ...record, message: record.message.toUpperCase() }),
        afterWrite: (record) => seen.push(record.message),
      },
    })
    logger.info('hello')
    expect(memory.records[0]!.message).toBe('HELLO')
    expect(seen).toEqual(['HELLO'])
  })

  test('formats JSON and custom templates', () => {
    const record = {
      level: 'info' as const,
      message: 'm',
      scope: 's',
      timestamp: 'T',
      data: ['extra'],
      pid: 1,
    }
    expect(JSON.parse(formatRecord(record, { json: true }))).toMatchObject({ level: 'info', message: 'm' })
    expect(formatRecord(record, { template: '{level}|{scope}|{message}|{data}|{pid}' })).toBe('INFO|s|m| extra|1')
  })
})

describe('transports', () => {
  test('stream transport writes newline-terminated lines', () => {
    const chunks: string[] = []
    const stream = { write: (chunk: string) => chunks.push(chunk), end: () => chunks.push('<end>') }
    const logger = createLogger({ transports: [new StreamTransport(stream)] })
    logger.info('one')
    logger.close()
    expect(chunks[0]).toContain('one\n')
    expect(chunks.at(-1)).toBe('<end>')
  })

  test('file transport appends and rotates', () => {
    const dir = tempDir()
    const path = join(dir, 'logs', 'main.log')
    const transport = new FileTransport({ path, maxSize: 200, maxFiles: 3 })
    const logger = createLogger({ transports: [transport] })
    for (let index = 0; index < 20; index++) logger.info(`line ${index}`)
    expect(existsSync(path)).toBe(true)
    expect(transport.metrics.writes).toBe(20)
    expect(transport.metrics.rotations).toBeGreaterThan(0)
    expect(transport.files().length).toBeGreaterThan(1)
    expect(readFileSync(path, 'utf8')).toContain('line 19')
  })

  test('transport failures are counted without breaking the logger', () => {
    const errors: unknown[] = []
    const logger = createLogger({
      transports: [
        {
          write() {
            throw new Error('disk full')
          },
        },
        new MemoryTransport(),
      ],
      hooks: { onError: (error) => errors.push(error) },
    })
    logger.info('still works')
    expect(logger.metrics.errors).toBe(1)
    expect(errors).toHaveLength(1)
  })

  test('memory transport enforces capacity', () => {
    const memory = new MemoryTransport(2)
    const logger = createLogger({ transports: [memory] })
    logger.info('a')
    logger.info('b')
    logger.info('c')
    expect(memory.lines).toHaveLength(2)
    expect(memory.lines[0]).toContain('b')
  })
})

describe('crash handlers', () => {
  test('logs uncaught exceptions and unhandled rejections', () => {
    const memory = new MemoryTransport()
    const logger = createLogger({ transports: [memory] })
    const handlers = new Map<string, (...args: unknown[]) => void>()
    const target = {
      on(event: string, listener: (...args: unknown[]) => void) {
        handlers.set(event, listener)
      },
      off(event: string) {
        handlers.delete(event)
      },
    }
    const exits: number[] = []
    const dispose = installCrashHandlers(logger, { target, exit: (code) => exits.push(code) })
    handlers.get('uncaughtException')!(new Error('crash'))
    handlers.get('unhandledRejection')!('rejected')
    expect(memory.records.map((record) => record.message)).toEqual(['uncaught exception', 'unhandled rejection'])
    expect(exits).toEqual([1, 1])
    dispose()
    expect(handlers.size).toBe(0)
  })
})
