// Copyright (c) 2027 onelpawarai. All rights reserved.

/** JSON primitives shared by every ZYRAXON own-stack provider. */
export type JSONValue = string | number | boolean | null | JSONValue[] | { [key: string]: JSONValue }
export type JSONObject = { [key: string]: JSONValue }
export type JSONArray = JSONValue[]

/** A JSON Schema (2020-12 subset) as accepted by provider APIs. */
export interface JSONSchema {
  $schema?: string
  $id?: string
  $ref?: string
  $defs?: Record<string, JSONSchema>
  type?: string | string[]
  title?: string
  description?: string
  properties?: Record<string, JSONSchema>
  required?: string[]
  items?: JSONSchema | JSONSchema[]
  prefixItems?: JSONSchema[]
  enum?: JSONValue[]
  const?: JSONValue
  additionalProperties?: boolean | JSONSchema
  anyOf?: JSONSchema[]
  oneOf?: JSONSchema[]
  allOf?: JSONSchema[]
  not?: JSONSchema
  format?: string
  default?: JSONValue
  examples?: JSONValue[]
  minimum?: number
  maximum?: number
  exclusiveMinimum?: number
  exclusiveMaximum?: number
  multipleOf?: number
  minLength?: number
  maxLength?: number
  pattern?: string
  minItems?: number
  maxItems?: number
  uniqueItems?: boolean
  minProperties?: number
  maxProperties?: number
  propertyOrdering?: string[]
  [key: string]: unknown
}

/** Per-call, per-provider escape hatch (namespaced by provider id). */
export type ProviderOptions = Record<string, Record<string, JSONValue>>

export type FinishReason =
  | "stop"
  | "length"
  | "content-filter"
  | "tool-calls"
  | "error"
  | "other"
  | "unknown"

export interface LanguageModelUsage {
  inputTokens?: number
  outputTokens?: number
  totalTokens?: number
  reasoningTokens?: number
  cachedInputTokens?: number
  cacheWriteInputTokens?: number
  /** Provider-native usage payload, untouched. */
  raw?: JSONObject
}

export interface CallWarning {
  type: "unsupported-setting" | "unsupported-tool" | "other" | "deprecated"
  setting?: string
  details?: string
  message?: string
}

export interface TextPart {
  type: "text"
  text: string
  providerOptions?: ProviderOptions
}

export interface ReasoningPart {
  type: "reasoning"
  text: string
  /** Opaque provider signature (Anthropic thinking signature, Google thought signature). */
  signature?: string
  providerOptions?: ProviderOptions
}

export interface FilePart {
  type: "file"
  data: Uint8Array | string
  mediaType: string
  filename?: string
  providerOptions?: ProviderOptions
}

export interface SourcePart {
  type: "source"
  sourceType: "url" | "document"
  id?: string
  url?: string
  title?: string
  mediaType?: string
  providerOptions?: ProviderOptions
}

export interface ToolCallPart {
  type: "tool-call"
  toolCallId: string
  toolName: string
  input: JSONValue
  providerOptions?: ProviderOptions
}

export type ToolResultOutput =
  | { type: "text"; value: string }
  | { type: "json"; value: JSONValue }
  | { type: "error-text"; value: string }
  | { type: "error-json"; value: JSONValue }
  | { type: "content"; value: Array<TextPart | FilePart> }

export interface ToolResultPart {
  type: "tool-result"
  toolCallId: string
  toolName: string
  output: ToolResultOutput
  providerOptions?: ProviderOptions
}

export interface ToolApprovalRequestPart {
  type: "tool-approval-request"
  approvalId: string
  toolCallId: string
}

export interface ToolApprovalResponsePart {
  type: "tool-approval-response"
  approvalId: string
  approved: boolean
  reason?: string
}

export type UserContentPart = TextPart | FilePart
export type AssistantContentPart =
  | TextPart
  | ReasoningPart
  | FilePart
  | SourcePart
  | ToolCallPart
  | ToolResultPart
  | ToolApprovalRequestPart
export type ToolContentPart = ToolResultPart | ToolApprovalResponsePart

export interface SystemMessage {
  role: "system"
  content: string
  providerOptions?: ProviderOptions
}
export interface UserMessage {
  role: "user"
  content: Array<UserContentPart>
  providerOptions?: ProviderOptions
}
export interface AssistantMessage {
  role: "assistant"
  content: Array<AssistantContentPart>
  providerOptions?: ProviderOptions
}
export interface ToolMessage {
  role: "tool"
  content: Array<ToolContentPart>
  providerOptions?: ProviderOptions
}

export type LanguageModelMessage = SystemMessage | UserMessage | AssistantMessage | ToolMessage
export type Prompt = Array<LanguageModelMessage>

export interface FunctionTool {
  type: "function"
  name: string
  description?: string
  inputSchema: JSONSchema
  /** Provider-side strict schema enforcement where supported. */
  strict?: boolean
  providerOptions?: ProviderOptions
}

export interface ProviderDefinedTool {
  type: "provider-defined"
  id: string
  name: string
  args: JSONObject
}

export type Tool = FunctionTool | ProviderDefinedTool

export type ToolChoice =
  | { type: "auto" }
  | { type: "none" }
  | { type: "required" }
  | { type: "tool"; toolName: string }

export type ResponseFormat =
  | { type: "text" }
  | { type: "json"; schema?: JSONSchema; name?: string; description?: string }

export interface LanguageModelCallOptions {
  prompt: Prompt
  maxOutputTokens?: number
  temperature?: number
  topP?: number
  topK?: number
  presencePenalty?: number
  frequencyPenalty?: number
  stopSequences?: string[]
  seed?: number
  responseFormat?: ResponseFormat
  tools?: Tool[]
  toolChoice?: ToolChoice
  abortSignal?: AbortSignal
  headers?: Record<string, string>
  providerOptions?: ProviderOptions
  /** Emit raw provider chunks alongside unified parts. */
  includeRawChunks?: boolean
}

export interface LanguageModelResponseMetadata {
  id?: string
  timestamp?: Date
  modelId?: string
  headers?: Record<string, string>
  body?: JSONValue
}

export interface LanguageModelGenerateResult {
  content: Array<AssistantContentPart>
  finishReason: { unified: FinishReason; raw?: string }
  usage: LanguageModelUsage
  providerMetadata?: Record<string, JSONObject>
  request?: { body?: JSONValue }
  response: LanguageModelResponseMetadata
  warnings: CallWarning[]
}

export type LanguageModelStreamPart =
  | { type: "stream-start"; warnings: CallWarning[] }
  | { type: "response-metadata"; id?: string; timestamp?: Date; modelId?: string }
  | { type: "text-start"; id: string; providerMetadata?: Record<string, JSONObject> }
  | { type: "text-delta"; id: string; delta: string }
  | { type: "text-end"; id: string; providerMetadata?: Record<string, JSONObject> }
  | { type: "reasoning-start"; id: string; providerMetadata?: Record<string, JSONObject> }
  | { type: "reasoning-delta"; id: string; delta: string }
  | { type: "reasoning-end"; id: string; providerMetadata?: Record<string, JSONObject> }
  | { type: "tool-input-start"; id: string; toolName: string }
  | { type: "tool-input-delta"; id: string; delta: string }
  | { type: "tool-input-end"; id: string }
  | { type: "tool-call"; toolCallId: string; toolName: string; input: JSONValue; providerMetadata?: Record<string, JSONObject> }
  | { type: "tool-result"; toolCallId: string; toolName: string; input: JSONValue; output: JSONValue }
  | { type: "source"; id: string; sourceType: "url" | "document"; url?: string; title?: string; mediaType?: string }
  | { type: "file"; data: Uint8Array | string; mediaType: string }
  | { type: "finish"; finishReason: { unified: FinishReason; raw?: string }; usage: LanguageModelUsage; providerMetadata?: Record<string, JSONObject> }
  | { type: "raw"; rawValue: JSONValue }
  | { type: "error"; error: unknown }

export interface LanguageModel {
  readonly specificationVersion: "own-v1"
  readonly provider: string
  readonly modelId: string
  readonly supportedUrls?: Record<string, RegExp[]>
  doGenerate(options: LanguageModelCallOptions): Promise<LanguageModelGenerateResult>
  doStream(options: LanguageModelCallOptions): Promise<{ stream: ReadableStream<LanguageModelStreamPart> }>
}

export interface EmbeddingResult {
  embeddings: number[][]
  usage?: { tokens: number }
  response: LanguageModelResponseMetadata
  warnings: CallWarning[]
  providerMetadata?: Record<string, JSONObject>
}

export interface EmbeddingCallOptions {
  values: string[]
  abortSignal?: AbortSignal
  headers?: Record<string, string>
  providerOptions?: ProviderOptions
}

export interface EmbeddingModel {
  readonly specificationVersion: "own-v1"
  readonly provider: string
  readonly modelId: string
  readonly maxEmbeddingsPerCall?: number
  readonly supportsParallelCalls?: boolean
  doEmbed(options: EmbeddingCallOptions): Promise<EmbeddingResult>
}

export interface ImageModelCallOptions {
  prompt: string
  n?: number
  size?: string
  aspectRatio?: string
  seed?: number
  abortSignal?: AbortSignal
  headers?: Record<string, string>
  providerOptions?: ProviderOptions
}

export interface ImageModel {
  readonly specificationVersion: "own-v1"
  readonly provider: string
  readonly modelId: string
  doGenerate(options: ImageModelCallOptions): Promise<{
    images: Array<Uint8Array | string>
    warnings: CallWarning[]
    response: LanguageModelResponseMetadata
  }>
}

export interface TranscriptionModel {
  readonly specificationVersion: "own-v1"
  readonly provider: string
  readonly modelId: string
  doTranscribe(options: {
    audio: Uint8Array | string
    mediaType: string
    language?: string
    prompt?: string
    temperature?: number
    abortSignal?: AbortSignal
    headers?: Record<string, string>
    providerOptions?: ProviderOptions
  }): Promise<{
    text: string
    segments?: Array<{ text: string; startSecond: number; endSecond: number }>
    language?: string
    durationInSeconds?: number
    warnings: CallWarning[]
    response: LanguageModelResponseMetadata
  }>
}

export interface SpeechModel {
  readonly specificationVersion: "own-v1"
  readonly provider: string
  readonly modelId: string
  doGenerateSpeech(options: {
    text: string
    voice?: string
    speed?: number
    outputFormat?: string
    abortSignal?: AbortSignal
    headers?: Record<string, string>
    providerOptions?: ProviderOptions
  }): Promise<{ audio: Uint8Array; warnings: CallWarning[]; response: LanguageModelResponseMetadata }>
}

export interface ModelInfo {
  id: string
  name?: string
  description?: string
  createdAt?: string
  ownedBy?: string
  type?: "language" | "embedding" | "image" | "transcription" | "speech" | "rerank" | "unknown"
  contextWindow?: number
  maxOutputTokens?: number
  pricing?: { input?: number; output?: number; cachedInput?: number; per?: "token" | "1M-tokens" }
  capabilities?: {
    streaming?: boolean
    toolCalls?: boolean
    structuredOutputs?: boolean
    reasoning?: boolean
    vision?: boolean
    audio?: boolean
    pdf?: boolean
    embeddings?: boolean
  }
  raw?: JSONValue
}

export interface Provider {
  readonly specificationVersion: "own-v1"
  readonly providerId: string
  languageModel(modelId: string): LanguageModel
  embeddingModel?(modelId: string): EmbeddingModel
  textEmbeddingModel?(modelId: string): EmbeddingModel
  imageModel?(modelId: string): ImageModel
  transcriptionModel?(modelId: string): TranscriptionModel
  speechModel?(modelId: string): SpeechModel
  models?(): Promise<ModelInfo[]>
}
