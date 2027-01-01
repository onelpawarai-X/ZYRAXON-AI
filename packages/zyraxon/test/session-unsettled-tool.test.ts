// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, it } from "bun:test"
import { toLLMMessages } from "@zyraxon-ai/core/session/runner/to-llm-message"
import type { SessionMessage } from "@zyraxon-ai/core/session/message"
import type { Model } from "@zyraxon-ai/llm"

const model = { provider: "openai", id: "gpt-5" } as unknown as Model

const assistantWith = (state: SessionMessage.AssistantTool["state"]) =>
  ({
    type: "assistant",
    id: "msg_01",
    time: { created: 0 },
    agent: "build",
    model: { providerID: "openai", id: "gpt-5" },
    content: [{ type: "tool", id: "call_1", name: "bash", state, time: { created: 0 } }],
  }) as unknown as SessionMessage.Message

const results = (state: SessionMessage.AssistantTool["state"]) =>
  toLLMMessages([assistantWith(state)], model)
    .flatMap((message) => message.content)
    .filter((part) => part.type === "tool-result")

describe("toLLMMessages", () => {
  it("closes a tool call that was left running", () => {
    const closed = results({ status: "running", input: { command: "npm test" }, structured: {}, content: [] })
    expect(closed).toHaveLength(1)
    expect(closed[0]!.id).toBe("call_1")
    expect(closed[0]!.result.type).toBe("error")
    expect(JSON.stringify(closed[0]!.result)).toContain("interrupted")
  })

  it("closes a tool call that never started", () => {
    const closed = results({ status: "pending", input: '{"command":"ls"}' })
    expect(closed).toHaveLength(1)
    expect(closed[0]!.result.type).toBe("error")
  })

  it("keeps a real failure instead of replacing it", () => {
    const failed = results({
      status: "error",
      input: { command: "false" },
      structured: {},
      content: [],
      error: { type: "unknown", message: "command failed" },
    })
    expect(failed).toHaveLength(1)
    expect(JSON.stringify(failed[0]!.result)).toContain("command failed")
  })
})
