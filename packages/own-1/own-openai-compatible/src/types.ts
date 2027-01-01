// Copyright (c) 2027 onelpawarai. All rights reserved.

import type { JSONObject, JSONValue } from "@zyraxon-ai/own-provider"

export type OpenAIContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string; detail?: "auto" | "low" | "high" } }
  | { type: "input_audio"; input_audio: { data: string; format: string } }

export interface OpenAIToolCall {
  id: string
  type: "function"
  function: { name: string; arguments: string }
}

export interface OpenAIChatMessage {
  role: "system" | "developer" | "user" | "assistant" | "tool"
  content: string | OpenAIContentPart[] | null
  name?: string
  tool_calls?: OpenAIToolCall[]
  tool_call_id?: string
  reasoning_content?: string
  reasoning?: string
  refusal?: string | null
}

export interface OpenAITool {
  type: "function"
  function: { name: string; description?: string; parameters: JSONObject; strict?: boolean }
}

export type OpenAIToolChoice =
  | "auto"
  | "none"
  | "required"
  | { type: "function"; function: { name: string } }

export type OpenAIResponseFormat =
  | { type: "text" }
  | { type: "json_object" }
  | { type: "json_schema"; json_schema: { name: string; schema: JSONObject; strict?: boolean; description?: string } }

export interface OpenAIRequestBody {
  model: string
  messages: OpenAIChatMessage[]
  stream?: boolean
  stream_options?: { include_usage?: boolean }
  temperature?: number
  top_p?: number
  top_k?: number
  max_tokens?: number
  max_completion_tokens?: number
  stop?: string[]
  presence_penalty?: number
  frequency_penalty?: number
  seed?: number
  n?: number
  tools?: OpenAITool[]
  tool_choice?: OpenAIToolChoice
  parallel_tool_calls?: boolean
  response_format?: OpenAIResponseFormat
  reasoning_effort?: string
  user?: string
  [key: string]: unknown
}

export interface OpenAIUsage {
  prompt_tokens?: number
  completion_tokens?: number
  total_tokens?: number
  prompt_tokens_details?: { cached_tokens?: number; audio_tokens?: number }
  completion_tokens_details?: { reasoning_tokens?: number; accepted_prediction_tokens?: number }
}

export interface OpenAIChoiceMessage {
  role: "assistant"
  content?: string | OpenAIContentPart[] | null
  reasoning_content?: string
  reasoning?: string
  refusal?: string | null
  tool_calls?: Array<{ id?: string; type?: "function"; function?: { name?: string; arguments?: string } }>
  annotations?: Array<{ type: string; url?: string; title?: string; start_index?: number; end_index?: number }>
}

export interface OpenAIChoice {
  index: number
  message?: OpenAIChoiceMessage
  delta?: OpenAIChoiceMessage & { tool_calls?: Array<{ index?: number; id?: string; type?: "function"; function?: { name?: string; arguments?: string } }> }
  finish_reason?: string | null
  logprobs?: JSONValue
}

export interface OpenAIChatResponse {
  id?: string
  object?: string
  created?: number
  model?: string
  choices?: OpenAIChoice[]
  usage?: OpenAIUsage
  system_fingerprint?: string
  error?: { message?: string; type?: string; code?: string }
}

export interface OpenAIChatChunk {
  id?: string
  object?: string
  created?: number
  model?: string
  choices?: OpenAIChoice[]
  usage?: OpenAIUsage | null
  error?: { message?: string; type?: string; code?: string }
}

export interface OpenAIEmbeddingResponse {
  object?: string
  model?: string
  data?: Array<{ object?: string; index: number; embedding: number[] }>
  usage?: { prompt_tokens?: number; total_tokens?: number }
}

export interface OpenAIModelsResponse {
  object?: string
  data?: Array<{ id: string; object?: string; created?: number; owned_by?: string }>
}
