// Copyright (c) 2027 onelpawarai. All rights reserved.

import type {
  LanguageModelCallOptions,
  LanguageModelGenerateResult,
  LanguageModelMiddleware,
  LanguageModelStreamPart,
  LanguageModelStreamResult,
  LanguageModelV3,
} from "./types.ts"

/** Applies middleware around a model, composing left-to-right. */
export function wrapLanguageModel(options: {
  model: LanguageModelV3
  middleware: LanguageModelMiddleware | LanguageModelMiddleware[]
}): LanguageModelV3 {
  const middlewares = Array.isArray(options.middleware) ? options.middleware : [options.middleware]
  const model = options.model

  const transformParams = async (params: LanguageModelCallOptions): Promise<LanguageModelCallOptions> => {
    let current = params
    for (const middleware of middlewares) {
      if (middleware.transformParams) current = await middleware.transformParams({ params: current, model })
    }
    return current
  }

  const generate = async (params: LanguageModelCallOptions): Promise<LanguageModelGenerateResult> => {
    let doGenerate = () => model.doGenerate(params)
    for (let i = middlewares.length - 1; i >= 0; i--) {
      const middleware = middlewares[i]!
      if (!middleware.wrapGenerate) continue
      const next = doGenerate
      doGenerate = () => middleware.wrapGenerate!({ doGenerate: next, params, model })
    }
    return doGenerate()
  }

  const stream = async (params: LanguageModelCallOptions): Promise<LanguageModelStreamResult> => {
    let doStream = () => model.doStream(params)
    for (let i = middlewares.length - 1; i >= 0; i--) {
      const middleware = middlewares[i]!
      if (!middleware.wrapStream) continue
      const next = doStream
      doStream = () => middleware.wrapStream!({ doStream: next, params, model })
    }
    return doStream()
  }

  return {
    specificationVersion: "v3",
    provider: model.provider,
    modelId: model.modelId,
    supportedUrls: model.supportedUrls,
    async doGenerate(callOptions) {
      return generate(await transformParams(callOptions))
    },
    async doStream(callOptions) {
      return stream(await transformParams(callOptions))
    },
  }
}

/** Applies default settings that the caller did not specify explicitly. */
export function defaultSettingsMiddleware(settings: Partial<LanguageModelCallOptions>): LanguageModelMiddleware {
  return {
    transformParams: ({ params }) => {
      const merged = { ...params } as unknown as Record<string, unknown>
      for (const [key, value] of Object.entries(settings)) {
        if (value === undefined) continue
        if (merged[key] === undefined) merged[key] = value
      }
      return merged as unknown as LanguageModelCallOptions
    },
  }
}

/**
 * Extracts `<tag>...</tag>` reasoning from text deltas and re-emits it as
 * reasoning parts, buffering partial tags across chunk boundaries.
 */
export function extractReasoningMiddleware(options: { tagName: string; separator?: string; startWithReasoning?: boolean }): LanguageModelMiddleware {
  const open = `<${options.tagName}>`
  const close = `</${options.tagName}>`
  return {
    wrapGenerate: async ({ doGenerate }) => {
      const result = await doGenerate()
      const content: LanguageModelGenerateResult["content"] = []
      for (const part of result.content) {
        if (part.type !== "text") {
          content.push(part)
          continue
        }
        for (const segment of splitReasoning(part.text, open, close, options.startWithReasoning)) {
          content.push(segment.type === "reasoning" ? { type: "reasoning", text: segment.text } : { type: "text", text: segment.text })
        }
      }
      return { ...result, content }
    },
    wrapStream: async ({ doStream }) => {
      const result = await doStream()
      let buffer = ""
      let inReasoning = options.startWithReasoning ?? false
      const textId = "text-0"
      const reasoningId = "reasoning-0"
      const stream = result.stream.pipeThrough(
        new TransformStream<LanguageModelStreamPart, LanguageModelStreamPart>({
          transform(part, controller) {
            if (part.type !== "text-delta") {
              controller.enqueue(part)
              return
            }
            buffer += part.delta
            for (;;) {
              if (!inReasoning) {
                const start = buffer.indexOf(open)
                if (start === -1) {
                  const safe = buffer.length > open.length ? buffer.slice(0, buffer.length - open.length) : ""
                  if (safe) controller.enqueue({ type: "text-delta", id: textId, delta: safe })
                  buffer = buffer.slice(safe.length)
                  return
                }
                if (start > 0) controller.enqueue({ type: "text-delta", id: textId, delta: buffer.slice(0, start) })
                buffer = buffer.slice(start + open.length)
                inReasoning = true
                controller.enqueue({ type: "reasoning-start", id: reasoningId })
              } else {
                const end = buffer.indexOf(close)
                if (end === -1) {
                  const safe = buffer.length > close.length ? buffer.slice(0, buffer.length - close.length) : ""
                  if (safe) controller.enqueue({ type: "reasoning-delta", id: reasoningId, delta: safe })
                  buffer = buffer.slice(safe.length)
                  return
                }
                if (end > 0) controller.enqueue({ type: "reasoning-delta", id: reasoningId, delta: buffer.slice(0, end) })
                buffer = buffer.slice(end + close.length)
                inReasoning = false
                controller.enqueue({ type: "reasoning-end", id: reasoningId })
              }
            }
          },
          flush(controller) {
            if (buffer)
              controller.enqueue(
                inReasoning
                  ? { type: "reasoning-delta", id: reasoningId, delta: buffer }
                  : { type: "text-delta", id: textId, delta: buffer },
              )
            if (inReasoning) controller.enqueue({ type: "reasoning-end", id: reasoningId })
          },
        }),
      )
      return { ...result, stream }
    },
  }
}

function splitReasoning(
  text: string,
  open: string,
  close: string,
  startWithReasoning = false,
): Array<{ type: "text" | "reasoning"; text: string }> {
  const segments: Array<{ type: "text" | "reasoning"; text: string }> = []
  let rest = startWithReasoning ? `${open}${text}` : text
  for (;;) {
    const start = rest.indexOf(open)
    if (start === -1) {
      if (rest) segments.push({ type: "text", text: rest })
      break
    }
    if (start > 0) segments.push({ type: "text", text: rest.slice(0, start) })
    const end = rest.indexOf(close, start + open.length)
    if (end === -1) {
      segments.push({ type: "reasoning", text: rest.slice(start + open.length) })
      break
    }
    segments.push({ type: "reasoning", text: rest.slice(start + open.length, end) })
    rest = rest.slice(end + close.length)
  }
  return segments
}

/** Replays a non-streaming result as a synthetic stream (uniform consumers). */
export function simulateStreamingMiddleware(): LanguageModelMiddleware {
  return {
    wrapStream: async ({ params, model }) => {
      const result = await model.doGenerate(params)
      const parts: LanguageModelStreamPart[] = [{ type: "stream-start" }]
      let index = 0
      for (const part of result.content) {
        if (part.type === "text") {
          const id = `text-${index++}`
          parts.push({ type: "text-start", id })
          for (const chunk of chunkString(part.text, 8)) parts.push({ type: "text-delta", id, delta: chunk })
          parts.push({ type: "text-end", id })
        } else if (part.type === "reasoning") {
          const id = `reasoning-${index++}`
          parts.push({ type: "reasoning-start", id })
          for (const chunk of chunkString(part.text, 8)) parts.push({ type: "reasoning-delta", id, delta: chunk })
          parts.push({ type: "reasoning-end", id })
        } else if (part.type === "tool-call") {
          parts.push({ type: "tool-call", toolCallId: part.toolCallId, toolName: part.toolName, input: JSON.stringify(part.input) })
        }
      }
      parts.push({ type: "finish", finishReason: result.finishReason, usage: result.usage })
      return {
        stream: new ReadableStream<LanguageModelStreamPart>({
          start(controller) {
            for (const part of parts) controller.enqueue(part)
            controller.close()
          },
        }),
        response: result.response,
      }
    },
  }
}

function chunkString(value: string, size: number): string[] {
  const chunks: string[] = []
  for (let i = 0; i < value.length; i += size) chunks.push(value.slice(i, i + size))
  return chunks.length === 0 ? [""] : chunks
}
