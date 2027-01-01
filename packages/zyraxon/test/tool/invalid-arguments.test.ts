// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, it } from "bun:test"
import { Effect, Schema } from "effect"
import { Tool } from "@/tool/tool"
import * as Truncate from "@/tool/truncate"
import { Agent } from "@/agent/agent"

const truncate = {
  cleanup: () => Effect.void,
  write: (text: string) => Effect.succeed(text),
  output: (text: string) => Effect.succeed({ content: text, truncated: false }),
  limits: () => Effect.succeed({ maxLines: 2000, maxBytes: 50 * 1024 }),
}

// Reaching the agent service means the call got past validation, which is what
// the invalid-arguments case must never do.
let agentCalls = 0
const agents = {
  get: () => {
    agentCalls++
    return Effect.succeed({ permission: [] } as unknown as Agent.Info)
  },
}

const ctx = {
  sessionID: "ses_invalid_arguments",
  messageID: "msg_invalid_arguments",
  agent: "build",
  abort: new AbortController().signal,
  messages: [],
  metadata: () => Effect.void,
  ask: () => Effect.void,
} as unknown as Tool.Context

const demo = () =>
  Tool.define(
    "demo",
    Effect.succeed({
      description: "demo tool",
      parameters: Schema.Struct({ path: Schema.String }),
      execute: (args: { path: string }) =>
        Effect.succeed({ title: "demo", metadata: {}, output: `ran with ${args.path}` }),
    }),
  ).pipe(
    Effect.provideService(Truncate.Service, truncate as unknown as Truncate.Interface),
    Effect.provideService(Agent.Service, agents as unknown as Agent.Interface),
    Effect.flatMap(Tool.init),
    Effect.runPromise,
  )

describe("Tool.execute with invalid arguments", () => {
  it("returns the rewrite-the-input prose instead of dying", async () => {
    agentCalls = 0
    const tool = await demo()
    const result = await Effect.runPromise(tool.execute({ nope: true } as unknown as { path: string }, ctx))
    expect(result.output).toContain("The demo tool was called with invalid arguments")
    expect(result.output).toContain("Please rewrite the input so it satisfies the expected schema")
    expect(agentCalls).toBe(0)
  })

  it("still runs the tool when the arguments fit the schema", async () => {
    agentCalls = 0
    const tool = await demo()
    const result = await Effect.runPromise(tool.execute({ path: "a.txt" }, ctx))
    expect(result.output).toBe("ran with a.txt")
    expect(agentCalls).toBe(1)
  })
})
