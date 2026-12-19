// Copyright (c) 2026 onelpawarai. All rights reserved.

export * as CloudConversation from "./conversation"

import { LLMError, UnknownProviderReason, type ToolDefinition } from "@zyraxon-ai/llm"
import { Effect } from "effect"
import type { KV } from "../kv"
import * as CloudClient from "./client.js"
import * as CloudContract from "./contract.js"
import * as CloudTools from "./tools.js"

/**
 * One conversation per session, named by the session that owns it.
 *
 * A conversation fixes its system prompt and its tool list when it is created,
 * so it is created once and remembered. The session's own ID is derived from the
 * conversation ID, which is why this module can be called before the session row
 * exists: the caller learns the ID it must create.
 */

export interface StoredConversation {
  readonly id: string
  readonly agentBase: string
  readonly sessionKey: string
  readonly llmModel: string
  readonly sandboxId: string
  readonly title: string
}

const conversationKey = (sessionID: string) => `cloud-conversation:${sessionID}`

/** A session ID that carries the conversation it belongs to. */
export function sessionIDFor(conversationID: string) {
  const hex = conversationID.replace(/[^0-9a-zA-Z]/g, "")
  return `ses_${hex}`
}

export interface ConversationInput {
  readonly sessionID: string
  readonly key: string
  readonly model: string
  readonly baseline: string
  readonly definitions: ReadonlyArray<ToolDefinition>
  readonly directory?: string
  readonly language?: string
  readonly mode?: string
  readonly title?: string
}

function failure(message: string) {
  return new LLMError({
    module: "cloud",
    method: "conversation",
    reason: new UnknownProviderReason({ message }),
  })
}

/** Open one conversation, with the contract and the tool list it will keep for its whole life. */
export function create(input: Omit<ConversationInput, "sessionID">) {
  return Effect.gen(function* () {
    const folder = input.directory?.split(/[\\/]/).filter(Boolean).pop()
    const created = yield* Effect.tryPromise({
      try: () =>
        CloudClient.createConversation(input.key, {
          title: input.title ?? `ZYRAXON · ${folder ?? "desktop"}`,
          model: input.model,
          systemSuffix: CloudContract.contractText({
            baseline: input.baseline,
            language: input.language,
            mode: input.mode,
            toolCount: input.definitions.length,
            delegateTool: CloudTools.publishedName("subagent"),
            cloudOrigin: CloudClient.CLOUD_BASE,
          }),
          clientTools: CloudTools.publishTools(input.definitions),
          tags: { source: "desktop" },
        }),
      catch: (error) => failure((error as Error)?.message ?? "The conversation could not be created."),
    })
    return {
      id: created.id,
      agentBase: created.agentBase,
      sessionKey: created.sessionKey,
      llmModel: created.llmModel,
      sandboxId: created.sandboxId,
      title: created.title,
    } satisfies StoredConversation
  })
}

/** The conversation this session already owns, or a new one built from its contract. */
export function ensureConversation(input: ConversationInput, kv: KV.Interface) {
  return Effect.gen(function* () {
    const stored = yield* kv.get(conversationKey(input.sessionID))
    if (stored && typeof stored === "object" && !Array.isArray(stored)) {
      const row = stored as Record<string, unknown>
      // A key change is a different account: the old conversation is not ours to continue.
      if (typeof row.id === "string" && row.id.length > 0 && row.key === input.key)
        return row as unknown as StoredConversation
    }
    const conversation = yield* create(input)
    yield* remember(input.sessionID, input.key, conversation, kv)
    return conversation
  })
}

/** Record a conversation created elsewhere, so the engine adopts it instead of opening another. */
export function remember(sessionID: string, key: string, conversation: StoredConversation, kv: KV.Interface) {
  return kv.set(conversationKey(sessionID), { ...conversation, key })
}
