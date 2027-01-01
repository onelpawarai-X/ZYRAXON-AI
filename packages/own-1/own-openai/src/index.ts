// Copyright (c) 2027 onelpawarai. All rights reserved.

import {
  APICallError,
  LoadSettingError,
  type ImageModel,
  type JSONValue,
  type ModelInfo,
  type SpeechModel,
  type TranscriptionModel,
} from "@zyraxon-ai/own-provider"
import { buildMultipartBody } from "@zyraxon-ai/own-provider-utils"
import { createOpenAICompatible, type OpenAICompatibleConfig, type OpenAICompatibleProvider } from "@zyraxon-ai/own-openai-compatible"
import { OpenAIResponsesModel } from "./responses.ts"

export * from "./responses.ts"

export const OPENAI_BASE_URL = "https://api.openai.com/v1"

export const OPENAI_MODELS: ModelInfo[] = [
  {
    id: "gpt-5",
    name: "GPT-5",
    contextWindow: 400000,
    maxOutputTokens: 128000,
    pricing: { input: 1.25, output: 10, cachedInput: 0.125, per: "1M-tokens" },
    capabilities: { streaming: true, toolCalls: true, structuredOutputs: true, reasoning: true, vision: true },
  },
  {
    id: "gpt-5-mini",
    name: "GPT-5 mini",
    contextWindow: 400000,
    maxOutputTokens: 128000,
    pricing: { input: 0.25, output: 2, cachedInput: 0.025, per: "1M-tokens" },
    capabilities: { streaming: true, toolCalls: true, structuredOutputs: true, reasoning: true, vision: true },
  },
  {
    id: "gpt-4.1",
    name: "GPT-4.1",
    contextWindow: 1047576,
    maxOutputTokens: 32768,
    pricing: { input: 2, output: 8, cachedInput: 0.5, per: "1M-tokens" },
    capabilities: { streaming: true, toolCalls: true, structuredOutputs: true, vision: true },
  },
  {
    id: "gpt-4.1-mini",
    name: "GPT-4.1 mini",
    contextWindow: 1047576,
    maxOutputTokens: 32768,
    pricing: { input: 0.4, output: 1.6, per: "1M-tokens" },
    capabilities: { streaming: true, toolCalls: true, vision: true },
  },
  {
    id: "gpt-4o",
    name: "GPT-4o",
    contextWindow: 128000,
    maxOutputTokens: 16384,
    pricing: { input: 2.5, output: 10, cachedInput: 1.25, per: "1M-tokens" },
    capabilities: { streaming: true, toolCalls: true, vision: true, audio: true },
  },
  {
    id: "gpt-4o-mini",
    name: "GPT-4o mini",
    contextWindow: 128000,
    maxOutputTokens: 16384,
    pricing: { input: 0.15, output: 0.6, per: "1M-tokens" },
    capabilities: { streaming: true, toolCalls: true, vision: true },
  },
  { id: "o3", name: "o3", contextWindow: 200000, maxOutputTokens: 100000, capabilities: { streaming: true, toolCalls: true, reasoning: true, vision: true } },
  { id: "o4-mini", name: "o4-mini", contextWindow: 200000, maxOutputTokens: 100000, capabilities: { streaming: true, toolCalls: true, reasoning: true, vision: true } },
  { id: "text-embedding-3-large", name: "Text Embedding 3 Large", type: "embedding" },
  { id: "text-embedding-3-small", name: "Text Embedding 3 Small", type: "embedding" },
  { id: "gpt-image-1", name: "GPT Image 1", type: "image" },
  { id: "whisper-1", name: "Whisper", type: "transcription" },
  { id: "gpt-4o-transcribe", name: "GPT-4o Transcribe", type: "transcription" },
  { id: "tts-1", name: "TTS 1", type: "speech" },
]

export interface OpenAIOptions extends Partial<Omit<OpenAICompatibleConfig, "providerId" | "baseURL">> {
  apiKey?: string
  baseURL?: string
  organization?: string
  project?: string
  /** Use the Responses API (`/responses`) for languageModel(). */
  useResponsesApi?: boolean
}

function envKey(): () => string {
  return () => {
    const value = process.env.OPENAI_API_KEY
    if (!value) throw new LoadSettingError("Set OPENAI_API_KEY or pass apiKey to createOpenAI()")
    return value
  }
}

function isReasoningModel(modelId: string): boolean {
  return /^(o[1-9]|gpt-5|codex)/i.test(modelId)
}

export interface OpenAIProvider extends OpenAICompatibleProvider {
  /** Responses API model (stateful, reasoning summaries, built-in tools). */
  responses(modelId: string): OpenAIResponsesModel
  imageModel(modelId: string): ImageModel
  transcriptionModel(modelId: string): TranscriptionModel
  speechModel(modelId: string): SpeechModel
}

export function createOpenAI(options: OpenAIOptions = {}): OpenAIProvider {
  const { apiKey, baseURL, organization, project, useResponsesApi, ...rest } = options
  const base = createOpenAICompatible({
    providerId: "openai",
    name: "OpenAI",
    baseURL: baseURL ?? OPENAI_BASE_URL,
    apiKey: apiKey ?? envKey(),
    supportsReasoning: true,
    reasoningField: "reasoning_content",
    supportsImages: true,
    supportsAudio: true,
    supportsStructuredOutputs: true,
    defaultEmbeddingModel: "text-embedding-3-small",
    headers: {
      ...(organization ? { "openai-organization": organization } : {}),
      ...(project ? { "openai-project": project } : {}),
    },
    transformRequestBody: (body) => {
      if (isReasoningModel(body.model)) {
        if (body.max_tokens !== undefined) {
          body.max_completion_tokens = body.max_tokens
          delete body.max_tokens
        }
        if (/^o[1-9]/i.test(body.model)) delete body.temperature
      }
      return body
    },
    models: OPENAI_MODELS,
    userAgent: "zyraxon-openai",
    ...rest,
  })

  const responses = (modelId: string) => new OpenAIResponsesModel({ providerId: "openai", modelId, http: base.client })

  const imageModel = (modelId: string): ImageModel => ({
    specificationVersion: "own-v1",
    provider: "openai",
    modelId,
    async doGenerate({ prompt, n, size, abortSignal, headers, providerOptions }) {
      const { data, response } = await base.client.postJson<{ data?: Array<{ b64_json?: string; url?: string }> }>(
        "/images/generations",
        {
          model: modelId,
          prompt,
          n: n ?? 1,
          size: size ?? "1024x1024",
          response_format: "b64_json",
          ...(providerOptions?.openai ?? {}),
        } as JSONValue,
        { signal: abortSignal, headers, modelId },
      )
      const images = (data.data ?? []).map((entry) => entry.b64_json ?? entry.url ?? "").filter(Boolean)
      if (images.length === 0) {
        throw new APICallError("Image response contained no images", { url: response.url, provider: "openai", modelId, isRetryable: false })
      }
      return { images, warnings: [], response: { headers: response.headers, body: data as unknown as JSONValue, modelId } }
    },
  })

  const transcriptionModel = (modelId: string): TranscriptionModel => ({
    specificationVersion: "own-v1",
    provider: "openai",
    modelId,
    async doTranscribe({ audio, mediaType, language, prompt, temperature, abortSignal, headers }) {
      const multipart = await buildMultipartBody({
        fields: {
          model: modelId,
          response_format: "verbose_json",
          ...(language ? { language } : {}),
          ...(prompt ? { prompt } : {}),
          ...(temperature !== undefined ? { temperature } : {}),
        },
        files: [
          {
            field: "file",
            data: typeof audio === "string" ? audio : audio,
            filename: `audio.${mediaType.split("/")[1] ?? "mp3"}`,
            contentType: mediaType,
          },
        ],
      })
      const response = await base.client.request("/audio/transcriptions", {
        method: "POST",
        body: multipart.body as unknown as JSONValue,
        headers: { ...(headers ?? {}), "content-type": multipart.contentType },
        signal: abortSignal,
        modelId,
      })
      const data = await response.json<{
        text?: string
        language?: string
        duration?: number
        segments?: Array<{ text: string; start: number; end: number }>
      }>()
      return {
        text: data.text ?? "",
        language: data.language,
        durationInSeconds: data.duration,
        segments: data.segments?.map((segment) => ({ text: segment.text, startSecond: segment.start, endSecond: segment.end })),
        warnings: [],
        response: { headers: response.headers, body: data as unknown as JSONValue, modelId },
      }
    },
  })

  const speechModel = (modelId: string): SpeechModel => ({
    specificationVersion: "own-v1",
    provider: "openai",
    modelId,
    async doGenerateSpeech({ text, voice, speed, outputFormat, abortSignal, headers }) {
      const response = await base.client.request("/audio/speech", {
        method: "POST",
        body: { model: modelId, input: text, voice: voice ?? "alloy", response_format: outputFormat ?? "mp3", ...(speed !== undefined ? { speed } : {}) },
        headers,
        signal: abortSignal,
        stream: true,
        modelId,
      })
      if (!response.body) throw new APICallError("Speech response had no body", { url: response.url, provider: "openai", modelId })
      const audio = new Uint8Array(await new Response(response.body).arrayBuffer())
      return { audio, warnings: [], response: { headers: response.headers, modelId } }
    },
  })

  const provider: OpenAIProvider = Object.assign(base, {
    responses,
    imageModel,
    transcriptionModel,
    speechModel,
    languageModel: useResponsesApi ? responses : base.languageModel.bind(base),
  }) as OpenAIProvider

  return provider
}

export const openai = createOpenAI()
