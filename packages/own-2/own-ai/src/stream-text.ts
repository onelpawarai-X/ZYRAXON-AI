// Copyright (c) 2027 onelpawarai. All rights reserved.

import { AbortError, isAbortError } from "./errors.ts"
import {
  assistantMessageFor,
  buildPrompt,
  callOptionsFor,
  contentToReasoning,
  contentToText,
  executeToolCalls,
  stepCountIs,
  toolMessageFor,
  type GenerateTextOptions,
} from "./generate-text.ts"
import { globalAIRuntimeMetrics } from "./metrics.ts"
import { retryWithExponentialBackoff } from "./retry.ts"
import { encodeDataStreamPart, type DataStreamPart } from "./sse.ts"
import type {
  FinishReason,
  LanguageModelStreamPart,
  ModelMessage,
  StepResult,
  StopCondition,
  StreamPart,
  ToolSet,
  Usage,
} from "./types.ts"
import { addUsage, emptyUsage, normalizeUsage, withCost } from "./usage.ts"

export interface StreamTextOptions<TOOLS extends ToolSet = ToolSet> extends GenerateTextOptions<TOOLS> {
  /** Invoked for every part as it is produced (server-side fan-out). */
  onPart?: (part: StreamPart) => void | Promise<void>
  /** Aborts the request when the consumer cancels the stream. */
  abortOnCancel?: boolean
}

export interface StreamTextResult<TOOLS extends ToolSet = ToolSet> {
  readonly fullStream: ReadableStream<StreamPart>
  readonly textStream: ReadableStream<string>
  readonly text: Promise<string>
  readonly reasoning: Promise<string>
  readonly toolCalls: Promise<Array<{ toolCallId: string; toolName: string; input: unknown }>>
  readonly toolResults: Promise<Array<{ toolCallId: string; toolName: string; output: unknown; isError?: boolean }>>
  readonly usage: Promise<Usage>
  readonly totalUsage: Promise<Usage>
  readonly finishReason: Promise<FinishReason>
  readonly steps: Promise<StepResult<TOOLS>[]>
  readonly response: Promise<{ id?: string; modelId?: string; timestamp?: Date; messages: ModelMessage[] }>
  readonly warnings: Promise<Array<{ type: string; message: string }>>
  consumeStream(): Promise<void>
  toDataStream(): ReadableStream<Uint8Array>
  toDataStreamResponse(init?: ResponseInit): Response
  pipeDataStreamToResponse(writable: WritableStream<Uint8Array>): Promise<void>
  tee(): [ReadableStream<StreamPart>, ReadableStream<StreamPart>]
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  // Consumers may only read some of the aggregate promises; keep the rest from
  // surfacing as unhandled rejections.
  promise.catch(() => {})
  return { promise, resolve, reject }
}

/**
 * Streams a model response, executing tool calls inline and emitting a single
 * `fullStream` of typed parts while resolving the aggregated promises.
 */
export function streamText<TOOLS extends ToolSet = ToolSet>(options: StreamTextOptions<TOOLS>): StreamTextResult<TOOLS> {
  const text = deferred<string>()
  const reasoning = deferred<string>()
  const toolCalls = deferred<Array<{ toolCallId: string; toolName: string; input: unknown }>>()
  const toolResults = deferred<Array<{ toolCallId: string; toolName: string; output: unknown; isError?: boolean }>>()
  const usage = deferred<Usage>()
  const totalUsage = deferred<Usage>()
  const finishReason = deferred<FinishReason>()
  const steps = deferred<StepResult<TOOLS>[]>()
  const response = deferred<{ id?: string; modelId?: string; timestamp?: Date; messages: ModelMessage[] }>()
  const warnings = deferred<Array<{ type: string; message: string }>>()

  const controller = new AbortController()
  const abortSignal = options.abortSignal
    ? AbortSignal.any([options.abortSignal, controller.signal])
    : controller.signal
  const metrics = options.metrics ?? globalAIRuntimeMetrics
  const startedAt = Date.now()

  let resolveController!: ReadableStreamDefaultController<StreamPart>
  const baseStream = new ReadableStream<StreamPart>({
    start(streamController) {
      resolveController = streamController
    },
    cancel(reason) {
      controller.abort(reason)
    },
  })
  const [fullStream, textBranch] = baseStream.tee()

  const textStream = new ReadableStream<string>({
    start(textController) {
      const reader = textBranch.getReader()
      void (async () => {
        try {
          for (;;) {
            const { done, value } = await reader.read()
            if (done) break
            if (value.type === "text-delta") textController.enqueue(value.text)
          }
          textController.close()
        } catch (error) {
          textController.error(error)
        }
      })()
    },
  })

  const emit = async (part: StreamPart) => {
    resolveController.enqueue(part)
    await options.onPart?.(part)
  }

  const run = async () => {
    let messages = buildPrompt(options)
    const maxSteps = options.maxSteps ?? 1
    const stopConditions: StopCondition<TOOLS>[] = options.stopWhen
      ? Array.isArray(options.stopWhen)
        ? options.stopWhen
        : [options.stopWhen]
      : [stepCountIs(maxSteps)]
    const collectedSteps: StepResult<TOOLS>[] = []
    let total: Usage = emptyUsage()
    let finalFinish: FinishReason = "unknown"
    let lastWarnings: Array<{ type: string; message: string }> = []
    let lastResponse: { id?: string; modelId?: string; timestamp?: Date } = {}
    let allText = ""
    let allReasoning = ""
    let allToolCalls: Array<{ toolCallId: string; toolName: string; input: unknown }> = []
    let allToolResults: Array<{ toolCallId: string; toolName: string; output: unknown; isError?: boolean }> = []

    await emit({ type: "start" })

    for (let stepNumber = 0; stepNumber < maxSteps; stepNumber++) {
      if (abortSignal.aborted) {
        await emit({ type: "abort" })
        break
      }
      await emit({ type: "start-step" })
      const stepOverrides = options.prepareStep ? options.prepareStep({ stepNumber, messages }) : {}
      const current: StreamTextOptions<TOOLS> = { ...options, ...stepOverrides }
      const params = callOptionsFor(current, messages)

      const streamResult = await retryWithExponentialBackoff(() => current.model.doStream({ ...params, abortSignal }), {
        maxRetries: options.maxRetries ?? 2,
        initialDelayMs: options.retryDelayMs ?? 250,
        abortSignal,
      })

      const reader = streamResult.stream.getReader()
      let stepText = ""
      let stepReasoning = ""
      let stepUsage: Usage = emptyUsage()
      let stepFinish: FinishReason = "unknown"
      const stepToolCalls: Array<{ toolCallId: string; toolName: string; input: unknown }> = []

      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        const part: LanguageModelStreamPart = value
        switch (part.type) {
          case "text-delta":
            stepText += part.delta
            allText += part.delta
            await emit({ type: "text-delta", id: part.id, text: part.delta })
            break
          case "text-start":
            await emit({ type: "text-start", id: part.id })
            break
          case "text-end":
            await emit({ type: "text-end", id: part.id })
            break
          case "reasoning-start":
            await emit({ type: "reasoning-start", id: part.id })
            break
          case "reasoning-delta":
            stepReasoning += part.delta
            allReasoning += part.delta
            await emit({ type: "reasoning-delta", id: part.id, text: part.delta })
            break
          case "reasoning-end":
            await emit({ type: "reasoning-end", id: part.id })
            break
          case "tool-input-start":
            await emit({ type: "tool-input-start", toolCallId: part.id, toolName: part.toolName })
            break
          case "tool-input-delta":
            await emit({ type: "tool-input-delta", toolCallId: part.id, inputTextDelta: part.delta })
            break
          case "tool-call": {
            let input: unknown = part.input
            if (typeof input === "string") {
              try {
                input = input.trim() === "" ? {} : JSON.parse(input)
              } catch {
                input = part.input
              }
            }
            stepToolCalls.push({ toolCallId: part.toolCallId, toolName: part.toolName, input })
            await emit({ type: "tool-call", toolCallId: part.toolCallId, toolName: part.toolName, input })
            break
          }
          case "finish":
            stepFinish = part.finishReason
            stepUsage = withCost(normalizeUsage(part.usage), options.pricing)
            break
          case "error":
            await emit({ type: "error", error: part.error })
            break
          case "response-metadata":
            lastResponse = { id: part.id, modelId: part.modelId, timestamp: part.timestamp }
            break
          case "stream-start":
            lastWarnings = part.warnings ?? []
            break
        }
      }

      total = addUsage(total, stepUsage)
      finalFinish = stepFinish
      allToolCalls = [...allToolCalls, ...stepToolCalls]

      const executed = await executeToolCalls({
        toolCalls: stepToolCalls.map((call) => ({ type: "tool-call" as const, ...call })),
        tools: current.tools,
        messages,
        abortSignal,
        experimental_context: options.experimental_context,
      })
      for (const result of executed) {
        if (result.isError) await emit({ type: "tool-error", toolCallId: result.toolCallId, toolName: result.toolName, error: result.error ?? result.output })
        else await emit({ type: "tool-result", toolCallId: result.toolCallId, toolName: result.toolName, output: result.output })
      }
      allToolResults = [...allToolResults, ...executed.map(({ toolCallId, toolName, output, isError }) => ({ toolCallId, toolName, output, isError }))]

      const step: StepResult<TOOLS> = {
        stepType: stepNumber === 0 ? "initial" : "continue",
        text: stepText,
        reasoning: stepReasoning,
        toolCalls: stepToolCalls,
        toolResults: executed.map(({ toolCallId, toolName, output, isError }) => ({ toolCallId, toolName, output, isError })),
        finishReason: stepFinish,
        usage: stepUsage,
        warnings: lastWarnings,
        response: lastResponse,
        tools: (current.tools ?? {}) as TOOLS,
      }
      collectedSteps.push(step)
      await emit({ type: "finish-step", finishReason: stepFinish, usage: stepUsage })
      await options.onStepFinish?.(step)

      metrics.record({
        provider: current.model.provider,
        modelId: current.model.modelId,
        operation: "stream",
        durationMs: Date.now() - startedAt,
        inputTokens: stepUsage.inputTokens,
        outputTokens: stepUsage.outputTokens,
        costUsd: stepUsage.costUsd,
        status: "ok",
        toolCalls: stepToolCalls.length,
      })

      const shouldStop =
        stepToolCalls.length === 0 ||
        stepNumber === maxSteps - 1 ||
        (await Promise.all(stopConditions.map((condition) => condition({ steps: collectedSteps })))).some(Boolean)
      if (shouldStop) break

      messages = [
        ...messages,
        assistantMessageFor({
          content: [
            ...(stepText ? [{ type: "text" as const, text: stepText }] : []),
            ...(stepReasoning ? [{ type: "reasoning" as const, text: stepReasoning }] : []),
            ...stepToolCalls.map((call) => ({ type: "tool-call" as const, toolCallId: call.toolCallId, toolName: call.toolName, input: call.input })),
          ],
          finishReason: stepFinish,
          usage: stepUsage,
        }),
        toolMessageFor(executed.map(({ toolCallId, toolName, output, isError }) => ({ toolCallId, toolName, output, isError }))),
      ]
    }

    await emit({ type: "finish", finishReason: finalFinish, totalUsage: total })
    resolveController.close()

    text.resolve(allText)
    reasoning.resolve(allReasoning)
    toolCalls.resolve(allToolCalls)
    toolResults.resolve(allToolResults)
    usage.resolve(collectedSteps.at(-1)?.usage ?? emptyUsage())
    totalUsage.resolve(total)
    finishReason.resolve(finalFinish)
    steps.resolve(collectedSteps)
    response.resolve({ ...lastResponse, messages })
    warnings.resolve(lastWarnings)
  }

  const finished = run().catch(async (error) => {
    if (isAbortError(error) || abortSignal.aborted) {
      try {
        resolveController.enqueue({ type: "abort" })
      } catch {}
    } else {
      try {
        resolveController.enqueue({ type: "error", error })
      } catch {}
    }
    try {
      resolveController.close()
    } catch {}
    const failure = error instanceof AbortError ? error : error
    text.reject(failure)
    reasoning.reject(failure)
    toolCalls.reject(failure)
    toolResults.reject(failure)
    usage.reject(failure)
    totalUsage.reject(failure)
    finishReason.reject(failure)
    steps.reject(failure)
    response.reject(failure)
    warnings.reject(failure)
    metrics.record({
      provider: options.model.provider,
      modelId: options.model.modelId,
      operation: "stream",
      durationMs: Date.now() - startedAt,
      status: "error",
      errorName: (error as Error)?.name,
    })
  })

  const consumeStream = async () => {
    const reader = fullStream.getReader()
    try {
      for (;;) {
        const { done } = await reader.read()
        if (done) break
      }
    } finally {
      reader.releaseLock()
    }
    await finished
  }

  const toDataStream = () =>
    new ReadableStream<Uint8Array>({
      async start(dataController) {
        const reader = fullStream.getReader()
        const encoder = new TextEncoder()
        try {
          for (;;) {
            const { done, value } = await reader.read()
            if (done) break
            const part = toDataStreamPart(value)
            if (part) dataController.enqueue(encoder.encode(encodeDataStreamPart(part)))
          }
          dataController.close()
        } catch (error) {
          dataController.error(error)
        }
      },
    })

  return {
    fullStream,
    textStream,
    text: text.promise,
    reasoning: reasoning.promise,
    toolCalls: toolCalls.promise,
    toolResults: toolResults.promise,
    usage: usage.promise,
    totalUsage: totalUsage.promise,
    finishReason: finishReason.promise,
    steps: steps.promise,
    response: response.promise,
    warnings: warnings.promise,
    consumeStream,
    toDataStream,
    toDataStreamResponse(init) {
      return new Response(toDataStream(), {
        ...init,
        headers: {
          "content-type": "text/plain; charset=utf-8",
          "x-vercel-ai-data-stream": "v1",
          ...(init?.headers as Record<string, string> | undefined),
        },
      })
    },
    async pipeDataStreamToResponse(writable) {
      const reader = toDataStream().getReader()
      const writer = writable.getWriter()
      try {
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          await writer.write(value)
        }
        await writer.close()
      } finally {
        writer.releaseLock()
      }
    },
    tee() {
      return fullStream.tee()
    },
  }
}

export function toDataStreamPart(part: StreamPart): DataStreamPart | undefined {
  switch (part.type) {
    case "text-delta":
      return { type: "text", textDelta: part.text }
    case "reasoning-delta":
      return { type: "reasoning", textDelta: part.text }
    case "tool-call":
      return { type: "toolCall", toolCallId: part.toolCallId, toolName: part.toolName, args: part.input }
    case "tool-result":
      return { type: "data", data: [{ type: "tool-result", toolCallId: part.toolCallId, toolName: part.toolName, output: part.output }] }
    case "error":
      return { type: "error", errorText: (part.error as Error)?.message ?? String(part.error) }
    case "finish":
      return {
        type: "finish",
        finishReason: part.finishReason,
        usage: {
          promptTokens: part.totalUsage.inputTokens ?? 0,
          completionTokens: part.totalUsage.outputTokens ?? 0,
          totalTokens: part.totalUsage.totalTokens ?? 0,
        },
      }
    default:
      return undefined
  }
}

export { contentToReasoning, contentToText }
