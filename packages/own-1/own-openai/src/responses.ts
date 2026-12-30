// Copyright (c) 2026 onelpawarai. All rights reserved.

import type {
  AssistantContentPart,
  CallWarning,
  JSONValue,
  LanguageModel,
  LanguageModelCallOptions,
  LanguageModelGenerateResult,
  LanguageModelStreamPart,
  LanguageModelUsage,
} from "@zyraxon-ai/own-provider"
import { APICallError, mapFinishReason, normalizeUsage } from "@zyraxon-ai/own-provider"
import {
  ToolCallAccumulator,
  UsageAccumulator,
  base64Encode,
  createAsyncQueue,
  sseJsonStream,
  toStrictSchema,
  toolResultToText,
  type HttpClient,
} from "@zyraxon-ai/own-provider-utils"

export interface ResponsesModelOptions {
  providerId: string
  modelId: string
  http: HttpClient
  path?: string
  includeReasoningSummary?: boolean
  store?: boolean
  previousResponseId?: string
  metadata?: Record<string, string>
}

interface ResponsesContentPart {
  type: string
  text?: string
  image_url?: string
  annotations?: Array<{ type: string; url?: string; title?: string }>
}

interface ResponsesOutputItem {
  type: string
  id?: string
  role?: string
  content?: ResponsesContentPart[]
  call_id?: string
  name?: string
  arguments?: string
  summary?: Array<{ type: string; text: string }>
}

export interface ResponsesApiResponse {
  id?: string
  object?: string
  created_at?: number
  model?: string
  status?: string
  output?: ResponsesOutputItem[]
  output_text?: string
  usage?: {
    input_tokens?: number
    output_tokens?: number
    total_tokens?: number
    input_tokens_details?: { cached_tokens?: number }
    output_tokens_details?: { reasoning_tokens?: number }
  }
  incomplete_details?: { reason?: string }
  error?: { message?: string; code?: string } | null
}

function toInput(options: LanguageModelCallOptions): { input: JSONValue[]; instructions?: string } {
  const input: JSONValue[] = []
  const instructions: string[] = []
  for (const message of options.prompt) {
    if (message.role === "system") {
      instructions.push(message.content)
      continue
    }
    if (message.role === "user") {
      const content = message.content.map((part) => {
        if (part.type === "text") return { type: "input_text", text: part.text }
        if (part.mediaType.startsWith("image/")) {
          const url =
            typeof part.data === "string"
              ? part.data.startsWith("data:") || /^https?:\/\//.test(part.data)
                ? part.data
                : `data:${part.mediaType};base64,${part.data}`
              : `data:${part.mediaType};base64,${base64Encode(part.data)}`
          return { type: "input_image", image_url: url }
        }
        return { type: "input_text", text: `[${part.mediaType} file omitted]` }
      })
      input.push(asJson({ role: "user", content }))
      continue
    }
    if (message.role === "assistant") {
      const text = message.content
        .filter((part) => part.type === "text")
        .map((part) => (part.type === "text" ? part.text : ""))
        .join("")
      if (text.length > 0) input.push({ role: "assistant", content: [{ type: "output_text", text }] })
      for (const part of message.content) {
        if (part.type === "tool-call") {
          input.push({ type: "function_call", call_id: part.toolCallId, name: part.toolName, arguments: JSON.stringify(part.input) })
        }
      }
      continue
    }
    if (message.role === "tool") {
      for (const part of message.content) {
        if (part.type === "tool-result") {
          input.push({ type: "function_call_output", call_id: part.toolCallId, output: toolResultToText(part.output) })
        }
      }
    }
  }
  return { input, instructions: instructions.length > 0 ? instructions.join("\n\n") : undefined }
}

function mapUsage(usage: ResponsesApiResponse["usage"]): LanguageModelUsage {
  if (!usage) return {}
  return normalizeUsage({
    inputTokens: usage.input_tokens,
    outputTokens: usage.output_tokens,
    totalTokens: usage.total_tokens,
    cachedInputTokens: usage.input_tokens_details?.cached_tokens,
    reasoningTokens: usage.output_tokens_details?.reasoning_tokens,
  })
}

export class OpenAIResponsesModel implements LanguageModel {
  readonly specificationVersion = "own-v1" as const
  readonly provider: string
  readonly modelId: string
  private readonly http: HttpClient
  private readonly options: ResponsesModelOptions

  constructor(options: ResponsesModelOptions) {
    this.provider = options.providerId
    this.modelId = options.modelId
    this.http = options.http
    this.options = options
  }

  private buildBody(options: LanguageModelCallOptions, stream: boolean, warnings: CallWarning[]): Record<string, JSONValue | undefined> {
    const { input, instructions } = toInput(options)
    const body: Record<string, JSONValue | undefined> = {
      model: this.modelId,
      input,
      ...(instructions ? { instructions } : {}),
      ...(options.maxOutputTokens !== undefined ? { max_output_tokens: options.maxOutputTokens } : {}),
      ...(options.temperature !== undefined ? { temperature: options.temperature } : {}),
      ...(options.topP !== undefined ? { top_p: options.topP } : {}),
      ...(options.seed !== undefined ? { seed: options.seed } : {}),
      ...(this.options.includeReasoningSummary ? { reasoning: { summary: "auto" } } : {}),
      ...(this.options.store !== undefined ? { store: this.options.store } : {}),
      ...(this.options.previousResponseId ? { previous_response_id: this.options.previousResponseId } : {}),
      ...(this.options.metadata ? { metadata: this.options.metadata } : {}),
      ...(stream ? { stream: true } : {}),
    }

    if (options.tools && options.tools.length > 0) {
      const tools: JSONValue[] = []
      for (const tool of options.tools) {
        if (tool.type !== "function") {
          warnings.push({ type: "unsupported-tool", setting: tool.name })
          continue
        }
        tools.push(
          asJson({
            type: "function",
            name: tool.name,
            description: tool.description,
            parameters: tool.strict ? toStrictSchema(tool.inputSchema) : tool.inputSchema,
            ...(tool.strict ? { strict: true } : {}),
          }),
        )
      }
      if (tools.length > 0) {
        body.tools = tools
        if (options.toolChoice) {
          body.tool_choice =
            options.toolChoice.type === "tool"
              ? { type: "function", name: options.toolChoice.toolName }
              : options.toolChoice.type
        }
      }
    }

    if (options.responseFormat?.type === "json") {
      body.text = {
        format: options.responseFormat.schema
          ? {
              type: "json_schema",
              name: options.responseFormat.name ?? "response",
              schema: options.responseFormat.schema as JSONValue,
              strict: true,
            }
          : { type: "json_object" },
      }
    }

    const providerOptions = options.providerOptions?.[this.provider]
    if (providerOptions) {
      for (const [key, value] of Object.entries(providerOptions)) body[key] = value as JSONValue
    }
    return body
  }

  private finishReasonFor(response: ResponsesApiResponse): { unified: ReturnType<typeof mapFinishReason>["unified"]; raw?: string } {
    if (response.status === "incomplete") {
      const reason = response.incomplete_details?.reason
      if (reason === "max_output_tokens") return { unified: "length", raw: reason }
      if (reason === "content_filter") return { unified: "content-filter", raw: reason }
      return { unified: "other", raw: reason }
    }
    if (response.status === "failed") return { unified: "error", raw: "failed" }
    return mapFinishReason("completed")
  }

  async doGenerate(options: LanguageModelCallOptions): Promise<LanguageModelGenerateResult> {
    const warnings: CallWarning[] = []
    const body = this.buildBody(options, false, warnings)
    const { data, response } = await this.http.postJson<ResponsesApiResponse>(this.options.path ?? "/responses", body as JSONValue, {
      signal: options.abortSignal,
      headers: options.headers,
      modelId: this.modelId,
    })
    if (data.error) {
      throw new APICallError(data.error.message ?? "Responses API error", {
        url: response.url,
        provider: this.provider,
        modelId: this.modelId,
        responseBody: JSON.stringify(data.error),
        isRetryable: false,
      })
    }

    const content: AssistantContentPart[] = []
    for (const item of data.output ?? []) {
      if (item.type === "reasoning") {
        const text = (item.summary ?? []).map((summary) => summary.text).join("\n")
        if (text) content.push({ type: "reasoning", text })
      }
      if (item.type === "message") {
        for (const part of item.content ?? []) {
          if (part.type === "output_text" && part.text) content.push({ type: "text", text: part.text })
          for (const annotation of part.annotations ?? []) {
            if (annotation.url) {
              content.push({
                type: "source",
                id: `source-${content.length}`,
                sourceType: "url",
                url: annotation.url,
                title: annotation.title,
              })
            }
          }
        }
      }
      if (item.type === "function_call" && item.name) {
        content.push({
          type: "tool-call",
          toolCallId: item.call_id ?? item.id ?? `call_${content.length}`,
          toolName: item.name,
          input: (safeParse(item.arguments ?? "{}") ?? {}) as JSONValue,
        })
      }
    }

    let finishReason = this.finishReasonFor(data)
    if (content.some((part) => part.type === "tool-call") && finishReason.unified === "stop") finishReason = { unified: "tool-calls" }

    return {
      content,
      finishReason,
      usage: mapUsage(data.usage),
      request: { body: body as JSONValue },
      response: {
        id: data.id,
        timestamp: data.created_at ? new Date(data.created_at * 1000) : undefined,
        modelId: data.model ?? this.modelId,
        headers: response.headers,
        body: data as unknown as JSONValue,
      },
      warnings,
    }
  }

  async doStream(options: LanguageModelCallOptions): Promise<{ stream: ReadableStream<LanguageModelStreamPart> }> {
    const warnings: CallWarning[] = []
    const body = this.buildBody(options, true, warnings)
    const response = await this.http.stream(this.options.path ?? "/responses", body as JSONValue, {
      signal: options.abortSignal,
      headers: { accept: "text/event-stream", ...(options.headers ?? {}) },
      modelId: this.modelId,
    })
    if (!response.body) throw new APICallError("Responses stream had no body", { url: response.url, provider: this.provider, modelId: this.modelId })

    const queue = createAsyncQueue<LanguageModelStreamPart>()
    void this.pump(response.body, queue, warnings)
    return { stream: queue.toReadableStream() }
  }

  private async pump(
    body: ReadableStream<Uint8Array>,
    queue: ReturnType<typeof createAsyncQueue<LanguageModelStreamPart>>,
    warnings: CallWarning[],
  ): Promise<void> {
    const usage = new UsageAccumulator()
    const toolCalls = new ToolCallAccumulator()
    const startedTools = new Set<string>()
    let textOpen = false
    let reasoningOpen = false
    let finalResponse: ResponsesApiResponse | undefined

    queue.push({ type: "stream-start", warnings })
    try {
      for await (const event of sseJsonStream<Record<string, unknown>>(body)) {
        const type = String(event.data.type ?? event.event ?? "")
        const payload = event.data as Record<string, never>
        switch (type) {
          case "response.created":
            {
              const created = (payload.response ?? {}) as unknown as ResponsesApiResponse
              queue.push({ type: "response-metadata", id: created.id, modelId: created.model ?? this.modelId })
            }
            break
          case "response.output_text.delta": {
            const delta = String((payload.delta as string) ?? "")
            if (delta.length > 0) {
              if (!textOpen) {
                queue.push({ type: "text-start", id: "text-0" })
                textOpen = true
              }
              queue.push({ type: "text-delta", id: "text-0", delta })
            }
            break
          }
          case "response.reasoning_summary_text.delta":
          case "response.reasoning_text.delta": {
            const delta = String((payload.delta as string) ?? "")
            if (delta.length > 0) {
              if (!reasoningOpen) {
                queue.push({ type: "reasoning-start", id: "reasoning-0" })
                reasoningOpen = true
              }
              queue.push({ type: "reasoning-delta", id: "reasoning-0", delta })
            }
            break
          }
          case "response.output_item.added": {
            const item = (payload.item ?? {}) as { type?: string; name?: string; call_id?: string; id?: string; output_index?: number }
            if (item.type === "function_call" && item.name) {
              const key = toolCalls.add({ id: item.call_id ?? item.id, name: item.name, index: item.output_index })
              startedTools.add(key)
              queue.push({ type: "tool-input-start", id: key, toolName: item.name })
            }
            break
          }
          case "response.function_call_arguments.delta": {
            const delta = String((payload.delta as string) ?? "")
            const itemId = payload.item_id as string | undefined
            const key = itemId ? toolCalls.add({ id: itemId, argumentsDelta: delta }) : undefined
            if (delta.length > 0) queue.push({ type: "tool-input-delta", id: key ?? "tool", delta })
            break
          }
          case "response.completed":
          case "response.incomplete": {
            finalResponse = (payload.response ?? {}) as unknown as ResponsesApiResponse
            if (finalResponse?.usage) usage.set(mapUsage(finalResponse.usage))
            break
          }
          case "response.failed": {
            const failed = (payload.response ?? {}) as unknown as ResponsesApiResponse
            throw new APICallError(failed.error?.message ?? "Response failed", {
              url: "",
              provider: this.provider,
              modelId: this.modelId,
              isRetryable: false,
            })
          }
          case "error": {
            const error = (payload.error ?? payload) as { message?: string }
            throw new APICallError(error.message ?? "Stream error", { url: "", provider: this.provider, modelId: this.modelId, isRetryable: false })
          }
          default:
            break
        }
      }

      if (textOpen) queue.push({ type: "text-end", id: "text-0" })
      if (reasoningOpen) queue.push({ type: "reasoning-end", id: "reasoning-0" })
      for (const key of startedTools) queue.push({ type: "tool-input-end", id: key })
      const calls = toolCalls.finish()
      for (const call of calls) queue.push({ type: "tool-call", toolCallId: call.toolCallId, toolName: call.toolName, input: call.input })

      let finishReason = finalResponse ? this.finishReasonFor(finalResponse) : mapFinishReason("completed")
      if (calls.length > 0 && finishReason.unified === "stop") finishReason = { unified: "tool-calls" }
      queue.push({ type: "finish", finishReason, usage: usage.snapshot() })
      queue.close()
    } catch (error) {
      queue.push({ type: "error", error })
      queue.fail(error)
    }
  }
}

function asJson(value: unknown): JSONValue {
  return JSON.parse(JSON.stringify(value)) as JSONValue
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}
