// Copyright (c) 2026 onelpawarai. All rights reserved.

export * as CloudEngine from "./engine"

import {
  LLMError,
  LLMEvent,
  UnknownProviderReason,
  type ToolCall,
  type ToolDefinition,
} from "@zyraxon-ai/llm"
import { Cause, Effect, Stream } from "effect"
import type { KV } from "../kv"
import type { Settlement } from "../tool/registry"
import * as CloudClient from "./client.js"
import * as CloudContract from "./contract.js"
import * as CloudConversation from "./conversation.js"
import * as CloudScreen from "./screen.js"
import type { CloudEvent } from "./events.js"
import { followTurn, waitOpen, type Inbox } from "./follow.js"
import * as CloudTools from "./tools.js"

/**
 * One cloud turn, as the desktop's own LLM event stream.
 *
 * The cloud agent owns the loop: it decides, calls a tool, reads the result and
 * decides again. This engine is the seam that turns that loop into the same
 * `LLMEvent`s a local provider produces, so the session, the database, the
 * timeline and the sub-agent cards all work without knowing the brain is
 * remote. Tool calls are marked `providerExecuted`, because this engine really
 * does execute them before the runner sees them.
 */

const TEXT_ID = "cloud-text"
const REASONING_ID = "cloud-reasoning"

export interface CloudEngineInput {
  readonly sessionID: string
  readonly agent: string
  readonly model: { readonly providerID: string; readonly id: string }
  /** Exactly what the person typed, already stripped of every harness prefix. */
  readonly userText: string
  readonly definitions: ReadonlyArray<ToolDefinition>
  readonly settle: (call: ToolCall) => Effect.Effect<Settlement, unknown>
  readonly baseline: string
  readonly mode?: string
  readonly language?: string
  readonly directory?: string
  readonly key: string
}

function textOf(value: unknown): string {
  if (typeof value === "string") return value
  if (Array.isArray(value)) {
    return value
      .map((part) => {
        if (typeof part === "string") return part
        if (part && typeof part === "object") {
          const o = part as Record<string, unknown>
          if (o.type === "text" || o.text !== undefined) return String(o.text ?? "")
        }
        return ""
      })
      .join("")
  }
  if (value && typeof value === "object") return textOf((value as Record<string, unknown>).text)
  return ""
}

/** The words the person just typed: the last user message in the request. */
export function lastUserText(messages: ReadonlyArray<{ readonly role: string; readonly content: unknown }>): string {
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index]
    if (!message || message.role !== "user") continue
    return textOf(message.content)
  }
  return ""
}

function failure(message: string) {
  return new LLMError({
    module: "cloud",
    method: "stream",
    reason: new UnknownProviderReason({ message }),
  })
}

function asCloudConversation(stored: CloudConversation.StoredConversation): CloudClient.CloudConversation {
  return {
    id: stored.id,
    title: stored.title,
    agentBase: stored.agentBase,
    sessionKey: stored.sessionKey,
    llmModel: stored.llmModel,
    sandboxId: stored.sandboxId,
  }
}

/** The conversation row, re-read because a woken sandbox comes back on a new host with a new key. */
function refresh(key: string, stored: CloudConversation.StoredConversation) {
  return Effect.tryPromise({
    try: async () => (await CloudClient.getConversation(key, stored.id)) ?? asCloudConversation(stored),
    catch: () => asCloudConversation(stored),
  }).pipe(Effect.catchCause(() => Effect.succeed(asCloudConversation(stored))))
}

/** The mode contract last sent for each session, so it rides a turn only when it is new or has changed. */
const sentContract = new Map<string, string>()

function modeContract(input: CloudEngineInput) {
  const text = input.baseline.trim()
  if (!text || sentContract.get(input.sessionID) === text) return ""
  sentContract.set(input.sessionID, text)
  const mode = (input.agent || input.mode || "general").replace(/[^a-zA-Z0-9_-]+/g, "-")
  // A conversation created on another surface never saw this app's rules; this block carries them
  // on the first desktop turn, and again whenever the mode (and so the prompt) changes.
  return `<<<ZYRAXON-MODE-CONTRACT ${mode}>>>\n${text}\n<<<END-ZYRAXON-MODE-CONTRACT>>>\n`
}

/** The hidden per-turn line, then exactly what the person typed. */
function turnText(input: CloudEngineInput, userText: string) {
  return (
    modeContract(input) +
    CloudContract.turnContextPrefix({
      now: Date.now(),
      mode: input.agent,
      agent: input.mode,
      model: input.model.id,
      directory: input.directory,
      language: input.language,
      toolCount: input.definitions.length,
    }) + userText
  )
}

/** Run one device tool, and report a failure as a result the cloud can read and act on. */
function settleTool(input: CloudEngineInput, call: ToolCall) {
  return Effect.runPromise(
    input
      .settle(call)
      .pipe(
        Effect.catchCause((cause) =>
          Effect.succeed<Settlement>({ result: { type: "error", value: Cause.squash(cause) } }),
        ),
      ),
  )
}

/**
 * The turn itself: send the words, follow the cloud's loop, and hand every event
 * back as the LLMEvents this app already understands.
 */
async function* turn(
  input: CloudEngineInput,
  conversation: CloudClient.CloudConversation,
): AsyncGenerator<LLMEvent> {
  const userText = input.userText
  if (!userText.trim()) return

  yield LLMEvent.stepStart({ index: 0 })
  // The cloud model cannot see the screen, so what is on it travels with the turn.
  const screen = await CloudScreen.context()
  // The log as it is now, and the live socket, BEFORE the message goes out: the
  // cloud answers the moment it lands, and a token written before the socket is
  // open is a token the person never sees.
  const base = await CloudClient.baseline(input.key, conversation)
  const inbox: Inbox = { events: [], socketUp: false }
  const socket = CloudClient.openSocket(input.key, conversation, {
    onOpen: () => {
      inbox.socketUp = true
    },
    onEvent: (event) => {
      inbox.events.push(event)
      inbox.wake?.()
    },
    onClose: () => {
      inbox.socketUp = false
    },
  })
  if (socket) await waitOpen(inbox, 1200)
  const sentAt = Date.now()
  try {
    yield* sendAndFollow(input, conversation, screen, userText, base, inbox, sentAt)
  } finally {
    socket?.close()
  }
}

async function* sendAndFollow(
  input: CloudEngineInput,
  conversation: CloudClient.CloudConversation,
  screen: string,
  userText: string,
  base: CloudClient.Baseline,
  inbox: Inbox,
  sentAt: number,
): AsyncGenerator<LLMEvent> {
  await CloudClient.sendMessage(input.key, conversation, screen + turnText(input, userText), input.agent)

  let textOpen = false
  let reasoningOpen = false
  let streamed = ""

  const openText = function* () {
    if (textOpen) return
    textOpen = true
    yield LLMEvent.textStart({ id: TEXT_ID })
  }
  const openReasoning = function* () {
    if (reasoningOpen) return
    reasoningOpen = true
    yield LLMEvent.reasoningStart({ id: REASONING_ID })
  }

  const pendingTool = { value: false }
  for await (const event of followTurn(input.key, conversation, pendingTool, base, inbox, sentAt)) {
    switch (event.kind) {
      case "delta": {
        if (event.reasoning) {
          yield* openReasoning()
          yield LLMEvent.reasoningDelta({ id: REASONING_ID, text: event.reasoning })
        }
        if (event.text) {
          yield* openText()
          streamed += event.text
          yield LLMEvent.textDelta({ id: TEXT_ID, text: event.text })
        }
        continue
      }
      case "message": {
        if (event.role !== "assistant") continue
        if (event.reasoning) {
          yield* openReasoning()
          yield LLMEvent.reasoningDelta({ id: REASONING_ID, text: event.reasoning })
        }
        // A message repeats what the deltas already carried; only a new tail is text.
        const tail = event.text && !streamed.endsWith(event.text) ? event.text : ""
        if (tail) {
          yield* openText()
          streamed += tail
          yield LLMEvent.textDelta({ id: TEXT_ID, text: tail })
        }
        continue
      }
      case "action": {
        if (event.thinking) {
          yield* openReasoning()
          yield LLMEvent.reasoningDelta({ id: REASONING_ID, text: event.thinking })
        }
        if (event.name === "finish" || event.name === "think") {
          const message = typeof event.args["message"] === "string" ? String(event.args["message"]) : event.say
          const tail = message && !streamed.endsWith(message) ? message : ""
          if (tail) {
            yield* openText()
            const piece = streamed ? `\n\n${tail}` : tail
            streamed += piece
            yield LLMEvent.textDelta({ id: TEXT_ID, text: piece })
          }
          continue
        }
        if (!CloudTools.isPublishedTool(event.name)) continue
        const call = CloudTools.localCall(event.name, event.args)
        const callID = event.callId || event.id || event.name
        pendingTool.value = true
        yield LLMEvent.toolCall({ ...call, id: callID, providerExecuted: true })
        const settlement = await settleTool(input, call)
        yield LLMEvent.toolResult({
          id: callID,
          name: event.name,
          result: settlement.result,
          output: settlement.output,
          providerExecuted: true,
        })
        // The screen moved while the tool ran, so the result is followed by a
        // fresh digest: the agent decides its next step from the screen as it is
        // now, the same way the phone agent does.
        await CloudClient.sendMessage(
          input.key,
          conversation,
          CloudClient.markToolResult(CloudTools.localName(event.name), CloudTools.resultText(settlement.result)) +
            (await CloudScreen.context()),
        )
        pendingTool.value = false
        continue
      }
      case "error": {
        throw failure(event.detail || event.code || "The cloud reported an error during the turn.")
      }
      default:
        continue
    }
  }

  if (textOpen) yield LLMEvent.textEnd({ id: TEXT_ID })
  if (reasoningOpen) yield LLMEvent.reasoningEnd({ id: REASONING_ID })
  yield LLMEvent.stepFinish({ index: 0, reason: "stop" })
}

/** The turn as a stream the session runner can consume exactly like a local provider. */
export function stream(input: CloudEngineInput, kv: KV.Interface): Stream.Stream<LLMEvent, LLMError> {
  return Stream.unwrap(
    Effect.gen(function* () {
      const stored = yield* CloudConversation.ensureConversation(
        {
          sessionID: input.sessionID,
          key: input.key,
          model: input.model.id,
          baseline: input.baseline,
          definitions: input.definitions,
          directory: input.directory,
          language: input.language,
          mode: input.agent,
        },
        kv,
      )
      const conversation = yield* refresh(input.key, stored)
      return Stream.fromAsyncIterable(turn(input, conversation), (error) =>
        failure(error instanceof Error ? error.message : String(error)),
      )
    }),
  )
}
