// Copyright (c) 2026 onelpawarai. All rights reserved.

import { LoadSettingError, type ModelInfo, type Provider } from "@zyraxon-ai/own-provider"
import { createProvider } from "@zyraxon-ai/own-provider"
import { HttpClient, type FetchLike, type Logger, type MetricsSink, type RateLimiter, type ResponseCache, type RetryOptions } from "@zyraxon-ai/own-provider-utils"
import { BedrockLanguageModel } from "./model.ts"
import { credentialsFromEnv, signRequest, type AwsCredentials } from "./sigv4.ts"

export * from "./convert.ts"
export * from "./model.ts"
export * from "./sigv4.ts"

export const BEDROCK_MODELS: ModelInfo[] = [
  {
    id: "anthropic.claude-sonnet-4-5-20250929-v1:0",
    name: "Claude Sonnet 4.5 (Bedrock)",
    contextWindow: 200000,
    maxOutputTokens: 64000,
    pricing: { input: 3, output: 15, per: "1M-tokens" },
    capabilities: { streaming: true, toolCalls: true, reasoning: true, vision: true, pdf: true },
  },
  {
    id: "anthropic.claude-3-5-haiku-20241022-v1:0",
    name: "Claude 3.5 Haiku (Bedrock)",
    contextWindow: 200000,
    capabilities: { streaming: true, toolCalls: true, vision: true },
  },
  { id: "amazon.nova-pro-v1:0", name: "Amazon Nova Pro", contextWindow: 300000, capabilities: { streaming: true, toolCalls: true, vision: true } },
  { id: "amazon.nova-lite-v1:0", name: "Amazon Nova Lite", contextWindow: 300000, capabilities: { streaming: true, toolCalls: true, vision: true } },
  { id: "amazon.nova-micro-v1:0", name: "Amazon Nova Micro", contextWindow: 128000, capabilities: { streaming: true, toolCalls: true } },
  { id: "meta.llama3-3-70b-instruct-v1:0", name: "Llama 3.3 70B (Bedrock)", contextWindow: 128000, capabilities: { streaming: true } },
  { id: "mistral.mistral-large-2407-v1:0", name: "Mistral Large (Bedrock)", contextWindow: 128000, capabilities: { streaming: true, toolCalls: true } },
  { id: "cohere.command-r-plus-v1:0", name: "Command R+ (Bedrock)", contextWindow: 128000, capabilities: { streaming: true, toolCalls: true } },
  { id: "amazon.titan-embed-text-v2:0", name: "Titan Embed Text v2", type: "embedding" },
]

export interface BedrockOptions {
  region?: string
  credentials?: AwsCredentials | (() => AwsCredentials | Promise<AwsCredentials>)
  accessKeyId?: string
  secretAccessKey?: string
  sessionToken?: string
  baseURL?: string
  fetch?: FetchLike
  timeoutMs?: number
  retries?: RetryOptions
  rateLimiter?: RateLimiter
  cache?: ResponseCache
  metrics?: MetricsSink
  logger?: Logger
  models?: ModelInfo[]
}

export interface BedrockProvider extends Provider {
  readonly client: HttpClient
  readonly region: string
  languageModel(modelId: string): BedrockLanguageModel
  chatModel(modelId: string): BedrockLanguageModel
  models(): Promise<ModelInfo[]>
}

function resolveCredentials(options: BedrockOptions): () => Promise<AwsCredentials> {
  return async () => {
    if (options.credentials) return typeof options.credentials === "function" ? options.credentials() : options.credentials
    if (options.accessKeyId && options.secretAccessKey) {
      return { accessKeyId: options.accessKeyId, secretAccessKey: options.secretAccessKey, sessionToken: options.sessionToken }
    }
    const fromEnv = credentialsFromEnv()
    if (fromEnv) return fromEnv
    throw new LoadSettingError("Bedrock credentials missing: set AWS_ACCESS_KEY_ID/AWS_SECRET_ACCESS_KEY or pass credentials")
  }
}

export function createAmazonBedrock(options: BedrockOptions = {}): BedrockProvider {
  const region = options.region ?? process.env.AWS_REGION ?? process.env.AWS_DEFAULT_REGION ?? "us-east-1"
  const baseURL = options.baseURL ?? process.env.AWS_BEDROCK_BASE_URL ?? `https://bedrock-runtime.${region}.amazonaws.com`
  const getCredentials = resolveCredentials(options)

  const http = new HttpClient({
    provider: "amazon-bedrock",
    baseURL,
    fetch: options.fetch,
    timeoutMs: options.timeoutMs,
    retries: options.retries,
    rateLimiter: options.rateLimiter,
    cache: options.cache,
    metrics: options.metrics,
    logger: options.logger,
    userAgent: "zyraxon-amazon-bedrock",
    signRequest: async (request) => {
      const credentials = await getCredentials()
      return signRequest({
        method: request.method,
        url: request.url,
        headers: { ...request.headers, "content-type": "application/json" },
        body: request.body,
        region,
        service: "bedrock",
        credentials,
      })
    },
  })

  const languageModel = (modelId: string) => new BedrockLanguageModel({ providerId: "amazon-bedrock", modelId, http, baseURL })
  const listModels = async () => options.models ?? BEDROCK_MODELS
  const provider = createProvider({ providerId: "amazon-bedrock", languageModel, models: listModels })

  return Object.assign(provider, { client: http, region, languageModel, chatModel: languageModel, models: listModels }) as BedrockProvider
}

export const amazonBedrock = createAmazonBedrock
