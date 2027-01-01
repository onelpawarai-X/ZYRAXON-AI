// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import {
  createLogRecord,
  getLoggerProvider,
  logRecordFromError,
  logs,
  NOOP_LOGGER,
  ProxyLoggerProvider,
  severityFromLevel,
  severityNumberFromText,
  severityTextFor,
  SeverityNumber,
  setGlobalLoggerProvider,
  type LogRecord,
} from '../src/index.ts'

describe('severity', () => {
  test('maps numbers to text and back', () => {
    expect(severityTextFor(SeverityNumber.INFO)).toBe('INFO')
    expect(severityTextFor(SeverityNumber.ERROR4)).toBe('ERROR4')
    expect(severityTextFor(99)).toBe('FATAL4')
    expect(severityNumberFromText('warn')).toBe(SeverityNumber.WARN)
    expect(severityNumberFromText('ERROR2')).toBe(SeverityNumber.ERROR2)
    expect(severityNumberFromText('nope')).toBe(SeverityNumber.UNSPECIFIED)
    expect(severityNumberFromText(undefined)).toBe(SeverityNumber.UNSPECIFIED)
  })

  test('maps logger levels', () => {
    expect(severityFromLevel('trace')).toBe(SeverityNumber.TRACE)
    expect(severityFromLevel('debug')).toBe(SeverityNumber.DEBUG)
    expect(severityFromLevel('log')).toBe(SeverityNumber.INFO)
    expect(severityFromLevel('warning')).toBe(SeverityNumber.WARN)
    expect(severityFromLevel('critical')).toBe(SeverityNumber.FATAL)
    expect(severityFromLevel('verbose')).toBe(SeverityNumber.UNSPECIFIED)
  })
})

describe('createLogRecord', () => {
  test('fills defaults and preserves provided fields', () => {
    const record = createLogRecord({ body: 'hello', attributes: { a: 1 } }, () => 1000)
    expect(record.timestamp).toBe(1000)
    expect(record.observedTimestamp).toBe(1000)
    expect(record.severityNumber).toBe(SeverityNumber.UNSPECIFIED)
    expect(record.severityText).toBe('UNSPECIFIED')
    expect(record.body).toBe('hello')
    expect(record.attributes).toEqual({ a: 1 })
    expect(record.traceId).toBeUndefined()

    const detailed = createLogRecord({
      timestamp: 5,
      observedTimestamp: 6,
      severityNumber: SeverityNumber.WARN,
      body: { message: 'structured' },
      traceId: 'a'.repeat(32),
      spanId: 'b'.repeat(16),
      eventName: 'cache.miss',
      exception: { type: 'Error', message: 'x' },
    })
    expect(detailed.severityText).toBe('WARN')
    expect(detailed.timestamp).toBe(5)
    expect(detailed.observedTimestamp).toBe(6)
    expect(detailed.eventName).toBe('cache.miss')
    expect(detailed.exception).toEqual({ type: 'Error', message: 'x' })

    const fromText = createLogRecord({ severityText: 'error2' })
    expect(fromText.severityNumber).toBe(SeverityNumber.ERROR2)
    expect(fromText.severityText).toBe('ERROR2')
  })

  test('builds records from errors', () => {
    const record = logRecordFromError(new TypeError('bad'), { attributes: { route: '/x' } })
    expect(record.severityNumber).toBe(SeverityNumber.ERROR)
    expect(record.body).toBe('bad')
    expect(record.exception?.type).toBe('TypeError')
    expect(record.exception?.stacktrace).toContain('TypeError')
    expect(record.attributes).toEqual({ route: '/x' })

    const stringError = logRecordFromError('plain string')
    expect(stringError.exception?.type).toBe('string')
    expect(stringError.body).toBe('plain string')

    const custom = logRecordFromError(new Error('x'), { body: 'override', severityNumber: SeverityNumber.FATAL })
    expect(custom.body).toBe('override')
    expect(custom.severityNumber).toBe(SeverityNumber.FATAL)
  })
})

describe('loggers', () => {
  test('noop logger drops everything', () => {
    NOOP_LOGGER.emit(createLogRecord({ body: 'x' }))
    expect(NOOP_LOGGER.enabled()).toBe(false)
  })

  test('proxy logger upgrades after a provider is installed', () => {
    const provider = new ProxyLoggerProvider()
    const logger = provider.getLogger('early', '1.0')
    const emitted: LogRecord[] = []
    expect(logger.enabled()).toBe(false)
    logger.emit(createLogRecord({ body: 'dropped' }))
    expect(emitted).toHaveLength(0)

    provider.setDelegate({
      getLogger: (name, version) => ({
        emit: (record) => void emitted.push(record),
        enabled: () => name === 'early' && version === '1.0',
      }),
    })
    expect(logger.enabled()).toBe(true)
    logger.emit(createLogRecord({ body: 'kept' }))
    expect(emitted).toHaveLength(1)
  })

  test('global provider registration routes loggers', () => {
    const emitted: LogRecord[] = []
    setGlobalLoggerProvider({
      getLogger: () => ({ emit: (record) => void emitted.push(record), enabled: () => true }),
    })
    const logger = logs.getLogger('svc')
    logger.emit(createLogRecord({ body: 'hello' }))
    expect(emitted).toHaveLength(1)
    expect(getLoggerProvider()).toBeDefined()
    logs.disable()
    expect(logs.getLogger('svc').enabled()).toBe(false)
  })
})
