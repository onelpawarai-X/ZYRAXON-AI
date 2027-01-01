// Copyright (c) 2027 onelpawarai. All rights reserved.

/** Streaming-safe JSON parsing and repair for partial model output. */

export interface PartialJsonResult {
  value: unknown
  isComplete: boolean
}

/**
 * Parses possibly-truncated JSON produced token-by-token. Incomplete strings,
 * arrays and objects are closed so callers can render partial state.
 */
export function parsePartialJson(text: string): PartialJsonResult {
  const trimmed = text.trim()
  if (trimmed === "") return { value: undefined, isComplete: false }
  try {
    return { value: JSON.parse(trimmed), isComplete: true }
  } catch {
    // fall through to repair
  }
  const repaired = repairJson(trimmed)
  try {
    return { value: JSON.parse(repaired.json), isComplete: repaired.complete && repaired.json === trimmed }
  } catch {
    return { value: undefined, isComplete: false }
  }
}

export function repairJson(text: string): { json: string; complete: boolean } {
  let out = ""
  const stack: string[] = []
  let inString = false
  let escaped = false
  let complete = true

  for (let i = 0; i < text.length; i++) {
    const char = text[i]!
    out += char
    if (inString) {
      if (escaped) escaped = false
      else if (char === "\\") escaped = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') inString = true
    else if (char === "{" || char === "[") stack.push(char)
    else if (char === "}" || char === "]") {
      const open = stack.pop()
      if (!open || (char === "}" && open !== "{") || (char === "]" && open !== "[")) {
        complete = false
        break
      }
    }
  }

  if (inString) {
    if (escaped) out = out.slice(0, -1)
    out += '"'
    complete = false
  }

  // A trailing comma or dangling key needs trimming before closing brackets.
  out = out.replace(/,\s*$/, "").replace(/,\s*"[^"]*"\s*:?\s*$/, "")
  while (stack.length > 0) {
    const open = stack.pop()
    out += open === "{" ? "}" : "]"
    complete = false
  }
  return { json: out, complete }
}

/**
 * Extracts the first JSON value from a model response that may include
 * prose, markdown fences or trailing commentary.
 */
export function extractJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text)
  const candidates = [fenced?.[1], text]
  for (const candidate of candidates) {
    if (!candidate) continue
    const direct = parsePartialJson(candidate)
    if (direct.value !== undefined && direct.isComplete) return direct.value
    const start = candidate.search(/[{[]/)
    if (start === -1) continue
    const end = balancedEnd(candidate, start)
    if (end !== -1) {
      try {
        return JSON.parse(candidate.slice(start, end))
      } catch {
        // fall through to repair
      }
    }
    const parsed = parsePartialJson(candidate.slice(start))
    if (parsed.value !== undefined) return parsed.value
  }
  return undefined
}

/** Index just past the balanced JSON value starting at `start`, or -1. */
function balancedEnd(text: string, start: number): number {
  const open = text[start]
  if (open !== "{" && open !== "[") return -1
  let depth = 0
  let inString = false
  let escaped = false
  for (let i = start; i < text.length; i++) {
    const char = text[i]!
    if (inString) {
      if (escaped) escaped = false
      else if (char === "\\") escaped = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') inString = true
    else if (char === "{" || char === "[") depth++
    else if (char === "}" || char === "]") {
      depth--
      if (depth === 0) return i + 1
    }
  }
  return -1
}

/** Incremental parser that reports the newest parsed snapshot per delta. */
export class StreamingJsonParser {
  private buffer = ""
  private lastValue: unknown

  push(delta: string): { value: unknown; changed: boolean; isComplete: boolean } {
    this.buffer += delta
    const result = parsePartialJson(this.buffer)
    const changed = result.value !== undefined && JSON.stringify(result.value) !== JSON.stringify(this.lastValue)
    if (changed) this.lastValue = result.value
    return { value: result.value ?? this.lastValue, changed, isComplete: result.isComplete }
  }

  get text(): string {
    return this.buffer
  }
}
