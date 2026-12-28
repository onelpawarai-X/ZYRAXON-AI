// Copyright (c) 2026 onelpawarai. All rights reserved.

export * as CloudTools from "./tools"

import type { ToolCall, ToolDefinition, ToolResultValue } from "@zyraxon-ai/llm"

/**
 * The bridge between the cloud's brain and this computer's hands.
 *
 * Every tool the session materialised is published to the cloud under a
 * `cloud_` name. When the agent calls one, the device executes it through the
 * same registry, permissions and output store a local turn uses, and the result
 * goes back as a marked message. The cloud never touches the filesystem itself.
 */

/** The prefix the cloud sees before every device tool. */
export const CLOUD_PREFIX = "cloud_"

export function publishedName(tool: string) {
  return `${CLOUD_PREFIX}${tool}`
}

export function localName(published: string) {
  return published.startsWith(CLOUD_PREFIX) ? published.slice(CLOUD_PREFIX.length) : published
}

export function isPublishedTool(name: string) {
  return name.startsWith(CLOUD_PREFIX)
}

export interface PublishedTool {
  readonly name: string
  readonly description: string
  readonly parameters: Record<string, unknown>
}

/**
 * The client-tool list sent when the conversation is created.
 *
 * A conversation fixes this list for its whole life, so it is built once, from
 * the definitions the session actually registered — a tool the model can see
 * here is a tool that exists, never a name invented for a manifest.
 */
export function publishTools(definitions: ReadonlyArray<ToolDefinition>): PublishedTool[] {
  return definitions.map((definition) => ({
    name: publishedName(definition.name),
    description: definition.description,
    parameters: definition.inputSchema as Record<string, unknown>,
  }))
}

/** The call the registry settles, addressed by its own name rather than the cloud's. */
export function localCall(published: string, input: Record<string, unknown>): ToolCall {
  return { type: "tool-call", id: published, name: localName(published), input }
}

/**
 * A tool result as the text the cloud reads back.
 *
 * The cloud sees only messages, so the shape has to stay readable: a text
 * result is itself, a structured one is its JSON, and a failure says plainly
 * that it failed — the agent is told to treat that line as a real failure.
 */
export function resultText(result: ToolResultValue): string {
  switch (result.type) {
    case "text":
      return typeof result.value === "string" ? result.value : JSON.stringify(result.value)
    case "json":
      return JSON.stringify(result.value)
    case "content":
      return (result.value as ReadonlyArray<unknown>)
        .map((part: unknown) => {
          if (typeof part === "string") return part
          if (part && typeof part === "object" && "text" in part) return String(part.text ?? "")
          return JSON.stringify(part)
        })
        .join("\n")
    case "error":
      return `The device tool failed: ${result.value instanceof Error ? result.value.message : String(result.value)}`
  }
  // The schema's inferred union is not provably exhaustive to every compiler
  // setting, so keep a real fallback instead of relying on the switch alone.
  return JSON.stringify(result)
}
