// Copyright (c) 2026 onelpawarai. All rights reserved.

import { JSONParseError } from "@zyraxon-ai/own-provider"

export function safeJsonParse<T = unknown>(text: string): { success: true; value: T } | { success: false; error: JSONParseError } {
  try {
    return { success: true, value: JSON.parse(text) as T }
  } catch (error) {
    return { success: false, error: new JSONParseError(text, error) }
  }
}

export function parseJson<T = unknown>(text: string): T {
  const result = safeJsonParse<T>(text)
  if (!result.success) throw result.error
  return result.value
}

/** Parses JSON, falling back to `undefined` for empty bodies (204/202). */
export function parseJsonOrUndefined<T = unknown>(text: string): T | undefined {
  const trimmed = text.trim()
  if (trimmed.length === 0) return undefined
  return parseJson<T>(trimmed)
}

/** Removes ```json fences that models like to wrap structured output in. */
export function stripCodeFences(text: string): string {
  const trimmed = text.trim()
  const fenced = /^```[a-zA-Z0-9_-]*\s*\n?([\s\S]*?)\n?```$/.exec(trimmed)
  return fenced ? fenced[1].trim() : trimmed
}

/** Extracts the first balanced JSON object/array from free-form text. */
export function extractJson(text: string): string | undefined {
  const source = stripCodeFences(text)
  for (let start = 0; start < source.length; start++) {
    const char = source[start]
    if (char !== "{" && char !== "[") continue
    let depth = 0
    let inString = false
    let escaped = false
    for (let i = start; i < source.length; i++) {
      const c = source[i]
      if (inString) {
        if (escaped) escaped = false
        else if (c === "\\") escaped = true
        else if (c === '"') inString = false
        continue
      }
      if (c === '"') inString = true
      else if (c === "{" || c === "[") depth++
      else if (c === "}" || c === "]") {
        depth--
        if (depth === 0) return source.slice(start, i + 1)
      }
    }
  }
  return undefined
}

export function tryExtractJsonValue<T = unknown>(text: string): T | undefined {
  const candidate = extractJson(text)
  if (!candidate) return undefined
  const result = safeJsonParse<T>(candidate)
  return result.success ? result.value : undefined
}

/**
 * Tolerant parser for streamed tool arguments. Returns the best-effort value
 * plus whether the input was syntactically complete.
 */
export function parsePartialJson<T = unknown>(text: string): { value: T | undefined; isComplete: boolean } {
  const trimmed = text.trim()
  if (trimmed.length === 0) return { value: undefined, isComplete: false }
  try {
    return { value: JSON.parse(trimmed) as T, isComplete: true }
  } catch {
    // fall through to repair
  }
  const repaired = repairJson(trimmed)
  if (repaired === undefined) return { value: undefined, isComplete: false }
  try {
    return { value: JSON.parse(repaired) as T, isComplete: false }
  } catch {
    return { value: undefined, isComplete: false }
  }
}

/** Closes unterminated strings, objects and arrays so partial JSON becomes parseable. */
export function repairJson(text: string): string | undefined {
  const stack: Array<"{" | "["> = []
  let inString = false
  let escaped = false
  let out = ""
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (inString) {
      out += char
      if (escaped) escaped = false
      else if (char === "\\") escaped = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') {
      inString = true
      out += char
    } else if (char === "{" || char === "[") {
      stack.push(char)
      out += char
    } else if (char === "}" || char === "]") {
      const expected = char === "}" ? "{" : "["
      if (stack[stack.length - 1] !== expected) return undefined
      stack.pop()
      out += char
    } else {
      out += char
    }
  }
  if (inString) out += '"'
  // A trailing comma or dangling key is common while streaming.
  out = out.replace(/,\s*$/, "").replace(/,\s*([}\]])/g, "$1")
  if (/:\s*$/.test(out)) out += "null"
  for (let i = stack.length - 1; i >= 0; i--) out += stack[i] === "{" ? "}" : "]"
  return out
}

/** Deterministic JSON stringify with sorted keys, used for cache keys and signatures. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null"
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(",")}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(",")}}`
}

export function jsonClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}
