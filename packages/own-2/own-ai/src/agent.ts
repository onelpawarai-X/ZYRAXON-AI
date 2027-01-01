// Copyright (c) 2027 onelpawarai. All rights reserved.

import { generateText, hasToolCall, stepCountIs, type GenerateTextOptions } from "./generate-text.ts"
import { streamText, type StreamTextOptions, type StreamTextResult } from "./stream-text.ts"
import type { GenerateTextResult, StopCondition, ToolSet } from "./types.ts"

export interface AgentOptions<TOOLS extends ToolSet = ToolSet> extends Omit<GenerateTextOptions<TOOLS>, "messages" | "prompt"> {
  /** Tools available to every call. */
  tools?: TOOLS
  stopWhen?: StopCondition<TOOLS> | StopCondition<TOOLS>[]
  maxSteps?: number
}

/**
 * Reusable tool-loop agent: owns the model, tools and stop conditions, and
 * exposes single-shot `generate`/`stream` calls plus multi-turn `continue`.
 */
export class ToolLoopAgent<TOOLS extends ToolSet = ToolSet> {
  readonly options: AgentOptions<TOOLS>

  constructor(options: AgentOptions<TOOLS>) {
    this.options = { ...options, maxSteps: options.maxSteps ?? 20 }
  }

  private resolveOptions(input: { prompt?: string; messages?: import("./types.ts").ModelMessage[] }): GenerateTextOptions<TOOLS> {
    return {
      ...this.options,
      ...input,
      stopWhen: this.options.stopWhen ?? stepCountIs(this.options.maxSteps ?? 20),
    }
  }

  generate(input: { prompt?: string; messages?: import("./types.ts").ModelMessage[] }): Promise<GenerateTextResult<TOOLS>> {
    return generateText(this.resolveOptions(input))
  }

  stream(input: { prompt?: string; messages?: import("./types.ts").ModelMessage[] }): StreamTextResult<TOOLS> {
    const resolved = this.resolveOptions(input)
    return streamText(resolved as StreamTextOptions<TOOLS>)
  }

  /** Continues an existing transcript with one more user turn. */
  continue(
    messages: import("./types.ts").ModelMessage[],
    prompt: string,
  ): Promise<GenerateTextResult<TOOLS>> {
    return this.generate({ messages: [...messages, { role: "user", content: prompt }] })
  }

  /** Convenience stop condition for agents that must call a specific tool. */
  static stopWhenToolCalled<TOOLS extends ToolSet = ToolSet>(toolName: string): StopCondition<TOOLS> {
    return hasToolCall(toolName) as StopCondition<TOOLS>
  }
}

export function createAgent<TOOLS extends ToolSet = ToolSet>(options: AgentOptions<TOOLS>): ToolLoopAgent<TOOLS> {
  return new ToolLoopAgent(options)
}
