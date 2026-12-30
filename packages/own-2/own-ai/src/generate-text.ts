// Copyright (c) 2026 onelpawarai. All rights reserved.

import { ResponseCache, cacheKeyFor } from "./cache.ts"
import { AbortError, InvalidArgumentError, InvalidToolInputError, NoSuchToolError, UnsupportedFunctionalityError } from "./errors.ts"
import { globalAIRuntimeMetrics } from "./metrics.ts"
import { retryWithExponentialBackoff } from "./retry.ts"
import { validateSchema } from "./schema.ts"
import { toLanguageModelTools, toolNames, validateToolSet } from "./tool.ts"
import type {
  AssistantContentPart,
  FinishReason,
  GenerateTextResult,
  JSONSchema,
  LanguageModelCallOptions,
  LanguageModelGenerateResult,
  LanguageModelV3,
  ModelMessage,
  StepResult,
  StopCondition,
  ToolCallPart,
  ToolSet,
  Usage,
} from "./types.ts"
import { addUsage, emptyUsage, normalizeUsage, withCost, type ModelPricing } from "./usage.ts"

export interface GenerateTextOptions<TOOLS extends ToolSet = ToolSet> {
  model: LanguageModelV3
  system?: string
  prompt?: string
  messages?: ModelMessage[]
  tools?: TOOLS
  toolChoice?: LanguageModelCallOptions["toolChoice"]
  maxSteps?: number
  stopWhen?: StopCondition<TOOLS> | StopCondition<TOOLS>[]
  temperature?: number
  topP?: number
  topK?: number
  maxOutputTokens?: number
  stopSequences?: string[]
  seed?: number
  presencePenalty?: number
  frequencyPenalty?: number
  responseFormat?: LanguageModelCallOptions["responseFormat"]
  abortSignal?: AbortSignal
  headers?: Record<string, string>
  providerOptions?: Record<string, Record<string, unknown>>
  maxRetries?: number
  retryDelayMs?: number
  onStepFinish?: (step: StepResult<TOOLS>) => void | Promise<void>
  prepareStep?: (options: { stepNumber: number; messages: ModelMessage[] }) => Partial<GenerateTextOptions<TOOLS>>
  experimental_context?: unknown
  cache?: ResponseCache<LanguageModelGenerateResult>
  pricing?: ModelPricing
  metrics?: typeof globalAIRuntimeMetrics
}

export function buildPrompt(options: { system?: string; prompt?: string; messages?: ModelMessage[] }): ModelMessage[] {
  const messages: ModelMessage[] = []
  if (options.system) messages.push({ role: "system", content: options.system })
  if (options.messages) messages.push(...options.messages)
  if (options.prompt !== undefined) {
    if (options.messages && options.messages.length > 0)
      throw new InvalidArgumentError("pass either prompt or messages, not both")
    messages.push({ role: "user", content: options.prompt })
  }
  if (messages.length === 0) throw new InvalidArgumentError("generateText requires a prompt or messages")
  return messages
}

export function callOptionsFor<TOOLS extends ToolSet>(
  options: GenerateTextOptions<TOOLS>,
  prompt: ModelMessage[],
): LanguageModelCallOptions {
  return {
    prompt,
    tools: toLanguageModelTools(options.tools),
    toolChoice: options.toolChoice,
    temperature: options.temperature,
    topP: options.topP,
    topK: options.topK,
    maxOutputTokens: options.maxOutputTokens,
    stopSequences: options.stopSequences,
    seed: options.seed,
    presencePenalty: options.presencePenalty,
    frequencyPenalty: options.frequencyPenalty,
    responseFormat: options.responseFormat,
    abortSignal: options.abortSignal,
    headers: options.headers,
    providerOptions: options.providerOptions,
  }
}

export function contentToText(content: AssistantContentPart[]): string {
  return content
    .filter((part): part is { type: "text"; text: string } => part.type === "text")
    .map((part) => part.text)
    .join("")
}

export function contentToReasoning(content: AssistantContentPart[]): string {
  return content
    .filter((part): part is { type: "reasoning"; text: string } => part.type === "reasoning")
    .map((part) => part.text)
    .join("")
}

export function contentToToolCalls(content: AssistantContentPart[]): ToolCallPart[] {
  return content.filter((part): part is ToolCallPart => part.type === "tool-call")
}

/** Executes tool calls, converting tool failures into tool-result errors. */
export async function executeToolCalls<TOOLS extends ToolSet>(options: {
  toolCalls: ToolCallPart[]
  tools: TOOLS | undefined
  messages: ModelMessage[]
  abortSignal?: AbortSignal
  experimental_context?: unknown
}): Promise<Array<{ toolCallId: string; toolName: string; output: unknown; isError?: boolean; error?: unknown }>> {
  const results: Array<{ toolCallId: string; toolName: string; output: unknown; isError?: boolean; error?: unknown }> = []
  for (const call of options.toolCalls) {
    const definition = options.tools?.[call.toolName]
    if (!definition) {
      results.push({
        toolCallId: call.toolCallId,
        toolName: call.toolName,
        output: { error: `unknown tool ${call.toolName}`, availableTools: toolNames(options.tools) },
        isError: true,
        error: new NoSuchToolError(call.toolName, toolNames(options.tools)),
      })
      continue
    }
    if (options.abortSignal?.aborted) throw new AbortError()
    try {
      const issues = validateSchema(definition.inputSchema, call.input)
      if (issues.length > 0) {
        const error = new InvalidToolInputError(call.toolName, JSON.stringify(call.input), issues)
        results.push({ toolCallId: call.toolCallId, toolName: call.toolName, output: { error: error.message }, isError: true, error })
        continue
      }
      if (!definition.execute)
        throw new UnsupportedFunctionalityError("tool-without-execute", `tool "${call.toolName}" has no execute function`)
      const output = await definition.execute(call.input, {
        toolCallId: call.toolCallId,
        messages: options.messages,
        abortSignal: options.abortSignal,
        experimental_context: options.experimental_context,
      })
      results.push({ toolCallId: call.toolCallId, toolName: call.toolName, output })
    } catch (error) {
      results.push({
        toolCallId: call.toolCallId,
        toolName: call.toolName,
        output: { error: (error as Error)?.message ?? String(error) },
        isError: true,
        error,
      })
    }
  }
  return results
}

export function assistantMessageFor(result: LanguageModelGenerateResult): ModelMessage {
  return { role: "assistant", content: result.content as AssistantContentPart[] }
}

export function toolMessageFor(
  results: Array<{ toolCallId: string; toolName: string; output: unknown; isError?: boolean }>,
): ModelMessage {
  return {
    role: "tool",
    content: results.map((result) => ({
      type: "tool-result" as const,
      toolCallId: result.toolCallId,
      toolName: result.toolName,
      output: result.output,
      isError: result.isError,
    })),
  }
}

function toStopConditions<TOOLS extends ToolSet>(stopWhen: GenerateTextOptions<TOOLS>["stopWhen"]): StopCondition<TOOLS>[] {
  if (!stopWhen) return []
  return Array.isArray(stopWhen) ? stopWhen : [stopWhen]
}

export async function generateText<TOOLS extends ToolSet = ToolSet>(
  options: GenerateTextOptions<TOOLS>,
): Promise<GenerateTextResult<TOOLS>> {
  validateToolSet(options.tools)
  const startedAt = Date.now()
  const metrics = options.metrics ?? globalAIRuntimeMetrics
  let messages = buildPrompt(options)
  const maxSteps = options.maxSteps ?? 1
  const stopConditions = toStopConditions(options.stopWhen)
  const steps: StepResult<TOOLS>[] = []
  let totalUsage: Usage = emptyUsage()
  let warnings: Array<{ type: string; message: string }> = []
  let lastResponse: { id?: string; modelId?: string; timestamp?: Date } = {}
  let finishReason: FinishReason = "unknown"
  let providerMetadata: import("./types.ts").ProviderMetadata | undefined

  for (let stepNumber = 0; stepNumber < maxSteps; stepNumber++) {
    const stepOverrides = options.prepareStep ? options.prepareStep({ stepNumber, messages }) : {}
    const current: GenerateTextOptions<TOOLS> = { ...options, ...stepOverrides }
    const params = callOptionsFor(current, messages)
    const cache = current.cache
    const cacheKey = cache ? cacheKeyFor({ model: current.model.modelId, params }) : undefined
    let result = cacheKey ? cache!.get(cacheKey) : undefined
    const fromCache = result !== undefined
    if (!result) {
      result = await retryWithExponentialBackoff(
        () =>
          current.model.doGenerate({
            ...params,
            abortSignal: options.abortSignal,
          }),
        {
          maxRetries: options.maxRetries ?? 2,
          initialDelayMs: options.retryDelayMs ?? 250,
          abortSignal: options.abortSignal,
        },
      )
      if (cacheKey) cache!.set(cacheKey, result)
    }
    result = { ...result, usage: withCost(normalizeUsage(result.usage), options.pricing) }

    const toolCalls = contentToToolCalls(result.content as AssistantContentPart[])
    const toolResults = await executeToolCalls({
      toolCalls,
      tools: current.tools,
      messages,
      abortSignal: options.abortSignal,
      experimental_context: options.experimental_context,
    })

    const step: StepResult<TOOLS> = {
      stepType: stepNumber === 0 ? "initial" : "continue",
      text: contentToText(result.content as AssistantContentPart[]),
      reasoning: contentToReasoning(result.content as AssistantContentPart[]),
      toolCalls: toolCalls.map((call) => ({ toolCallId: call.toolCallId, toolName: call.toolName, input: call.input })),
      toolResults: toolResults.map(({ toolCallId, toolName, output, isError }) => ({ toolCallId, toolName, output, isError })),
      finishReason: result.finishReason,
      usage: result.usage,
      warnings: result.warnings ?? [],
      response: result.response ?? {},
      tools: (current.tools ?? {}) as TOOLS,
    }
    steps.push(step)
    totalUsage = addUsage(totalUsage, result.usage)
    warnings = step.warnings
    finishReason = result.finishReason
    lastResponse = step.response
    providerMetadata = result.providerMetadata

    metrics.record({
      provider: current.model.provider,
      modelId: current.model.modelId,
      operation: "generate",
      durationMs: Date.now() - startedAt,
      inputTokens: result.usage.inputTokens,
      outputTokens: result.usage.outputTokens,
      costUsd: result.usage.costUsd,
      status: fromCache ? "cached" : "ok",
      toolCalls: toolCalls.length,
    })

    await options.onStepFinish?.(step)

    const shouldStop =
      toolCalls.length === 0 ||
      stepNumber === maxSteps - 1 ||
      (await Promise.all(stopConditions.map((condition) => condition({ steps })))).some(Boolean)
    if (shouldStop) break

    messages = [
      ...messages,
      assistantMessageFor(result),
      toolMessageFor(toolResults.map(({ toolCallId, toolName, output, isError }) => ({ toolCallId, toolName, output, isError }))),
    ]
  }

  const lastStep = steps.at(-1)
  return {
    text: steps.map((step) => step.text).join(""),
    reasoning: steps.map((step) => step.reasoning).join(""),
    content: steps.flatMap((step) => [
      ...(step.text ? [{ type: "text" as const, text: step.text }] : []),
      ...(step.reasoning ? [{ type: "reasoning" as const, text: step.reasoning }] : []),
      ...step.toolCalls.map((call) => ({ type: "tool-call" as const, toolCallId: call.toolCallId, toolName: call.toolName, input: call.input })),
    ]),
    toolCalls: steps.flatMap((step) => step.toolCalls),
    toolResults: steps.flatMap((step) => step.toolResults),
    finishReason,
    usage: lastStep?.usage ?? emptyUsage(),
    totalUsage,
    steps,
    response: { ...lastResponse, messages },
    providerMetadata,
    warnings,
  }
}

export const stepCountIs =
  (count: number): StopCondition =>
  ({ steps }) =>
    steps.length >= count

export const hasToolCall =
  (toolName: string): StopCondition =>
  ({ steps }) =>
    steps.some((step) => step.toolCalls.some((call) => call.toolName === toolName))

export const finishReasonIs =
  (reason: FinishReason): StopCondition =>
  ({ steps }) =>
    steps.at(-1)?.finishReason === reason

export const maxTokensExceeded: StopCondition = ({ steps }) =>
  steps.reduce((sum, step) => sum + (step.usage.totalTokens ?? 0), 0) > 0 &&
  steps.at(-1)?.finishReason === "length"

export type { JSONSchema }
