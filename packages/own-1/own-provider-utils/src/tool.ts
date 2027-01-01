// Copyright (c) 2027 onelpawarai. All rights reserved.

import type { JSONSchema, JSONValue, ToolCallPart, ToolResultOutput } from "@zyraxon-ai/own-provider"
import { assertValidToolInput } from "./schema.ts"
import { parsePartialJson } from "./json.ts"

export interface ToolCallDelta {
  index?: number
  id?: string
  name?: string
  argumentsDelta?: string
}

interface PendingToolCall {
  id?: string
  name?: string
  argumentsText: string
}

/**
 * Accumulates streamed tool-call fragments. Handles OpenAI's index-based
 * deltas, Anthropic's per-block ids and providers that resend the full
 * argument blob on every chunk.
 */
export class ToolCallAccumulator {
  private readonly pending = new Map<string, PendingToolCall>()
  private readonly indexToKey = new Map<number, string>()
  private order: string[] = []
  private counter = 0

  add(delta: ToolCallDelta): string {
    let key: string
    if (delta.id) {
      key = delta.id
      if (delta.index !== undefined) this.indexToKey.set(delta.index, key)
    } else if (delta.index !== undefined) {
      key = this.indexToKey.get(delta.index) ?? `index-${delta.index}`
      this.indexToKey.set(delta.index, key)
    } else {
      key = `anon-${this.counter++}`
    }
    let entry = this.pending.get(key)
    if (!entry) {
      entry = { argumentsText: "" }
      this.pending.set(key, entry)
      this.order.push(key)
    }
    if (delta.id) entry.id = delta.id
    if (delta.name) entry.name = delta.name
    if (delta.argumentsDelta !== undefined) entry.argumentsText += delta.argumentsDelta
    return key
  }

  get size(): number {
    return this.pending.size
  }

  partial(key: string): { id?: string; name?: string; input: JSONValue | undefined } | undefined {
    const entry = this.pending.get(key)
    if (!entry) return undefined
    const { value } = parsePartialJson<JSONValue>(entry.argumentsText)
    return { id: entry.id, name: entry.name, input: value }
  }

  finish(): ToolCallPart[] {
    const calls: ToolCallPart[] = []
    for (const key of this.order) {
      const entry = this.pending.get(key)
      if (!entry || !entry.name) continue
      const { value } = parsePartialJson<JSONValue>(entry.argumentsText)
      calls.push({
        type: "tool-call",
        toolCallId: entry.id ?? key,
        toolName: entry.name,
        input: (value ?? {}) as JSONValue,
      })
    }
    this.pending.clear()
    this.order = []
    return calls
  }

  reset(): void {
    this.pending.clear()
    this.indexToKey.clear()
    this.order = []
  }
}

/** Parses and validates a tool call against its declared schema. */
export function parseToolCall(toolCallId: string, toolName: string, rawArguments: string, schema?: JSONSchema): ToolCallPart {
  const { value } = parsePartialJson<JSONValue>(rawArguments)
  const input = (value ?? {}) as JSONValue
  if (schema) assertValidToolInput(toolName, input, schema, toolCallId)
  return { type: "tool-call", toolCallId, toolName, input }
}

/** Flattens any tool-result output into text for providers without JSON results. */
export function toolResultToText(output: ToolResultOutput): string {
  switch (output.type) {
    case "text":
    case "error-text":
      return output.value
    case "json":
    case "error-json":
      return JSON.stringify(output.value)
    case "content":
      return output.value.map((part) => (part.type === "text" ? part.text : `[${part.mediaType}]`)).join("\n")
    default:
      return ""
  }
}

export function toolResultToJson(output: ToolResultOutput): JSONValue {
  switch (output.type) {
    case "text":
      return output.value
    case "error-text":
      return { error: output.value }
    case "json":
      return output.value
    case "error-json":
      return { error: output.value }
    case "content":
      return output.value.map((part): JSONValue =>
        part.type === "text" ? { type: "text", text: part.text } : { type: "file", mediaType: part.mediaType },
      )
    default:
      return null
  }
}

/** Collects the JSON schema for a named tool from a tool list. */
export function findToolSchema(tools: Array<{ type: string; name: string; inputSchema?: JSONSchema }> | undefined, name: string): JSONSchema | undefined {
  return tools?.find((tool) => tool.name === name)?.inputSchema
}
