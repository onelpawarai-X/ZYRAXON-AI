// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Node/Bun trace provider.
 *
 * Adds the pieces that only make sense on a real runtime: an async context
 * manager, a detected default resource, span hooks for instrumentation, global
 * registration and a flush-on-exit hook built on `own-obs-signal-exit`.
 */
import {
  context as apiContext,
  getSpan,
  setGlobalTracerProvider,
  trace,
  type Context,
  type Span as ApiSpan,
} from '@zyraxon-ai/own-otel-api'
import { AsyncLocalStorageContextManager } from '@zyraxon-ai/own-otel-context'
import {
  defaultResource,
  detectResources,
  mergeResources,
  type Resource,
  type ResourceDetector,
} from '@zyraxon-ai/own-otel-resources'
import {
  BasicTracerProvider,
  type BasicTracerProviderConfig,
  type ReadableSpan,
  type SpanProcessor,
} from '@zyraxon-ai/own-otel-sdk-trace'
import { onExit } from '@zyraxon-ai/own-obs-signal-exit'

export interface SpanHook {
  onStart?(span: ApiSpan, parentContext: Context): void
  onEnd?(span: ReadableSpan): void
}

/** Adapts hooks to the processor interface. */
export class HookSpanProcessor implements SpanProcessor {
  constructor(readonly hooks: SpanHook[]) {}

  onStart(span: ApiSpan, parentContext: Context): void {
    for (const hook of this.hooks) {
      try {
        hook.onStart?.(span, parentContext)
      } catch {
        // instrumentation hooks must never break tracing
      }
    }
  }

  onEnd(span: ReadableSpan): void {
    for (const hook of this.hooks) {
      try {
        hook.onEnd?.(span)
      } catch {
        // ignored
      }
    }
  }

  async forceFlush(): Promise<void> {}
  async shutdown(): Promise<void> {}
}

export interface FlushOnExitOptions {
  timeoutMillis?: number
}

export interface NodeTracerProviderConfig extends BasicTracerProviderConfig {
  /** Detect env/process/host/os resources when no resource is given (default `true`). */
  autoDetectResources?: boolean
  /** Context manager to enable on `register()` (default: `AsyncLocalStorageContextManager`). */
  contextManager?: AsyncLocalStorageContextManager
  /** Instrumentation hooks, applied before the user processors. */
  spanHooks?: SpanHook[]
  /** Flush and shut down the provider on process exit/signal (default `true`). */
  flushOnExit?: boolean | FlushOnExitOptions
}

export class NodeTracerProvider extends BasicTracerProvider {
  private readonly hooks: SpanHook[] = []
  private readonly manager: AsyncLocalStorageContextManager
  private unregisterExit: (() => void) | null = null
  private registered = false

  constructor(config: NodeTracerProviderConfig = {}) {
    const { autoDetectResources: _auto, contextManager, spanHooks, flushOnExit: _flush, ...base } = config
    super({
      ...base,
      resource: base.resource ?? (config.autoDetectResources === false ? undefined : defaultResource()),
    })
    this.manager = contextManager ?? new AsyncLocalStorageContextManager()
    if (spanHooks && spanHooks.length > 0) {
      this.hooks.push(...spanHooks)
      this.addSpanProcessor(new HookSpanProcessor(spanHooks))
    }
  }

  /** Add a hook after construction (applies to spans started from now on). */
  addSpanHook(hook: SpanHook): void {
    this.hooks.push(hook)
    this.addSpanProcessor(new HookSpanProcessor([hook]))
  }

  get spanHooks(): SpanHook[] {
    return [...this.hooks]
  }

  /** Enable context propagation, install the global provider and exit flush. */
  register(config: { flushOnExit?: boolean | FlushOnExitOptions } = {}): void {
    this.manager.enable()
    setGlobalTracerProvider(this)
    this.registered = true
    const flushConfig = config.flushOnExit
    if (flushConfig !== false) {
      const options = typeof flushConfig === 'object' ? flushConfig : {}
      this.unregisterExit?.()
      this.unregisterExit = onExit(
        async () => {
          await this.forceFlush()
        },
        { alwaysLast: true, timeout: options.timeoutMillis ?? 2000 },
      )
    }
  }

  unregister(): void {
    this.unregisterExit?.()
    this.unregisterExit = null
    this.manager.disable()
    this.registered = false
  }

  get isRegistered(): boolean {
    return this.registered
  }

  get contextManager(): AsyncLocalStorageContextManager {
    return this.manager
  }

  /** The active span for the current async context. */
  getActiveSpan(): ApiSpan | undefined {
    return getSpan(apiContext.active())
  }

  /** Async resource detection for callers that build the provider after I/O. */
  static async create(
    config: NodeTracerProviderConfig & { detectors?: ResourceDetector[]; timeoutMillis?: number } = {},
  ): Promise<NodeTracerProvider> {
    const detected = await detectResources({
      detectors: config.detectors,
      timeoutMillis: config.timeoutMillis,
    })
    return new NodeTracerProvider({
      ...config,
      resource: mergeResources([detected, config.resource ?? defaultResource()]),
    })
  }
}

/** Convenience factory. */
export function createNodeTracerProvider(config: NodeTracerProviderConfig = {}): NodeTracerProvider {
  return new NodeTracerProvider(config)
}

/** Register a provider and return the global tracer bound to it. */
export function registerNodeTracerProvider(config: NodeTracerProviderConfig = {}): {
  provider: NodeTracerProvider
  tracer: ReturnType<typeof trace.getTracer>
} {
  const provider = new NodeTracerProvider(config)
  provider.register()
  return { provider, tracer: trace.getTracer('@zyraxon-ai/own-otel-sdk-trace-node') }
}

export type { Resource }
