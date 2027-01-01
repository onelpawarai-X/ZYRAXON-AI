// Copyright (c) 2027 onelpawarai. All rights reserved.

import { InvalidArgumentError, NoObjectGeneratedError } from "./errors.ts"
import { generateText, type GenerateTextOptions } from "./generate-text.ts"
import { extractJson, StreamingJsonParser } from "./json.ts"
import { validateSchema } from "./schema.ts"
import { streamText, type StreamTextOptions } from "./stream-text.ts"
import type { JSONSchema, LanguageModelV3, ModelMessage, ToolSet, Usage } from "./types.ts"

export interface GenerateObjectOptions<TOOLS extends ToolSet = ToolSet> extends Omit<GenerateTextOptions<TOOLS>, "responseFormat"> {
  schema: JSONSchema
  schemaName?: string
  schemaDescription?: string
  /** `json` uses response_format; `tool` forces a single tool call. */
  mode?: "auto" | "json" | "tool"
  /** Extra attempts when the model returns unparseable output. */
  maxOutputRetries?: number
}

export interface GenerateObjectResult<T> {
  object: T
  text: string
  usage: Usage
  finishReason: string
  response: { id?: string; modelId?: string }
  warnings: Array<{ type: string; message: string }>
}

export async function generateObject<T = unknown>(options: GenerateObjectOptions): Promise<GenerateObjectResult<T>> {
  if (!options.schema) throw new InvalidArgumentError("generateObject requires a schema")
  const mode = options.mode ?? "auto"
  const maxOutputRetries = options.maxOutputRetries ?? 1
  let lastText = ""
  let lastUsage: Usage = {}
  let lastResponse: { id?: string; modelId?: string } = {}
  let lastWarnings: Array<{ type: string; message: string }> = []
  let lastError: unknown

  for (let attempt = 0; attempt <= maxOutputRetries; attempt++) {
    const repairHint =
      attempt === 0
        ? undefined
        : "Your previous response was not valid JSON matching the schema. Reply with JSON only."
    const result = await generateText({
      ...options,
      prompt: repairHint ? `${options.prompt ?? ""}\n\n${repairHint}` : options.prompt,
      messages: repairHint && options.messages ? [...options.messages, { role: "user", content: repairHint }] : options.messages,
      tools:
        mode === "tool"
          ? {
              json: {
                description: options.schemaDescription ?? "Return the structured result",
                inputSchema: options.schema,
                execute: (input: unknown) => input,
              },
            }
          : options.tools,
      toolChoice: mode === "tool" ? { type: "tool", toolName: "json" } : options.toolChoice,
      responseFormat:
        mode === "tool"
          ? undefined
          : { type: "json", schema: options.schema, name: options.schemaName, description: options.schemaDescription },
    })
    lastText = result.text
    lastUsage = result.totalUsage
    lastResponse = result.response
    lastWarnings = result.warnings

    const candidate =
      mode === "tool" && result.toolCalls.length > 0
        ? result.toolCalls[0]!.input
        : extractJson(result.text)
    if (candidate === undefined) {
      lastError = new NoObjectGeneratedError({ message: "model response did not contain JSON", text: result.text, usage: result.usage })
      continue
    }
    const issues = validateSchema(options.schema, candidate)
    if (issues.length > 0) {
      lastError = new NoObjectGeneratedError({
        message: `object did not match schema: ${issues.map((issue) => `${issue.path} ${issue.message}`).join("; ")}`,
        text: result.text,
        usage: result.usage,
      })
      continue
    }
    return {
      object: candidate as T,
      text: result.text,
      usage: result.usage,
      finishReason: result.finishReason,
      response: { id: lastResponse.id, modelId: lastResponse.modelId },
      warnings: lastWarnings,
    }
  }

  throw lastError ?? new NoObjectGeneratedError({ message: "failed to generate an object", text: lastText, usage: lastUsage })
}

export interface StreamObjectResult<T> {
  readonly partialObjectStream: ReadableStream<Partial<T>>
  readonly object: Promise<T>
  readonly textStream: ReadableStream<string>
  readonly usage: Promise<Usage>
  readonly finishReason: Promise<string>
}

/** Streams a growing JSON object; each chunk carries the latest valid snapshot. */
export function streamObject<T = unknown>(options: GenerateObjectOptions): StreamObjectResult<T> {
  const parser = new StreamingJsonParser()
  const source = streamText({
    ...options,
    responseFormat: { type: "json", schema: options.schema, name: options.schemaName, description: options.schemaDescription },
  } as StreamTextOptions)
  const partialObjectStream = new ReadableStream<Partial<T>>({
    async start(controller) {
      const reader = source.fullStream.getReader()
      try {
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          if (value.type !== "text-delta") continue
          const parsed = parser.push(value.text)
          if (parsed.changed && parsed.value !== undefined) controller.enqueue(parsed.value as Partial<T>)
        }
        controller.close()
      } catch (error) {
        controller.error(error)
      }
    },
  })

  const object = (async () => {
    const text = await source.text
    const parsed = extractJson(text)
    const issues = parsed === undefined ? [{ path: "", message: "no JSON found", code: "missing" }] : validateSchema(options.schema, parsed)
    if (issues.length > 0)
      throw new NoObjectGeneratedError({ message: `object did not match schema: ${issues.map((i) => i.path).join(", ")}`, text })
    return parsed as T
  })()

  return {
    partialObjectStream,
    object,
    textStream: source.textStream,
    usage: source.totalUsage,
    finishReason: source.finishReason,
  }
}

export type { LanguageModelV3, ModelMessage }
