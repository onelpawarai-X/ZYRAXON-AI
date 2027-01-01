// Copyright (c) 2027 onelpawarai. All rights reserved.

import { InvalidArgumentError } from "./errors.ts"
import { asJsonSchema } from "./schema.ts"
import type { JSONSchema, Tool, ToolSet } from "./types.ts"

export interface ToolDefinition<Input = unknown, Output = unknown> {
  description?: string
  inputSchema: JSONSchema | { jsonSchema: JSONSchema } | { "~standard": { jsonSchema: JSONSchema } }
  execute?: Tool<Input, Output>["execute"]
  providerOptions?: Record<string, unknown>
  needsApproval?: boolean
}

/** Declares a typed tool with a JSON Schema input contract. */
export function tool<Input = unknown, Output = unknown>(definition: ToolDefinition<Input, Output>): Tool<Input, Output> {
  if (!definition.inputSchema) throw new InvalidArgumentError("tool() requires an inputSchema")
  return {
    description: definition.description,
    inputSchema: asJsonSchema(definition.inputSchema),
    execute: definition.execute,
    providerOptions: definition.providerOptions,
    needsApproval: definition.needsApproval,
  }
}

/** Tool whose schema is only known at runtime (MCP tools, dynamic registries). */
export function dynamicTool(definition: ToolDefinition): Tool {
  return tool(definition)
}

export function isToolSet(value: unknown): value is ToolSet {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export function validateToolSet(tools: ToolSet | undefined): asserts tools is ToolSet | undefined {
  if (!tools) return
  for (const [name, candidate] of Object.entries(tools)) {
    if (!candidate || typeof candidate !== "object")
      throw new InvalidArgumentError(`tool "${name}" must be an object`, { toolName: name })
    if (!candidate.inputSchema)
      throw new InvalidArgumentError(`tool "${name}" is missing inputSchema`, { toolName: name })
  }
}

/** Converts a tool set into the provider wire format. */
export function toLanguageModelTools(tools: ToolSet | undefined): import("./types.ts").LanguageModelTool[] | undefined {
  if (!tools) return undefined
  return Object.entries(tools).map(([name, definition]) => ({
    type: "function" as const,
    name,
    description: definition.description,
    inputSchema: definition.inputSchema,
    providerOptions: definition.providerOptions,
  }))
}

export interface ToolCallLike {
  toolCallId: string
  toolName: string
  input: unknown
}

export function toolNames(tools: ToolSet | undefined): string[] {
  return tools ? Object.keys(tools) : []
}
