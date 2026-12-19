// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Promise-shaped surface over the generated client.
 *
 * Transport and the generated API types come from `./generated`; the message,
 * status, form, prompt, and diff shapes are schema-owned, so this module
 * re-exports them under the names the UI packages import.
 */

export { ClientError, type ClientErrorReason } from "./generated/client-error"
export * as zyraxon from "./generated/client"
export * from "./generated/types"

import type { FileDiff } from "@zyraxon-ai/schema/file-diff"
import type { Location } from "@zyraxon-ai/schema/location"
import type { Plugin } from "@zyraxon-ai/schema/plugin"
import type { AgentAttachment, FileAttachment } from "@zyraxon-ai/schema/prompt"
import type { Question } from "@zyraxon-ai/schema/question"
import type { SessionMessage } from "@zyraxon-ai/schema/session-message"
import type { SessionStatusEvent } from "@zyraxon-ai/schema/session-status-event"

import type { ModelsListOutput, ProvidersListOutput } from "./generated/types"

export type SessionMessageInfo = SessionMessage.Message
export type SessionMessageUser = SessionMessage.User
export type SessionMessageAssistant = SessionMessage.Assistant
export type SessionMessageAssistantTool = SessionMessage.AssistantTool
export type SessionMessageAssistantReasoning = SessionMessage.AssistantReasoning
export type SessionMessageCompaction = SessionMessage.Compaction
export type SessionMessageShell = SessionMessage.Shell

export type SessionStatus = SessionStatusEvent.Info

export type ModelListOutput = ModelsListOutput
export type ProviderListOutput = ProvidersListOutput
export type PluginInfo = { id: Plugin.ID }
export type WorktreeDirectory = { name: string; branch?: string }
export type FileDiffInfo = FileDiff.Info

export type FormInfo = Question.Info
export type FormField = Question.Option
export type FormValue = string
export type FormAnswer = Question.Answer

export type PromptAttachment = FileAttachment | AgentAttachment
export type PromptFileAttachment = FileAttachment

export type LocationRef = Location.Ref

export type ShellOutputInput = SessionMessage.Shell
export type ShellOutputOutput = SessionMessage.Shell

/** A shell read that the server no longer knows about; the caller stops polling it. */
export function isShellNotFoundError(cause: unknown) {
  return typeof cause === "object" && cause !== null && "_tag" in cause && cause._tag === "ShellNotFoundError"
}
