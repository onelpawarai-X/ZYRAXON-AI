// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * ANSI/VT escape sequence handling.
 *
 * The scanner is written against ECMA-48 rather than a single mega-regexp so
 * that unterminated OSC/DCS strings, C1 control bytes and sequences split
 * across stream chunks are handled without pathological backtracking.
 */

export type AnsiKind = "csi" | "osc" | "dcs" | "sos" | "pm" | "apc" | "esc" | "c1"

export interface AnsiTextSegment {
  readonly type: "text"
  readonly value: string
}

export interface AnsiEscapeSegment {
  readonly type: "escape"
  readonly kind: AnsiKind
  readonly value: string
  /** CSI final byte, OSC command number (as text), or the escape body. */
  readonly detail: string
  /** True when the sequence had no valid terminator and ran to end of input. */
  readonly unterminated: boolean
}

export type AnsiSegment = AnsiTextSegment | AnsiEscapeSegment

export interface AnsiMetricsSnapshot {
  /** Number of escape sequences removed by `stripAnsi`/`AnsiStreamStripper`. */
  sequences: number
  /** Number of UTF-16 code units removed. */
  removed: number
  byKind: Record<AnsiKind, number>
}

const ESC = 0x1b
const BEL = 0x07
const ST_BYTE = 0x9c
const CSI_C1 = 0x9b
const OSC_C1 = 0x9d
const DCS_C1 = 0x90
const SOS_C1 = 0x98
const PM_C1 = 0x9e
const APC_C1 = 0x9f

const C1_KIND: Record<number, AnsiKind> = {
  [CSI_C1]: "csi",
  [OSC_C1]: "osc",
  [DCS_C1]: "dcs",
  [SOS_C1]: "sos",
  [PM_C1]: "pm",
  [APC_C1]: "apc",
}

const STRING_KIND: Record<string, AnsiKind> = {
  "]": "osc",
  P: "dcs",
  X: "sos",
  "^": "pm",
  _: "apc",
}

function isFinalByte(code: number): boolean {
  return code >= 0x40 && code <= 0x7e
}

/** Parse one escape sequence starting at `start` (which points at ESC or a C1 byte). */
function scanSequence(input: string, start: number): { segment: AnsiEscapeSegment; end: number } {
  const first = input.charCodeAt(start)
  if (first !== ESC) {
    const kind = C1_KIND[first]
    if (kind === "csi") {
      let i = start + 1
      while (i < input.length) {
        const code = input.charCodeAt(i)
        if (isFinalByte(code)) {
          return {
            segment: { type: "escape", kind, value: input.slice(start, i + 1), detail: input[i]!, unterminated: false },
            end: i + 1,
          }
        }
        i++
      }
      return {
        segment: { type: "escape", kind, value: input.slice(start), detail: "", unterminated: true },
        end: input.length,
      }
    }
    // Other single-byte C1 controls (OSC/DCS as single bytes are handled above).
    if (kind) {
      const terminator = scanStringTerminator(input, start + 1)
      return {
        segment: {
          type: "escape",
          kind,
          value: input.slice(start, terminator.end),
          detail: input.slice(start + 1, terminator.contentEnd),
          unterminated: !terminator.found,
        },
        end: terminator.end,
      }
    }
    return {
      segment: { type: "escape", kind: "c1", value: input[start]!, detail: "", unterminated: false },
      end: start + 1,
    }
  }

  const next = input.charCodeAt(start + 1)
  if (Number.isNaN(next)) {
    return { segment: { type: "escape", kind: "esc", value: input.slice(start), detail: "", unterminated: true }, end: input.length }
  }
  const nextChar = input[start + 1]!

  if (nextChar === "[") {
    let i = start + 2
    while (i < input.length) {
      const code = input.charCodeAt(i)
      if (isFinalByte(code)) {
        return {
          segment: { type: "escape", kind: "csi", value: input.slice(start, i + 1), detail: input[i]!, unterminated: false },
          end: i + 1,
        }
      }
      i++
    }
    return { segment: { type: "escape", kind: "csi", value: input.slice(start), detail: "", unterminated: true }, end: input.length }
  }

  const stringKind = STRING_KIND[nextChar]
  if (stringKind) {
    const terminator = scanStringTerminator(input, start + 2)
    return {
      segment: {
        type: "escape",
        kind: stringKind,
        value: input.slice(start, terminator.end),
        detail: input.slice(start + 2, terminator.contentEnd),
        unterminated: !terminator.found,
      },
      end: terminator.end,
    }
  }

  // Two-byte escape (ESC ( B, ESC 7, ESC =, ...). Intermediates 0x20-0x2f may precede the final.
  let i = start + 1
  while (i < input.length) {
    const code = input.charCodeAt(i)
    if (code >= 0x20 && code <= 0x2f) {
      i++
      continue
    }
    if (code >= 0x30 && code <= 0x7e) {
      return {
        segment: { type: "escape", kind: "esc", value: input.slice(start, i + 1), detail: input.slice(start + 1, i + 1), unterminated: false },
        end: i + 1,
      }
    }
    break
  }
  return { segment: { type: "escape", kind: "esc", value: input.slice(start, i), detail: "", unterminated: true }, end: i }
}

function scanStringTerminator(input: string, from: number): { end: number; contentEnd: number; found: boolean } {
  let i = from
  while (i < input.length) {
    const code = input.charCodeAt(i)
    if (code === BEL || code === ST_BYTE) return { end: i + 1, contentEnd: i, found: true }
    if (code === ESC && input.charCodeAt(i + 1) === 0x5c) return { end: i + 2, contentEnd: i, found: true }
    i++
  }
  return { end: input.length, contentEnd: input.length, found: false }
}

/** Split a string into visible text and escape sequence segments. */
export function tokenizeAnsi(input: string): AnsiSegment[] {
  const segments: AnsiSegment[] = []
  let buffer = ""
  let i = 0
  const flush = () => {
    if (buffer) {
      segments.push({ type: "text", value: buffer })
      buffer = ""
    }
  }
  while (i < input.length) {
    const code = input.charCodeAt(i)
    if (code === ESC || C1_KIND[code] || (code >= 0x80 && code <= 0x9f)) {
      flush()
      const { segment, end } = scanSequence(input, i)
      segments.push(segment)
      i = end
      continue
    }
    buffer += input[i]
    i++
  }
  flush()
  return segments
}

/** True when the string contains at least one escape sequence. */
export function hasAnsi(input: string): boolean {
  if (!input) return false
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i)
    if (code === ESC || (code >= 0x80 && code <= 0x9f)) return true
  }
  return false
}

export interface StripAnsiOptions {
  /** Replace each removed sequence with this text instead of deleting it. */
  readonly replacement?: string
  /** Keep unterminated trailing sequences (useful while streaming). */
  readonly keepUnterminated?: boolean
  /** Optional metrics sink. */
  readonly metrics?: AnsiMetrics
}

/** Remove every escape sequence from `input`. */
export function stripAnsi(input: string, options: StripAnsiOptions = {}): string {
  if (!hasAnsi(input)) return input
  const replacement = options.replacement ?? ""
  let out = ""
  for (const segment of tokenizeAnsi(input)) {
    if (segment.type === "text") {
      out += segment.value
      continue
    }
    if (segment.unterminated && options.keepUnterminated) {
      out += segment.value
      continue
    }
    options.metrics?.record(segment)
    out += replacement
  }
  return out
}

/** Visible length of a string once escape sequences are removed. */
export function ansiLength(input: string): number {
  return stripAnsi(input).length
}

/** Truncate to a visible width, preserving escape sequences and appending an ellipsis. */
export function truncateAnsi(input: string, width: number, ellipsis = "…"): string {
  if (width <= 0) return ""
  if (ansiLength(input) <= width) return input
  const limit = Math.max(0, width - ellipsis.length)
  let visible = 0
  let out = ""
  let tail = ""
  let truncated = false
  for (const segment of tokenizeAnsi(input)) {
    if (segment.type === "escape") {
      if (truncated) tail += segment.value
      else out += segment.value
      continue
    }
    if (truncated) continue
    if (visible + segment.value.length <= limit) {
      out += segment.value
      visible += segment.value.length
      continue
    }
    out += segment.value.slice(0, Math.max(0, limit - visible))
    truncated = true
  }
  return truncated ? `${out}${ellipsis}${tail}` : out
}

/** Slice by visible columns while keeping escapes encountered on the way. */
export function sliceAnsi(input: string, start: number, end: number): string {
  let visible = 0
  let out = ""
  for (const segment of tokenizeAnsi(input)) {
    if (segment.type === "escape") {
      if (visible >= start) out += segment.value
      continue
    }
    const next = visible + segment.value.length
    if (next > start && visible < end) {
      const from = Math.max(0, start - visible)
      const to = Math.min(segment.value.length, end - visible)
      out += segment.value.slice(from, to)
    }
    visible = next
    if (visible >= end) break
  }
  return out
}

/** Immutable metrics accumulator shared by callers that want counters. */
export class AnsiMetrics {
  #sequences = 0
  #removed = 0
  #byKind: Record<AnsiKind, number> = { csi: 0, osc: 0, dcs: 0, sos: 0, pm: 0, apc: 0, esc: 0, c1: 0 }

  record(segment: AnsiEscapeSegment): void {
    this.#sequences++
    this.#removed += segment.value.length
    this.#byKind[segment.kind]++
  }

  get sequences(): number {
    return this.#sequences
  }

  get removed(): number {
    return this.#removed
  }

  snapshot(): AnsiMetricsSnapshot {
    return { sequences: this.#sequences, removed: this.#removed, byKind: { ...this.#byKind } }
  }

  reset(): void {
    this.#sequences = 0
    this.#removed = 0
    this.#byKind = { csi: 0, osc: 0, dcs: 0, sos: 0, pm: 0, apc: 0, esc: 0, c1: 0 }
  }
}

/**
 * Streaming stripper. Escape sequences may arrive split across chunks; the
 * pending tail is buffered until it can be resolved.
 */
export class AnsiStreamStripper {
  #pending = ""
  readonly metrics = new AnsiMetrics()

  write(chunk: string): string {
    const input = this.#pending + chunk
    this.#pending = ""
    const segments = tokenizeAnsi(input)
    const last = segments[segments.length - 1]
    if (last && last.type === "escape" && last.unterminated) {
      this.#pending = last.value
      segments.pop()
    }
    let out = ""
    for (const segment of segments) {
      if (segment.type === "text") out += segment.value
      else {
        this.metrics.record(segment)
      }
    }
    return out
  }

  end(): string {
    const pending = stripAnsi(this.#pending)
    this.#pending = ""
    return pending
  }
}

/** A regexp equivalent to the scanner, for drop-in compatibility. */
export function ansiRegex(): RegExp {
  return /[\u001B\u009B][[\]()#;?]*(?:(?:(?:[a-zA-Z\d]*(?:;[-a-zA-Z\d/#&.:=?%@~_]*)*)?(?:\u0007|\u001B\\|\u009C))|(?:(?:\d{1,4}(?:;\d{0,4})*)?[\dA-PR-TZcf-nq-uy=><~]))/g
}

export const defaultExport = stripAnsi

export default stripAnsi
