// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, test } from "bun:test"
import { expect, sleep, startTestServer } from "../../testkit/src/index.ts"
import { succeed } from "@zyraxon-ai/own-effect"
import {
  BatchSpanProcessor,
  InMemoryExporter,
  MetricRegistry,
  OtlpHttpMetricExporter,
  OtlpHttpTraceExporter,
  SimpleSpanProcessor,
  Tracer,
  alwaysOffSampler,
  alwaysOnSampler,
  effectTracerFromOtel,
  extractTraceContext,
  formatTraceparent,
  generateSpanId,
  generateTraceId,
  injectTraceContext,
  makeTelemetry,
  parentBasedSampler,
  parseTraceparent,
  ratioSampler,
  toOtlpMetricPayload,
  toOtlpTracePayload,
  withOtelSpan,
} from "@zyraxon-ai/own-otel"

async function collector() {
  const bodies: unknown[] = []
  const server = await startTestServer(async (request) => {
    bodies.push(await request.json())
    return new Response(null, { status: 200 })
  })
  return { server, bodies, url: server.url }
}

// A fixed sleep raced the export on a loaded macOS runner: the request reached
// the collector after the assertion had already read an empty body list.
async function until(predicate: () => boolean, timeoutMs = 2_000) {
  const deadline = Date.now() + timeoutMs
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error(`condition not met within ${timeoutMs}ms`)
    await sleep(5)
  }
}

describe("identifiers and propagation", () => {
  test("generates valid 16/8 byte hex identifiers", () => {
    const traceId = generateTraceId()
    const spanId = generateSpanId()
    expect(traceId).toMatch(/^[0-9a-f]{32}$/)
    expect(spanId).toMatch(/^[0-9a-f]{16}$/)
    expect(traceId).not.toBe(generateTraceId())
    expect(spanId).not.toBe(generateSpanId())
  })

  test("round-trips traceparent headers", () => {
    const context = { traceId: "4bf92f3577b34da6a3ce929d0e0e4736", spanId: "00f067aa0ba902b7", traceFlags: 1 }
    const header = formatTraceparent(context)
    expect(header).toBe("00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01")
    expect(parseTraceparent(header)).toMatchObject(context)
  })

  test("rejects malformed traceparent values", () => {
    expect(parseTraceparent("")).toBeUndefined()
    expect(parseTraceparent("01-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01")).toBeUndefined()
    expect(parseTraceparent("00-00000000000000000000000000000000-00f067aa0ba902b7-01")).toBeUndefined()
    expect(parseTraceparent("00-nothex-00f067aa0ba902b7-01")).toBeUndefined()
  })

  test("extracts and injects headers", () => {
    const headers = new Headers({
      traceparent: "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
      tracestate: "vendor=value",
    })
    const context = extractTraceContext(headers)!
    expect(context.traceState).toBe("vendor=value")
    expect(context.isRemote).toBe(true)
    expect(extractTraceContext({})).toBeUndefined()
    expect(injectTraceContext(context, {})).toEqual({
      traceparent: "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
      tracestate: "vendor=value",
    })
  })
})

describe("samplers", () => {
  test("ratio sampler drops everything at zero and keeps everything at one", () => {
    expect(ratioSampler(0).shouldSample({ name: "a" })).toBe("drop")
    expect(ratioSampler(1).shouldSample({ name: "a" })).toBe("record-and-sample")
    expect(alwaysOnSampler.shouldSample({ name: "a" })).toBe("record-and-sample")
    expect(alwaysOffSampler.shouldSample({ name: "a" })).toBe("drop")
  })

  test("parent based sampler follows the parent flags", () => {
    const sampler = parentBasedSampler(alwaysOffSampler)
    expect(sampler.shouldSample({ name: "a" })).toBe("drop")
    expect(
      sampler.shouldSample({
        name: "a",
        parent: { traceId: generateTraceId(), spanId: generateSpanId(), traceFlags: 1 },
      }),
    ).toBe("record-and-sample")
  })
})

describe("tracer", () => {
  test("records spans with attributes, events and status", async () => {
    const exporter = new InMemoryExporter()
    const tracer = new Tracer({ serviceName: "test", processor: new SimpleSpanProcessor(exporter) })
    await tracer.withSpan("work", (span) => {
      span.setAttribute("attempt", 1)
      span.addEvent("cache-miss")
      return "done"
    })
    await tracer.forceFlush()
    const [span] = exporter.spans
    expect(span!.name).toBe("work")
    expect(span!.attributes).toEqual({ attempt: 1 })
    expect(span!.events[0]!.name).toBe("cache-miss")
    expect(span!.status.code).toBe("ok")
    expect(span!.resource["service.name"]).toBe("test")
    expect(span!.endTimeMs).toBeGreaterThanOrEqual(span!.startTimeMs)
  })

  test("nests child spans under the active span", async () => {
    const tracer = new Tracer({ serviceName: "test" })
    let parentId = ""
    await tracer.withSpan("parent", async (parent) => {
      parentId = parent.spanId
      await tracer.withSpan("child", () => undefined)
    })
    const parent = tracer.finishedSpans.find((span) => span.name === "parent")!
    const child = tracer.finishedSpans.find((span) => span.name === "child")!
    expect(child.parentSpanId).toBe(parentId)
    expect(child.traceId).toBe(parent.traceId)
  })

  test("records exceptions and marks the span as failed", async () => {
    const tracer = new Tracer({ serviceName: "test" })
    await expect(
      tracer.withSpan("boom", () => {
        throw new Error("kaput")
      }),
    ).rejects.toThrow("kaput")
    const [span] = tracer.finishedSpans
    expect(span!.status).toEqual({ code: "error", message: "kaput" })
    expect(span!.events[0]!.name).toBe("exception")
    expect(span!.events[0]!.attributes["exception.message"]).toBe("kaput")
  })

  test("honours a remote parent context", () => {
    const tracer = new Tracer({ serviceName: "test" })
    const span = tracer.startSpan("remote", {
      parent: { traceId: "4bf92f3577b34da6a3ce929d0e0e4736", spanId: "00f067aa0ba902b7", traceFlags: 1 },
    })
    span.end()
    expect(span.traceId).toBe("4bf92f3577b34da6a3ce929d0e0e4736")
    expect(tracer.finishedSpans[0]!.parentSpanId).toBe("00f067aa0ba902b7")
  })

  test("drops spans when the sampler says so", () => {
    const tracer = new Tracer({ serviceName: "test", sampler: alwaysOffSampler })
    tracer.startSpan("dropped").end()
    expect(tracer.finishedSpans).toHaveLength(0)
  })
})

describe("batch processor", () => {
  test("flushes on batch size and on shutdown", async () => {
    const exporter = new InMemoryExporter()
    const processor = new BatchSpanProcessor(exporter, { maxBatchSize: 2, scheduledDelayMs: 10 })
    const tracer = new Tracer({ serviceName: "test", processor })
    for (let index = 0; index < 2; index++) tracer.startSpan(`span-${index}`).end()
    await until(() => exporter.spans.length === 2)
    expect(exporter.spans).toHaveLength(2)

    tracer.startSpan("tail").end()
    await processor.shutdown()
    expect(exporter.spans).toHaveLength(3)
  })

  test("drops spans beyond the queue limit", async () => {
    const exporter = new InMemoryExporter()
    const processor = new BatchSpanProcessor(exporter, { maxQueueSize: 1, maxBatchSize: 100, scheduledDelayMs: 1_000 })
    const tracer = new Tracer({ serviceName: "test", processor })
    tracer.startSpan("one").end()
    tracer.startSpan("two").end()
    expect(processor.droppedCount).toBe(1)
    await processor.forceFlush()
    expect(exporter.spans).toHaveLength(1)
  })
})

describe("OTLP export", () => {
  test("serialises spans into OTLP resource/scope spans", () => {
    const tracer = new Tracer({ serviceName: "svc", scope: { name: "own-otel", version: "1.0.0" } })
    const span = tracer.startSpan("http.request", { kind: "server", attributes: { "http.method": "GET", ok: true } })
    span.addEvent("retry", { attempt: 2 })
    span.setStatus("error", "failed")
    span.end(span.toJSON().startTimeMs + 5)
    const payload = toOtlpTracePayload([span.toJSON()]) as {
      resourceSpans: Array<{ resource: { attributes: Array<{ key: string }> }; scopeSpans: Array<{ scope: { name: string }; spans: Array<Record<string, unknown>> }> }>
    }
    const resourceSpan = payload.resourceSpans[0]!
    expect(resourceSpan.resource.attributes[0]!.key).toBe("service.name")
    expect(resourceSpan.scopeSpans[0]!.scope.name).toBe("own-otel")
    const exported = resourceSpan.scopeSpans[0]!.spans[0]!
    expect(exported.name).toBe("http.request")
    expect(exported.kind).toBe(2)
    expect(exported.status).toEqual({ code: 2, message: "failed" })
    expect(exported.events).toHaveLength(1)
  })

  test("posts spans to a real OTLP endpoint", async () => {
    const { server, bodies, url } = await collector()
    try {
      const exporter = new OtlpHttpTraceExporter({ url, headers: { "x-api-key": "secret" } })
      const tracer = new Tracer({ serviceName: "svc", processor: new SimpleSpanProcessor(exporter) })
      tracer.startSpan("job").end()
      await until(() => bodies.length > 0)
      expect(exporter.requests[0]!.url).toBe(`${url}/v1/traces`)
      expect(exporter.requests[0]!.headers["x-api-key"]).toBe("secret")
      const body = bodies[0] as { resourceSpans: Array<{ scopeSpans: Array<{ spans: Array<{ name: string }> }> }> }
      expect(body.resourceSpans[0]!.scopeSpans[0]!.spans[0]!.name).toBe("job")
    } finally {
      await server.close()
    }
  })

  test("surfaces exporter failures", async () => {
    const exporter = new OtlpHttpTraceExporter({
      url: "https://collector.test",
      fetch: (async () => new Response("nope", { status: 500 })) as unknown as typeof fetch,
    })
    const tracer = new Tracer({ serviceName: "svc" })
    const span = tracer.startSpan("x")
    span.end()
    await expect(exporter.export([span.toJSON()])).rejects.toThrow("OTLP export failed with status 500")
  })
})

describe("metrics", () => {
  test("aggregates counters, gauges and histograms", () => {
    const registry = new MetricRegistry()
    registry.add("requests", 1, { route: "/a" })
    registry.add("requests", 2, { route: "/a" })
    registry.add("queue", 5, {}, { type: "gauge" })
    registry.add("queue", 3, {}, { type: "gauge" })
    registry.observe("latency", 12, { route: "/a" }, { bounds: [10, 50] })
    registry.observe("latency", 40, { route: "/a" }, { bounds: [10, 50] })

    const [counter, gauge, histogram] = registry.snapshot()
    expect(counter!.points[0]!.value).toBe(3)
    expect(gauge!.points[0]!.value).toBe(3)
    expect(histogram!.points[0]).toMatchObject({ count: 2, sum: 52 })
    expect(histogram!.points[0]!.bucketCounts).toEqual([0, 2, 0])
  })

  test("serialises metrics into OTLP payloads", () => {
    const registry = new MetricRegistry()
    registry.add("requests", 4, { route: "/a" })
    registry.observe("latency", 20, {}, { bounds: [10, 50] })
    const payload = toOtlpMetricPayload(registry.snapshot(), { "service.name": "svc" }) as {
      resourceMetrics: Array<{ scopeMetrics: Array<{ metrics: Array<Record<string, any>> }> }>
    }
    const metrics = payload.resourceMetrics[0]!.scopeMetrics[0]!.metrics
    expect(metrics[0]!.sum.dataPoints[0].asDouble).toBe(4)
    expect(metrics[0]!.sum.isMonotonic).toBe(true)
    expect(metrics[1]!.histogram.dataPoints[0].count).toBe("1")
  })

  test("exports metrics over OTLP/HTTP", async () => {
    const { server, bodies, url } = await collector()
    try {
      const registry = new MetricRegistry()
      registry.add("requests", 1)
      const exporter = new OtlpHttpMetricExporter({ url })
      await exporter.export(registry.snapshot(), { "service.name": "svc" })
      expect((bodies[0] as { resourceMetrics: unknown[] }).resourceMetrics).toHaveLength(1)
    } finally {
      await server.close()
    }
  })
})

describe("effect bridge", () => {
  test("adapts the OTel tracer to the effect tracer contract", async () => {
    const tracer = new Tracer({ serviceName: "svc" })
    const effectTracer = effectTracerFromOtel(tracer)
    const span = effectTracer.span("effect-work", { attempt: 1 })
    span.setAttribute("stage", "start")
    span.addEvent("tick")
    span.setStatus("ok")
    span.end()
    expect(effectTracer.finishedSpans).toHaveLength(1)
    const [recorded] = tracer.finishedSpans
    expect(recorded!.name).toBe("effect-work")
    expect(recorded!.attributes).toEqual({ attempt: 1, stage: "start" })
    expect(recorded!.events[0]!.name).toBe("tick")
  })

  test("wraps effects in spans and preserves results", async () => {
    const tracer = new Tracer({ serviceName: "svc" })
    const effect = withOtelSpan(tracer, "effect", succeed(21), { component: "test" })
    const exit = await effect.run({
      services: new Map(),
      fiberId: 1,
      clock: { now: () => Date.now(), sleep: async () => {} },
      logger: { log: () => {} },
      tracer: effectTracerFromOtel(tracer),
      fiberRefs: new Map(),
    } as never)
    expect(exit._tag).toBe("Success")
    expect(tracer.finishedSpans[0]!.name).toBe("effect")
    expect(tracer.finishedSpans[0]!.status.code).toBe("ok")
  })
})

describe("telemetry factory", () => {
  test("wires a batching tracer", async () => {
    const exporter = new InMemoryExporter()
    const { tracer } = makeTelemetry({ serviceName: "svc", exporter })
    tracer.startSpan("one").end()
    await tracer.shutdown()
    expect(exporter.spans).toHaveLength(1)
  })
})
