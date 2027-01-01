// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import { createLogRecord, SeverityNumber } from '@zyraxon-ai/own-otel-api-logs'
import { Resource } from '@zyraxon-ai/own-otel-resources'
import {
  BatchLogRecordProcessor,
  ConsoleLogRecordExporter,
  ExportResultCode,
  filteringProcessor,
  InMemoryLogRecordExporter,
  logExporterFrom,
  LoggerProvider,
  MultiLogRecordProcessor,
  redactingLogProcessor,
  samplingLogProcessor,
  severityFilterProcessor,
  SimpleLogRecordProcessor,
  summarizeLogRecord,
  type LogRecordExporter,
} from '../src/index.ts'

const resource = Resource.fromAttributes({ 'service.name': 'logs-test' })

function provider(config: ConstructorParameters<typeof LoggerProvider>[0] = {}) {
  const exporter = new InMemoryLogRecordExporter()
  const processor = new SimpleLogRecordProcessor(exporter)
  const instance = new LoggerProvider({ resource, processors: [processor], ...config })
  return { instance, exporter, processor }
}

describe('LoggerProvider', () => {
  test('adds resource and scope to emitted records', () => {
    const { instance, exporter } = provider()
    const logger = instance.getLogger('svc', '1.2.3')
    logger.emit(createLogRecord({ body: 'hello', attributes: { a: 1 } }))
    const [record] = exporter.getFinishedLogRecords()
    expect(record!.body).toBe('hello')
    expect(record!.resource.getAttributes()['service.name']).toBe('logs-test')
    expect(record!.instrumentationScope).toEqual({ name: 'svc', version: '1.2.3' })
    expect(instance.metrics.emitted).toBe(1)
    expect(instance.metrics.loggers).toBe(1)
    expect(instance.getLogger('svc', '1.2.3')).toBe(logger)
    expect(instance.getLogger('svc', '2.0.0')).not.toBe(logger)
  })

  test('accepts raw input and level helpers', () => {
    const { instance, exporter } = provider()
    const logger = instance.getLogger('input')
    logger.emit({ body: 'raw', severityText: 'warn' })
    logger.log('error', 'level based', { code: 500 })
    logger.error(new RangeError('bad range'), { route: '/r' })
    const records = exporter.getFinishedLogRecords()
    expect(records[0]!.severityNumber).toBe(SeverityNumber.WARN)
    expect(records[1]!.severityNumber).toBe(SeverityNumber.ERROR)
    expect(records[1]!.attributes).toEqual({ code: 500 })
    expect(records[2]!.exception?.type).toBe('RangeError')
    expect(records[2]!.attributes).toEqual({ route: '/r' })
    expect(logger.enabled()).toBe(true)
    expect(logger.enabled({ severityNumber: SeverityNumber.INFO })).toBe(true)
  })

  test('drops records after shutdown', async () => {
    const { instance, exporter } = provider()
    const logger = instance.getLogger('off')
    await instance.shutdown()
    logger.emit(createLogRecord({ body: 'late' }))
    expect(exporter.getFinishedLogRecords()).toHaveLength(0)
    expect(instance.metrics.dropped).toBe(1)
    expect(instance.isShutdown).toBe(true)
    expect(logger.enabled()).toBe(false)
    await instance.forceFlush()
    expect(instance.metrics.forceFlushes).toBe(1)
  })

  test('isolates processor failures', () => {
    const broken = {
      onEmit: () => {
        throw new Error('boom')
      },
      forceFlush: async () => {},
      shutdown: async () => {},
    }
    const exporter = new InMemoryLogRecordExporter()
    const instance = new LoggerProvider({
      resource,
      processors: [broken, new SimpleLogRecordProcessor(exporter)],
    })
    instance.getLogger('iso').emit(createLogRecord({ body: 'kept' }))
    expect(exporter.getFinishedLogRecords()).toHaveLength(1)
    expect(instance.metrics.dropped).toBe(1)
  })
})

describe('processors', () => {
  test('simple processor exports every record', async () => {
    const exporter = new InMemoryLogRecordExporter()
    const processor = new SimpleLogRecordProcessor(exporter)
    const instance = new LoggerProvider({ resource, processors: [processor] })
    instance.getLogger('simple').emit(createLogRecord({ body: 'one' }))
    instance.getLogger('simple').emit(createLogRecord({ body: 'two' }))
    expect(processor.metrics.emitted).toBe(2)
    expect(processor.metrics.exportSuccesses).toBe(2)
    expect(exporter.getFinishedLogRecords()).toHaveLength(2)
    await processor.shutdown()
    processor.onEmit(createLogRecord({ body: 'late' }) as never)
    expect(processor.metrics.dropped).toBe(1)
  })

  test('batch processor flushes by size, timer and shutdown', async () => {
    const batches: number[] = []
    const exporter = logExporterFrom((records) => void batches.push(records.length))
    const processor = new BatchLogRecordProcessor(exporter, {
      maxExportBatchSize: 2,
      scheduledDelayMillis: 10,
      maxQueueSize: 4,
    })
    const instance = new LoggerProvider({ resource, processors: [processor] })
    const logger = instance.getLogger('batch')
    logger.emit(createLogRecord({ body: 'a' }))
    expect(processor.queueLength).toBe(1)
    logger.emit(createLogRecord({ body: 'b' }))
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(batches).toEqual([2])
    logger.emit(createLogRecord({ body: 'c' }))
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(batches).toEqual([2, 1])
    await processor.shutdown()
    expect(processor.metrics.exportSuccesses).toBe(2)
  })

  test('batch processor drops overflow and reports failures', async () => {
    const failing: LogRecordExporter = {
      export: (_records, callback) => callback({ code: ExportResultCode.FAILED, error: new Error('offline') }),
      shutdown: async () => {},
    }
    const processor = new BatchLogRecordProcessor(failing, {
      maxQueueSize: 2,
      maxExportBatchSize: 10,
      scheduledDelayMillis: 1000,
    })
    const instance = new LoggerProvider({ resource, processors: [processor] })
    const logger = instance.getLogger('overflow')
    for (let i = 0; i < 4; i++) logger.emit(createLogRecord({ body: `r${i}` }))
    expect(processor.metrics.dropped).toBe(2)
    await processor.forceFlush()
    expect(processor.metrics.exportFailures).toBe(1)
    expect(processor.metrics.lastError).toBe('offline')
    await processor.shutdown()
  })

  test('batch processor times out slow exporters', async () => {
    const slow: LogRecordExporter = { export: () => {}, shutdown: async () => {} }
    const processor = new BatchLogRecordProcessor(slow, { exportTimeoutMillis: 5, scheduledDelayMillis: 1000 })
    const instance = new LoggerProvider({ resource, processors: [processor] })
    instance.getLogger('slow').emit(createLogRecord({ body: 'x' }))
    await processor.forceFlush()
    expect(processor.metrics.exportFailures).toBe(1)
    expect(processor.metrics.lastError).toBe('export timeout')
    await processor.shutdown()
  })

  test('severity filter forwards only records above the threshold', () => {
    const exporter = new InMemoryLogRecordExporter()
    const filter = severityFilterProcessor(SeverityNumber.WARN, new SimpleLogRecordProcessor(exporter))
    const instance = new LoggerProvider({ resource, processors: [filter] })
    const logger = instance.getLogger('filter')
    logger.emit(createLogRecord({ severityNumber: SeverityNumber.DEBUG, body: 'debug' }))
    logger.emit(createLogRecord({ severityNumber: SeverityNumber.WARN, body: 'warn' }))
    logger.emit(createLogRecord({ severityNumber: SeverityNumber.ERROR, body: 'error' }))
    expect(exporter.getFinishedLogRecords().map((record) => record.body)).toEqual(['warn', 'error'])
    expect(filter.dropped).toBe(1)
    expect(filter.kept).toBe(2)
  })

  test('sampling keeps a deterministic fraction', () => {
    const exporter = new InMemoryLogRecordExporter()
    const sampler = samplingLogProcessor(0.25, new SimpleLogRecordProcessor(exporter))
    const instance = new LoggerProvider({ resource, processors: [sampler] })
    const logger = instance.getLogger('sampled')
    for (let i = 0; i < 8; i++) logger.emit(createLogRecord({ body: i }))
    expect(exporter.getFinishedLogRecords()).toHaveLength(2)
    expect(sampler.dropped).toBe(6)
  })

  test('filtering processor composes arbitrary predicates', () => {
    const exporter = new InMemoryLogRecordExporter()
    const filter = filteringProcessor(
      new SimpleLogRecordProcessor(exporter),
      (record) => record.attributes.env === 'prod',
    )
    const instance = new LoggerProvider({ resource, processors: [filter] })
    const logger = instance.getLogger('predicate')
    logger.emit(createLogRecord({ body: 'dev', attributes: { env: 'dev' } }))
    logger.emit(createLogRecord({ body: 'prod', attributes: { env: 'prod' } }))
    expect(exporter.getFinishedLogRecords()).toHaveLength(1)
  })

  test('multi processor fans out and isolates', async () => {
    const a = new InMemoryLogRecordExporter()
    const b = new InMemoryLogRecordExporter()
    const multi = new MultiLogRecordProcessor([
      {
        onEmit: () => {
          throw new Error('broken')
        },
        forceFlush: async () => {},
        shutdown: async () => {},
      },
      new SimpleLogRecordProcessor(a),
      new SimpleLogRecordProcessor(b),
    ])
    const instance = new LoggerProvider({ resource, processors: [multi] })
    instance.getLogger('multi').emit(createLogRecord({ body: 'fanout' }))
    expect(a.getFinishedLogRecords()).toHaveLength(1)
    expect(b.getFinishedLogRecords()).toHaveLength(1)
    await multi.forceFlush()
    await multi.shutdown()
  })
})

describe('redaction', () => {
  test('masks body, attributes and exception fields', () => {
    const exporter = new InMemoryLogRecordExporter()
    const processor = redactingLogProcessor({
      keys: ['password', 'token'],
      patterns: [/secret-\d+/g],
    })
    const instance = new LoggerProvider({
      resource,
      processors: [processor, new SimpleLogRecordProcessor(exporter)],
    })
    const logger = instance.getLogger('redact')
    logger.emit({
      body: { message: 'auth secret-123', nested: { password: 'hunter2', keep: 'visible' } },
      attributes: {
        authorization: 'Bearer abc.def.ghi',
        token: 'abc',
        nested: { apiKey: 'sk-1234567890abcdef', ok: 1 },
        list: [{ password: 'p' }],
      },
      exception: { message: 'failed with secret-9', type: 'Error' },
    })
    const [record] = exporter.getFinishedLogRecords()
    const body = record!.body as Record<string, unknown>
    expect(body.message).toBe('auth [redacted]')
    expect((body.nested as Record<string, unknown>).password).toBe('[redacted]')
    expect((body.nested as Record<string, unknown>).keep).toBe('visible')
    expect(record!.attributes.authorization).toBe('Bearer [redacted]')
    expect(record!.attributes.token).toBe('[redacted]')
    expect((record!.attributes.nested as Record<string, unknown>).apiKey).toBe('[redacted]')
    expect(record!.exception?.message).toBe('failed with [redacted]')
  })

  test('bounds traversal depth and honours custom replacement', () => {
    const exporter = new InMemoryLogRecordExporter()
    const processor = redactingLogProcessor({ maxDepth: 2, replacement: '***' })
    const instance = new LoggerProvider({
      resource,
      processors: [processor, new SimpleLogRecordProcessor(exporter)],
    })
    let deep: Record<string, unknown> = { end: 'x' }
    for (let i = 0; i < 6; i++) deep = { next: deep }
    instance.getLogger('deep').emit({ body: deep as never })
    const [record] = exporter.getFinishedLogRecords()
    expect(JSON.stringify(record!.body)).toContain('depth-limit')
  })
})

describe('exporters', () => {
  test('console exporter writes one json line per record', async () => {
    const chunks: string[] = []
    const exporter = new ConsoleLogRecordExporter({ write: (chunk) => void chunks.push(chunk) })
    const instance = new LoggerProvider({ resource, processors: [new SimpleLogRecordProcessor(exporter)] })
    instance.getLogger('console', '1.0').emit(createLogRecord({ body: 'printed', attributes: { a: 1 } }))
    const payload = JSON.parse(chunks[0]!)
    expect(payload).toMatchObject({ body: 'printed', scope: 'console@1.0', attributes: { a: 1 } })
    expect(payload.resource['service.name']).toBe('logs-test')
    await exporter.forceFlush()
    await exporter.shutdown()
  })

  test('in-memory exporter refuses records after shutdown', async () => {
    const exporter = new InMemoryLogRecordExporter()
    await exporter.shutdown()
    const results: number[] = []
    exporter.export([], (result) => void results.push(result.code))
    expect(results).toEqual([ExportResultCode.FAILED])
    exporter.reset()
    expect(exporter.getFinishedLogRecords()).toEqual([])
  })

  test('summarizeLogRecord includes trace correlation', () => {
    const summary = summarizeLogRecord({
      ...createLogRecord({ body: 'trace', traceId: 'a'.repeat(32), spanId: 'b'.repeat(16) }),
      resource,
      instrumentationScope: { name: 'svc' },
    })
    expect(summary.traceId).toBe('a'.repeat(32))
    expect(summary.spanId).toBe('b'.repeat(16))
    expect(summary.scope).toBe('svc')
  })
})
