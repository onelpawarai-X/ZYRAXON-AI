// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterEach, describe, expect, test } from 'bun:test'
import { context, getSpan, trace, SpanStatusCode, TraceFlags } from '@zyraxon-ai/own-otel-api'
import { processDetector, Resource } from '@zyraxon-ai/own-otel-resources'
import { InMemorySpanExporter, SimpleSpanProcessor, type ReadableSpan } from '@zyraxon-ai/own-otel-sdk-trace'
import { emitExit, reset as resetExit } from '@zyraxon-ai/own-obs-signal-exit'
import {
  createNodeTracerProvider,
  HookSpanProcessor,
  NodeTracerProvider,
  registerNodeTracerProvider,
} from '../src/index.ts'

const resource = Resource.fromAttributes({ 'service.name': 'node-test' })

function provider(config: ConstructorParameters<typeof NodeTracerProvider>[0] = {}) {
  const exporter = new InMemorySpanExporter()
  const instance = new NodeTracerProvider({
    resource,
    spanProcessors: [new SimpleSpanProcessor(exporter)],
    ...config,
  })
  return { instance, exporter }
}

afterEach(() => {
  trace.disable()
  resetExit()
})

describe('NodeTracerProvider', () => {
  test('uses a detected default resource', () => {
    const instance = new NodeTracerProvider({ autoDetectResources: true })
    const attributes = instance.resource.getAttributes()
    expect(attributes['process.pid']).toBe(process.pid)
    expect(attributes['telemetry.sdk.name']).toBe('zyraxon-otel')
    expect(attributes['service.name']).toBeDefined()
    const minimal = new NodeTracerProvider({ autoDetectResources: false })
    expect(minimal.resource.getAttributes()).toEqual({})
  })

  test('register enables context propagation and the global provider', async () => {
    const { instance, exporter } = provider()
    instance.register({ flushOnExit: false })
    expect(instance.isRegistered).toBe(true)
    expect(instance.contextManager.isEnabled).toBe(true)
    const tracer = trace.getTracer('registered')
    expect(tracer).toBe(instance.getTracer('registered'))
    await tracer.startActiveSpan('request', async (span) => {
      await new Promise((resolve) => setTimeout(resolve, 1))
      expect(getSpan(context.active())).toBe(span)
      span.setStatus({ code: SpanStatusCode.OK })
    })
    expect(exporter.getFinishedSpans()).toHaveLength(1)
    instance.unregister()
    expect(instance.contextManager.isEnabled).toBe(false)
  })

  test('span hooks observe start and end', () => {
    const started: string[] = []
    const ended: ReadableSpan[] = []
    const { instance, exporter } = provider({
      spanHooks: [
        {
          onStart: (span) => void started.push(span.spanContext().spanId),
          onEnd: (span) => void ended.push(span),
        },
      ],
    })
    instance.addSpanHook({ onStart: () => void started.push('second-hook') })
    const span = instance.getTracer('hooks').startSpan('hooked')
    span.end()
    expect(started[0]).toBe(span.spanContext().spanId)
    expect(started).toContain('second-hook')
    expect(ended).toHaveLength(1)
    expect(exporter.getFinishedSpans()).toHaveLength(1)
    expect(instance.spanHooks).toHaveLength(2)
  })

  test('hook failures do not break tracing', () => {
    const { instance, exporter } = provider({
      spanHooks: [
        {
          onStart: () => {
            throw new Error('hook')
          },
          onEnd: () => {
            throw new Error('hook')
          },
        },
      ],
    })
    instance.getTracer('hooks').startSpan('safe').end()
    expect(exporter.getFinishedSpans()).toHaveLength(1)
  })

  test('flushes on process exit when registered', async () => {
    const { instance, exporter } = provider()
    instance.register()
    instance.getTracer('exit').startSpan('pending').end()
    await emitExit(0, null)
    expect(exporter.getFinishedSpans()).toHaveLength(1)
    instance.unregister()
  })

  test('create() merges detected and explicit resources', async () => {
    const instance = await NodeTracerProvider.create({
      resource,
      autoDetectResources: false,
      detectors: [
        { name: 'custom', detect: () => Resource.fromAttributes({ 'deployment.environment': 'test' }) },
        processDetector(),
      ],
    })
    expect(instance.resource.getAttributes()).toMatchObject({
      'service.name': 'node-test',
      'deployment.environment': 'test',
    })
    expect(instance.resource.getAttributes()['process.pid']).toBe(process.pid)
  })

  test('factory helpers wire a tracer', () => {
    const { provider: instance, tracer } = registerNodeTracerProvider({
      resource,
      flushOnExit: false,
      spanProcessors: [],
    })
    expect(instance.isRegistered).toBe(true)
    expect(tracer.startSpan('via-helper').spanContext().traceFlags).toBe(TraceFlags.SAMPLED)
    expect(createNodeTracerProvider({ resource }).resource.getAttributes()['service.name']).toBe('node-test')
    instance.unregister()
  })

  test('HookSpanProcessor forwards to every hook', async () => {
    const events: string[] = []
    const processor = new HookSpanProcessor([
      { onStart: () => void events.push('a:start'), onEnd: () => void events.push('a:end') },
      { onStart: () => void events.push('b:start') },
    ])
    const { instance } = provider({ spanProcessors: [processor] })
    const span = instance.getTracer('proc').startSpan('p')
    span.end()
    await processor.forceFlush()
    await processor.shutdown()
    expect(events).toEqual(['a:start', 'b:start', 'a:end'])
  })
})
