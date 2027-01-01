// Copyright (c) 2027 onelpawarai. All rights reserved.

/** OpenAI API client: chat, responses, embeddings, images, moderation, retries. */

import { APICallError } from "@zyraxon-ai/own-ai"
import {
  type OpenAIChatRequest,
  type OpenAIChatResponse,
  type OpenAIStreamChunk,
} from "./chat.ts"

export interface OpenAIErrorBody {
  error?: { message?: string; type?: string; code?: string | null; param?: string | null }
}

export class OpenAIError extends APICallError {
  readonly code?: string | null
  readonly type?: string
  readonly param?: string | null
  readonly requestId?: string

  constructor(options: {
    message: string
    url: string
    statusCode?: number
    responseBody?: string
    responseHeaders?: Record<string, string>
    requestBodyValues?: unknown
    code?: string | null
    type?: string
    param?: string | null
    requestId?: string
    isRetryable?: boolean
    cause?: unknown
  }) {
    super({ ...options, data: options.responseBody })
    this.name = "OpenAIError"
    this.code = options.code
    this.type = options.type
    this.param = options.param
    this.requestId = options.requestId
  }
}

export interface OpenAIClientOptions {
  apiKey?: string
  baseURL?: string
  organization?: string
  project?: string
  headers?: Record<string, string>
  fetch?: typeof fetch
  maxRetries?: number
  timeoutMs?: number
  /** Extra query params appended to every request (Azure-style deployments). */
  query?: Record<string, string>
  log?: (event: { method: string; url: string; attempt: number; status?: number; durationMs: number }) => void
}

export interface RequestOptions {
  signal?: AbortSignal
  headers?: Record<string, string>
  query?: Record<string, string>
  timeoutMs?: number
  maxRetries?: number
}

const RETRYABLE_STATUS = new Set([408, 409, 425, 429, 500, 502, 503, 504])

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export class OpenAIClient {
  readonly baseURL: string
  readonly apiKey: string | undefined
  private readonly options: OpenAIClientOptions

  constructor(options: OpenAIClientOptions = {}) {
    this.options = options
    this.baseURL = (options.baseURL ?? process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1").replace(/\/$/, "")
    this.apiKey = options.apiKey ?? process.env.OPENAI_API_KEY
  }

  private url(path: string, query?: Record<string, string>): string {
    const params = new URLSearchParams({ ...this.options.query, ...query })
    const qs = params.toString()
    return `${this.baseURL}${path}${qs ? `?${qs}` : ""}`
  }

  private headers(extra?: Record<string, string>): Record<string, string> {
    return {
      "content-type": "application/json",
      ...(this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {}),
      ...(this.options.organization ? { "openai-organization": this.options.organization } : {}),
      ...(this.options.project ? { "openai-project": this.options.project } : {}),
      ...this.options.headers,
      ...extra,
    }
  }

  /** Performs a request with retry/backoff and typed error mapping. */
  async request(path: string, body: unknown, options: RequestOptions & { stream?: boolean } = {}): Promise<Response> {
    const url = this.url(path, options.query)
    const fetchImpl = this.options.fetch ?? fetch
    const maxRetries = options.maxRetries ?? this.options.maxRetries ?? 2
    const timeoutMs = options.timeoutMs ?? this.options.timeoutMs ?? 120_000
    let lastError: unknown

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const started = performance.now()
      const controller = new AbortController()
      const onAbort = () => controller.abort(options.signal?.reason)
      options.signal?.addEventListener("abort", onAbort, { once: true })
      const timer = setTimeout(() => controller.abort(new Error("timeout")), timeoutMs)
      try {
        const response = await fetchImpl(url, {
          method: "POST",
          headers: this.headers(options.headers),
          body: JSON.stringify(body),
          signal: controller.signal,
        })
        this.options.log?.({ method: "POST", url, attempt, status: response.status, durationMs: performance.now() - started })
        if (!response.ok) {
          const text = await response.text().catch(() => "")
          const error = this.mapError(response, text, url, body)
          if (attempt < maxRetries && error.isRetryable) {
            lastError = error
            await sleep(error.retryAfterMs ?? Math.min(250 * 2 ** attempt, 4_000))
            continue
          }
          throw error
        }
        return response
      } catch (error) {
        if (error instanceof OpenAIError) throw error
        lastError = error
        this.options.log?.({ method: "POST", url, attempt, durationMs: performance.now() - started })
        if (attempt >= maxRetries) break
        await sleep(Math.min(250 * 2 ** attempt, 4_000))
      } finally {
        clearTimeout(timer)
        options.signal?.removeEventListener("abort", onAbort)
      }
    }
    throw new OpenAIError({
      message: `request to ${url} failed: ${(lastError as Error)?.message ?? "unknown error"}`,
      url,
      requestBodyValues: body,
      cause: lastError,
      isRetryable: true,
    })
  }

  private mapError(response: Response, text: string, url: string, body: unknown): OpenAIError {
    let parsed: OpenAIErrorBody | undefined
    try {
      parsed = JSON.parse(text) as OpenAIErrorBody
    } catch {
      parsed = undefined
    }
    const headers: Record<string, string> = {}
    response.headers.forEach((value, key) => {
      headers[key] = value
    })
    return new OpenAIError({
      message: parsed?.error?.message ?? `OpenAI request failed with status ${response.status}`,
      url,
      statusCode: response.status,
      responseBody: text,
      responseHeaders: headers,
      requestBodyValues: body,
      code: parsed?.error?.code,
      type: parsed?.error?.type,
      param: parsed?.error?.param,
      requestId: headers["x-request-id"],
      isRetryable: RETRYABLE_STATUS.has(response.status),
    })
  }

  /** Streams decoded chunks; the final chunk may carry usage. */
  async *streamChat(request: OpenAIChatRequest, options: RequestOptions = {}): AsyncGenerator<OpenAIStreamChunk, void> {
    const response = await this.request(
      "/chat/completions",
      { ...request, stream: true, stream_options: { include_usage: true } },
      { ...options, stream: true },
    )
    if (!response.body) throw new OpenAIError({ message: "stream response had no body", url: this.baseURL })
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ""
    const parse = (line: string): OpenAIStreamChunk | undefined => {
      if (!line.startsWith("data:")) return undefined
      const data = line.slice(5).trim()
      if (!data || data === "[DONE]") return undefined
      return JSON.parse(data) as OpenAIStreamChunk
    }
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let index = buffer.indexOf("\n")
      while (index !== -1) {
        const line = buffer.slice(0, index).trim()
        buffer = buffer.slice(index + 1)
        if (line === "data: [DONE]") return
        const chunk = parse(line)
        if (chunk) yield chunk
        index = buffer.indexOf("\n")
      }
    }
    const chunk = parse(buffer.trim())
    if (chunk) yield chunk
  }

  chatCompletion(request: OpenAIChatRequest & { stream?: false }, options: RequestOptions = {}): Promise<OpenAIChatResponse> {
    return this.request("/chat/completions", { ...request, stream: false }, options).then(
      (response) => response.json() as Promise<OpenAIChatResponse>,
    )
  }

  readonly chat = {
    completions: {
      create: this.chatCompletion.bind(this),
      stream: this.streamChat.bind(this),
    },
  }

  readonly embeddings = {
    create: async (
      request: { model: string; input: string | string[]; dimensions?: number; user?: string; encoding_format?: "float" | "base64" },
      options: RequestOptions = {},
    ): Promise<{ object: string; data: Array<{ index: number; embedding: number[]; object: string }>; model: string; usage: { prompt_tokens: number; total_tokens: number } }> => {
      const response = await this.request("/embeddings", request, options)
      return response.json() as Promise<{ object: string; data: Array<{ index: number; embedding: number[]; object: string }>; model: string; usage: { prompt_tokens: number; total_tokens: number } }>
    },
  }

  readonly images = {
    generate: async (
      request: { model?: string; prompt: string; n?: number; size?: string; response_format?: "url" | "b64_json"; quality?: string; style?: string },
      options: RequestOptions = {},
    ): Promise<{ created: number; data: Array<{ url?: string; b64_json?: string; revised_prompt?: string }> }> => {
      const response = await this.request("/images/generations", request, options)
      return response.json() as Promise<{ created: number; data: Array<{ url?: string; b64_json?: string; revised_prompt?: string }> }>
    },
  }

  readonly moderations = {
    create: async (
      request: { model?: string; input: string | string[] },
      options: RequestOptions = {},
    ): Promise<{ id: string; model: string; results: Array<{ flagged: boolean; categories: Record<string, boolean>; category_scores: Record<string, number> }> }> => {
      const response = await this.request("/moderations", request, options)
      return response.json() as Promise<{ id: string; model: string; results: Array<{ flagged: boolean; categories: Record<string, boolean>; category_scores: Record<string, number> }> }>
    },
  }

  readonly responses = {
    create: async (
      request: {
        model: string
        input: unknown
        instructions?: string
        tools?: unknown[]
        temperature?: number
        max_output_tokens?: number
        stream?: boolean
        [key: string]: unknown
      },
      options: RequestOptions = {},
    ): Promise<{ id: string; model: string; output: Array<Record<string, unknown>>; output_text?: string; usage?: Record<string, number> }> => {
      const response = await this.request("/responses", { ...request, stream: false }, options)
      return response.json() as Promise<{ id: string; model: string; output: Array<Record<string, unknown>>; output_text?: string; usage?: Record<string, number> }>
    },
  }

  readonly models = {
    list: async (options: RequestOptions = {}): Promise<{ data: Array<{ id: string; created: number; owned_by: string }> }> => {
      const url = this.url("/models")
      const fetchImpl = this.options.fetch ?? fetch
      const response = await fetchImpl(url, { headers: this.headers(options.headers), signal: options.signal })
      if (!response.ok) {
        const text = await response.text()
        throw this.mapError(response, text, url, undefined)
      }
      return response.json() as Promise<{ data: Array<{ id: string; created: number; owned_by: string }> }>
    },
  }
}

export function createOpenAIClient(options: OpenAIClientOptions = {}): OpenAIClient {
  return new OpenAIClient(options)
}
