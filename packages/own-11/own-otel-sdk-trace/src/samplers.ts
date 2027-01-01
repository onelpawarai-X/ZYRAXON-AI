// Copyright (c) 2027 onelpawarai. All rights reserved.

import { SpanKind, TraceFlags, TraceState, type Attributes, type Context } from '@zyraxon-ai/own-otel-api'
import { getSpan } from '@zyraxon-ai/own-otel-api'
import { SamplingDecision, type Sampler, type SamplingResult, type SpanLink } from './types.ts'

export class AlwaysOnSampler implements Sampler {
  shouldSample(_context?: Context, _traceId?: string, _spanName?: string, _spanKind?: SpanKind, _attributes?: Attributes, _links?: SpanLink[]): SamplingResult {
    return { decision: SamplingDecision.RECORD_AND_SAMPLED }
  }
  toString(): string {
    return 'AlwaysOnSampler'
  }
}

export class AlwaysOffSampler implements Sampler {
  shouldSample(_context?: Context, _traceId?: string, _spanName?: string, _spanKind?: SpanKind, _attributes?: Attributes, _links?: SpanLink[]): SamplingResult {
    return { decision: SamplingDecision.NOT_RECORD }
  }
  toString(): string {
    return 'AlwaysOffSampler'
  }
}

const TWO_POW_64 = 1n << 64n

/** Sample a deterministic fraction of trace ids (uniform over the id space). */
export class TraceIdRatioBasedSampler implements Sampler {
  readonly ratio: number
  private readonly threshold: bigint

  constructor(ratio: number) {
    this.ratio = Math.min(1, Math.max(0, ratio))
    this.threshold = (BigInt(Math.round(this.ratio * 1_000_000)) * TWO_POW_64) / 1_000_000n
  }

  shouldSample(_context: Context | undefined, traceId: string, _spanName?: string, _spanKind?: SpanKind, _attributes?: Attributes, _links?: SpanLink[]): SamplingResult {
    if (this.ratio >= 1) return { decision: SamplingDecision.RECORD_AND_SAMPLED }
    if (this.ratio <= 0) return { decision: SamplingDecision.NOT_RECORD }
    const value = BigInt(`0x${traceId.slice(-16)}`)
    return value < this.threshold
      ? { decision: SamplingDecision.RECORD_AND_SAMPLED }
      : { decision: SamplingDecision.NOT_RECORD }
  }

  toString(): string {
    return `TraceIdRatioBasedSampler{${this.ratio}}`
  }
}

export interface ParentBasedOptions {
  root?: Sampler
  remoteParentSampled?: Sampler
  remoteParentNotSampled?: Sampler
  localParentSampled?: Sampler
  localParentNotSampled?: Sampler
}

/** Delegate by parent presence, remoteness and parent sampling flag. */
export class ParentBasedSampler implements Sampler {
  private readonly root: Sampler
  private readonly remoteParentSampled: Sampler
  private readonly remoteParentNotSampled: Sampler
  private readonly localParentSampled: Sampler
  private readonly localParentNotSampled: Sampler

  constructor(options: ParentBasedOptions = {}) {
    this.root = options.root ?? new AlwaysOnSampler()
    this.remoteParentSampled = options.remoteParentSampled ?? new AlwaysOnSampler()
    this.remoteParentNotSampled = options.remoteParentNotSampled ?? new AlwaysOffSampler()
    this.localParentSampled = options.localParentSampled ?? new AlwaysOnSampler()
    this.localParentNotSampled = options.localParentNotSampled ?? new AlwaysOffSampler()
  }

  shouldSample(
    context: Context,
    traceId: string,
    spanName: string,
    spanKind: SpanKind,
    attributes: Attributes,
    links: SpanLink[],
  ): SamplingResult {
    const parent = getSpan(context)?.spanContext()
    if (!parent) return this.root.shouldSample(context, traceId, spanName, spanKind, attributes, links)
    const sampled = (parent.traceFlags & TraceFlags.SAMPLED) === TraceFlags.SAMPLED
    const sampler = parent.isRemote
      ? sampled
        ? this.remoteParentSampled
        : this.remoteParentNotSampled
      : sampled
        ? this.localParentSampled
        : this.localParentNotSampled
    return sampler.shouldSample(context, traceId, spanName, spanKind, attributes, links)
  }

  toString(): string {
    return `ParentBasedSampler{root=${this.root}}`
  }
}

/** Token bucket: samples at most `maxPerSecond`, recording the rest unsampled. */
export class RateLimitingSampler implements Sampler {
  private windowStart: number
  private count = 0

  constructor(
    readonly maxPerSecond: number,
    private readonly now: () => number = Date.now,
  ) {
    this.windowStart = this.now()
  }

  shouldSample(_context?: Context, _traceId?: string, _spanName?: string, _spanKind?: SpanKind, _attributes?: Attributes, _links?: SpanLink[]): SamplingResult {
    const now = this.now()
    if (now - this.windowStart >= 1000) {
      this.windowStart = now
      this.count = 0
    }
    if (this.count < this.maxPerSecond) {
      this.count++
      return { decision: SamplingDecision.RECORD_AND_SAMPLED }
    }
    return { decision: SamplingDecision.RECORD_ONLY }
  }

  toString(): string {
    return `RateLimitingSampler{${this.maxPerSecond}/s}`
  }
}

/** Route to the first sampler that returns a decision other than RECORD_ONLY. */
export class CompositeSampler implements Sampler {
  constructor(private readonly samplers: Sampler[]) {}

  shouldSample(
    context: Context,
    traceId: string,
    spanName: string,
    spanKind: SpanKind,
    attributes: Attributes,
    links: SpanLink[],
  ): SamplingResult {
    for (const sampler of this.samplers) {
      const result = sampler.shouldSample(context, traceId, spanName, spanKind, attributes, links)
      if (result.decision !== SamplingDecision.RECORD_ONLY) return result
    }
    return { decision: SamplingDecision.RECORD_ONLY }
  }

  toString(): string {
    return `CompositeSampler{${this.samplers.map(String).join(',')}}`
  }
}

/** Build a sampler from a predicate; `true` samples, `false` records only. */
export function predicateSampler(
  predicate: (traceId: string, spanName: string, attributes: Attributes) => boolean,
  attributes?: Attributes,
): Sampler {
  return {
    shouldSample: (_context, traceId, spanName, _kind, spanAttributes) => ({
      decision: predicate(traceId, spanName, spanAttributes) ? SamplingDecision.RECORD_AND_SAMPLED : SamplingDecision.NOT_RECORD,
      ...(attributes ? { attributes } : {}),
    }),
    toString: () => 'PredicateSampler',
  }
}

/** Propagate the parent trace state into the child sampling result. */
export function withTraceState(result: SamplingResult, traceState: TraceState | undefined): SamplingResult {
  if (!traceState || traceState.size === 0) return result
  return { ...result, traceState }
}
