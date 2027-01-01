// Copyright (c) 2027 onelpawarai. All rights reserved.

/** Core AI runtime types: provider contract, messages, tools and stream parts. */

export type JSONSchema = Record<string, unknown>

export type FinishReason = "stop" | "length" | "content-filter" | "tool-calls" | "error" | "other" | "unknown"

export interface Usage {
  inputTokens?: number
  outputTokens?: number
  totalTokens?: number
  reasoningTokens?: number
  cachedInputTokens?: number
  /** Provider-reported cost in USD when available (OpenRouter, Venice, ...). */
  costUsd?: number
}

export interface TextPart {
  type: "text"
  text: string
}

export interface ReasoningPart {
  type: "reasoning"
  text: string
  providerMetadata?: Record<string, unknown>
}

export interface ImagePart {
  type: "image"
  image: Uint8Array | string
  mediaType?: string
}

export interface FilePart {
  type: "file"
  data: Uint8Array | string
  mediaType: string
  filename?: string
}

export interface ToolCallPart {
  type: "tool-call"
  toolCallId: string
  toolName: string
  input: unknown
}

export interface ToolResultPart {
  type: "tool-result"
  toolCallId: string
  toolName: string
  output: unknown
  isError?: boolean
}

export type AssistantContentPart = TextPart | ReasoningPart | ToolCallPart
export type UserContentPart = TextPart | ImagePart | FilePart
export type ToolContentPart = ToolResultPart

export type ModelMessage =
  | { role: "system"; content: string; providerOptions?: Record<string, unknown> }
  | { role: "user"; content: string | UserContentPart[]; providerOptions?: Record<string, unknown> }
  | {
      role: "assistant"
      content: string | AssistantContentPart[]
      providerOptions?: Record<string, unknown>
    }
  | {
      role: "tool"
      content: ToolContentPart[]
      providerOptions?: Record<string, unknown>
    }

export interface ProviderMetadata {
  [provider: string]: Record<string, unknown> | undefined
}

export type ToolChoice =
  | { type: "auto" }
  | { type: "none" }
  | { type: "required" }
  | { type: "tool"; toolName: string }

export interface LanguageModelTool {
  type: "function"
  name: string
  description?: string
  inputSchema: JSONSchema
  providerOptions?: Record<string, unknown>
}

export interface LanguageModelCallOptions {
  prompt: ModelMessage[]
  tools?: LanguageModelTool[]
  toolChoice?: ToolChoice
  temperature?: number
  topP?: number
  topK?: number
  maxOutputTokens?: number
  stopSequences?: string[]
  seed?: number
  presencePenalty?: number
  frequencyPenalty?: number
  responseFormat?: { type: "text" } | { type: "json"; schema?: JSONSchema; name?: string; description?: string }
  abortSignal?: AbortSignal
  headers?: Record<string, string>
  providerOptions?: Record<string, Record<string, unknown>>
}

export interface LanguageModelGenerateResult {
  content: Array<TextPart | ReasoningPart | ToolCallPart | { type: "source"; sourceType: string; id?: string; url?: string; title?: string }>
  finishReason: FinishReason
  usage: Usage
  warnings?: Array<{ type: string; message: string }>
  request?: { body?: unknown }
  response?: { id?: string; modelId?: string; timestamp?: Date; headers?: Record<string, string> }
  providerMetadata?: ProviderMetadata
}

export type LanguageModelStreamPart =
  | { type: "stream-start"; warnings?: Array<{ type: string; message: string }> }
  | { type: "response-metadata"; id?: string; modelId?: string; timestamp?: Date }
  | { type: "text-start"; id: string }
  | { type: "text-delta"; id: string; delta: string }
  | { type: "text-end"; id: string }
  | { type: "reasoning-start"; id: string }
  | { type: "reasoning-delta"; id: string; delta: string }
  | { type: "reasoning-end"; id: string }
  | { type: "tool-input-start"; id: string; toolName: string }
  | { type: "tool-input-delta"; id: string; delta: string }
  | { type: "tool-input-end"; id: string }
  | { type: "tool-call"; toolCallId: string; toolName: string; input: string }
  | { type: "tool-result"; toolCallId: string; toolName: string; output: unknown }
  | { type: "finish"; finishReason: FinishReason; usage: Usage; providerMetadata?: ProviderMetadata }
  | { type: "error"; error: unknown }

export interface LanguageModelStreamResult {
  stream: ReadableStream<LanguageModelStreamPart>
  request?: { body?: unknown }
  response?: { headers?: Record<string, string> }
}

/** Provider contract implemented by every `@zyraxon-ai/own-*` model. */
export interface LanguageModelV3 {
  readonly specificationVersion: "v3"
  readonly provider: string
  readonly modelId: string
  readonly supportedUrls?: Record<string, RegExp[]>
  doGenerate(options: LanguageModelCallOptions): Promise<LanguageModelGenerateResult>
  doStream(options: LanguageModelCallOptions): Promise<LanguageModelStreamResult>
}

export interface EmbeddingModelV3 {
  readonly specificationVersion: "v3"
  readonly provider: string
  readonly modelId: string
  readonly maxEmbeddingsPerCall?: number
  doEmbed(options: {
    values: string[]
    abortSignal?: AbortSignal
    headers?: Record<string, string>
  }): Promise<{ embeddings: number[][]; usage?: { tokens: number }; warnings?: Array<{ type: string; message: string }> }>
}

export type ProviderV3 = {
  languageModel(modelId: string): LanguageModelV3
  embeddingModel?(modelId: string): EmbeddingModelV3
  textEmbeddingModel?(modelId: string): EmbeddingModelV3
}

export type ToolSet = Record<string, Tool<any, any>>

export interface Tool<Input = unknown, Output = unknown> {
  readonly description?: string
  readonly inputSchema: JSONSchema
  readonly execute?: (input: Input, options: ToolExecutionOptions) => Promise<Output> | Output
  readonly providerOptions?: Record<string, unknown>
  readonly needsApproval?: boolean
}

export interface ToolExecutionOptions {
  toolCallId: string
  messages: ModelMessage[]
  abortSignal?: AbortSignal
  experimental_context?: unknown
}

export interface GenerateTextResult<TOOLS extends ToolSet = ToolSet> {
  text: string
  reasoning: string
  content: AssistantContentPart[]
  toolCalls: Array<{ toolCallId: string; toolName: string; input: unknown }>
  toolResults: Array<{ toolCallId: string; toolName: string; output: unknown; isError?: boolean }>
  finishReason: FinishReason
  usage: Usage
  totalUsage: Usage
  steps: StepResult<TOOLS>[]
  response: { id?: string; modelId?: string; timestamp?: Date; messages: ModelMessage[] }
  providerMetadata?: ProviderMetadata
  warnings: Array<{ type: string; message: string }>
}

export interface StepResult<TOOLS extends ToolSet = ToolSet> {
  stepType: "initial" | "continue"
  text: string
  reasoning: string
  toolCalls: Array<{ toolCallId: string; toolName: string; input: unknown }>
  toolResults: Array<{ toolCallId: string; toolName: string; output: unknown; isError?: boolean }>
  finishReason: FinishReason
  usage: Usage
  warnings: Array<{ type: string; message: string }>
  response: { id?: string; modelId?: string; timestamp?: Date }
  readonly tools: TOOLS
}

export type StreamPart =
  | { type: "start" }
  | { type: "start-step" }
  | { type: "text-start"; id: string }
  | { type: "text-delta"; id: string; text: string }
  | { type: "text-end"; id: string }
  | { type: "reasoning-start"; id: string }
  | { type: "reasoning-delta"; id: string; text: string }
  | { type: "reasoning-end"; id: string }
  | { type: "tool-input-start"; toolCallId: string; toolName: string }
  | { type: "tool-input-delta"; toolCallId: string; inputTextDelta: string }
  | { type: "tool-call"; toolCallId: string; toolName: string; input: unknown }
  | { type: "tool-result"; toolCallId: string; toolName: string; output: unknown; isError?: boolean }
  | { type: "tool-error"; toolCallId: string; toolName: string; error: unknown }
  | { type: "finish-step"; finishReason: FinishReason; usage: Usage }
  | { type: "finish"; finishReason: FinishReason; totalUsage: Usage }
  | { type: "error"; error: unknown }
  | { type: "abort"; reason?: string }

export interface StopCondition<TOOLS extends ToolSet = ToolSet> {
  (options: { steps: StepResult<TOOLS>[] }): boolean | Promise<boolean>
}

export interface LanguageModelMiddleware {
  readonly specificationVersion?: "v3"
  transformParams?: (options: {
    params: LanguageModelCallOptions
    model: LanguageModelV3
  }) => Promise<LanguageModelCallOptions> | LanguageModelCallOptions
  wrapGenerate?: (options: {
    doGenerate: () => Promise<LanguageModelGenerateResult>
    params: LanguageModelCallOptions
    model: LanguageModelV3
  }) => Promise<LanguageModelGenerateResult>
  wrapStream?: (options: {
    doStream: () => Promise<LanguageModelStreamResult>
    params: LanguageModelCallOptions
    model: LanguageModelV3
  }) => Promise<LanguageModelStreamResult>
}
