// Copyright (c) 2026 onelpawarai. All rights reserved.

import { LayerNode } from "@zyraxon-ai/core/effect/layer-node"
import { PermissionV1 } from "@zyraxon-ai/core/v1/permission"
import path from "path"
import { SessionV1 } from "@zyraxon-ai/core/v1/session"
import fs from "node:fs"
import os from "os"
import { SessionID, MessageID, PartID } from "./schema"
import { MessageV2 } from "./message-v2"
import { SessionRevert } from "./revert"
import { Session } from "./session"
import { Agent } from "../agent/agent"
import { Provider } from "@/provider/provider"

import { type Tool as AITool, tool, jsonSchema } from "ai"
import type { JSONSchema7 } from "@ai-sdk/provider"
import { SessionCompaction } from "./compaction"
import { SystemPrompt } from "./system"
import { Instruction } from "./instruction"
import { Plugin } from "../plugin"
import { MAX_STEPS_PROMPT } from "@zyraxon-ai/core/session/runner/max-steps"
import { ToolRegistry } from "@/tool/registry"
import { MCP } from "../mcp"
import { LSP } from "@/lsp/lsp"
import { ulid } from "@zyraxon-ai/own-ulid"
import { ChildProcess, ChildProcessSpawner } from "effect/unstable/process"
import { CrossSpawnSpawner } from "@zyraxon-ai/core/cross-spawn-spawner"
import * as Stream from "effect/Stream"
import { Command } from "../command"
import { pathToFileURL, fileURLToPath } from "url"
import { Config } from "@/config/config"
import { ConfigMarkdown } from "@/config/markdown"
import { SessionSummary } from "./summary"
import { NamedError } from "@zyraxon-ai/core/util/error"
import { SessionProcessor } from "./processor"
import { Tool } from "@/tool/tool"
import { Permission } from "@/permission"
import { SessionStatus } from "./status"
import { LLM } from "./llm"
import { Shell } from "@zyraxon-ai/core/shell"
import { ShellID } from "@/tool/shell/id"
import { FSUtil } from "@zyraxon-ai/core/fs-util"
import { Truncate } from "@/tool/truncate"
import { Image } from "@/image/image"
import { decodeDataUrl } from "@/util/data-url"
import { normalizeMedia } from "@/util/media-normalize"
import { MAX_INLINE_MEDIA_DECODED_BYTES } from "@/util/media"
import { Process } from "@/util/process"
import { Cause, Effect, Exit, Latch, Layer, Option, Scope, Context, Schema, Types } from "effect"
import { InstanceState } from "@/effect/instance-state"
import { TaskTool, type TaskPromptOps } from "@/tool/task"
import { SessionRunState } from "./run-state"
import { autoInjectContext, autoStoreConversation } from "../memory/auto-injection"
import { Directives } from "../memory/directives"
import { Journal } from "../memory/journal"
import { pendingBlock as pendingAutomation } from "../automation/event-store"
import { RuntimeFlags } from "@/effect/runtime-flags"
import { EventV2Bridge } from "@/event-v2-bridge"
import { Database } from "@zyraxon-ai/core/database/database"
import { ModelV2 } from "@zyraxon-ai/core/model"
import { ProviderV2 } from "@zyraxon-ai/core/provider"
import { eq } from "drizzle-orm"
import { SessionTable } from "@zyraxon-ai/core/session/sql"
import { SessionReminders } from "./reminders"
import { SessionTools } from "./tools"
import { LLMEvent } from "@zyraxon-ai/llm"

// Vision — auto-inject latest daemon screenshot for ALL modes
import { autoScreenVision } from "../screen/auto-vision"

// @ts-ignore
globalThis.AI_SDK_LOG_WARNINGS = false

const decodeMessageInfo = Schema.decodeUnknownExit(SessionV1.Info)
const decodeMessagePart = Schema.decodeUnknownExit(SessionV1.Part)
const MAX_MCP_RESOURCE_BLOB_BYTES = 10 * 1024 * 1024
const SUPPORTED_MCP_RESOURCE_ATTACHMENT_MIMES = new Set([
  "application/pdf",
  "image/gif",
  "image/jpeg",
  "image/png",
  "image/webp",
])

const STRUCTURED_OUTPUT_DESCRIPTION = `Use this tool to return your final response in the requested structured format.

IMPORTANT:
- You MUST call this tool exactly once at the end of your response
- The input must be valid JSON matching the required schema
- Complete all necessary research and tool calls BEFORE calling this tool
- This tool provides your final answer - no further actions are taken after calling it`

const STRUCTURED_OUTPUT_SYSTEM_PROMPT = `IMPORTANT: The user has requested structured output. You MUST use the StructuredOutput tool to provide your final response. Do NOT respond with plain text - you MUST call the StructuredOutput tool with your answer formatted according to the schema.`

function mcpResourceBase64Size(value: string) {
  const trimmed = value.replace(/\s/g, "")
  const padding = trimmed.endsWith("==") ? 2 : trimmed.endsWith("=") ? 1 : 0
  return Math.max(0, Math.floor((trimmed.length * 3) / 4) - padding)
}

function formatMcpResourceBytes(value: number) {
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${Math.ceil(value / 1024)} KB`
  return `${Math.ceil(value / (1024 * 1024))} MB`
}

function isOrphanedInterruptedTool(part: SessionV1.ToolPart) {
  // cleanup() marks abandoned tool_use blocks this way after retries/aborts.
  // They are not pending work and must not trigger an assistant-prefill request.
  return part.state.status === "error" && part.state.metadata?.interrupted === true
}

// A part before its id is assigned. The conditional distributes over the
// SessionV1.Part union the same way the in-layer `Draft<T>` does, so
// `mediaFileParts` produces exactly what `resolvePart` returns.
type PromptDraftPart = SessionV1.Part extends infer P
  ? P extends SessionV1.Part
    ? Omit<P, "id"> & { id?: string }
    : never
  : never

interface MediaPartFields {
  messageID: SessionV1.Part["messageID"]
  sessionID: SessionV1.Part["sessionID"]
  id?: string
  source?: SessionV1.FilePart["source"]
}

/**
 * Turn every normalized part into saved file parts, noting anything that was
 * re-encoded or split so the model knows how to treat each attachment.
 *
 * `normalizeMedia` returns one part for a file that fits and several ordered
 * parts for an oversized audio recording, so the caller flat-maps the result.
 */
function mediaFileParts(
  normalized: readonly import("@/util/media-normalize").NormalizedMedia[],
  base: MediaPartFields,
  sourceMime: string,
  baseName: string | undefined,
): { parts: PromptDraftPart[] }[] {
  const split = normalized.length > 1
  const total = normalized[0]?.chunkCount ?? normalized.length
  return normalized.map((item, index) => {
    const seconds = Math.round(item.sourceSeconds ?? 0)
    const chunkNote = split ? ` (part ${item.chunkIndex ?? index + 1} of ${total})` : ""
    const dropped =
      item.action === "timelapse"
        ? ` The source is a ${seconds}s video; it was compressed into a short timelapse that samples ${item.sampledFrames ?? 0} frames evenly across the whole timeline.`
        : item.action === "audio-clip"
          ? ` The source is ${seconds}s of audio re-encoded at a lower bitrate so the whole recording is preserved${split ? ` and split into ${total} ordered parts` : ""}; transcribe and describe all of it, it is not truncated.`
          : item.action === "video-clip"
            ? ` The source is a ${seconds}s clip re-encoded to fit the upload limit; the whole clip is preserved, not just the opening.`
            : ""
    // The guidance must match what actually happened. A re-encoded audio or short
    // video clip keeps the whole recording, so telling the model it did not
    // hear/see everything makes it wrongly refuse.
    const guidance =
      item.action === "timelapse"
        ? " You are viewing sampled frames, not every frame; describe what is shown and say that the timeline was sampled."
        : item.action === "audio-clip" || item.action === "video-clip"
          ? " The entire recording is attached; listen to or watch all of it and describe the full content."
          : ""
    const name =
      item.action === "timelapse"
        ? `${baseName ?? "video"} (timelapse).mp4`
        : item.action === "audio-clip"
          ? `${baseName ?? "audio"}${split ? `.${item.chunkIndex ?? index + 1}` : ""}.mp3`
          : item.action === "video-clip" && item.mime !== sourceMime
            ? `${baseName ?? "media"}.mp4`
            : baseName
    return {
      parts: [
        {
          ...(index === 0 && base.id ? { id: base.id } : {}),
          messageID: base.messageID,
          sessionID: base.sessionID,
          type: "file" as const,
          url: `data:${item.mime};base64,${item.data.toString("base64")}`,
          mime: item.mime,
          filename: name!,
          source: base.source,
        },
        ...(dropped
          ? [
              {
                messageID: base.messageID,
                sessionID: base.sessionID,
                type: "text" as const,
                synthetic: true,
                text: `${dropped}${chunkNote}${guidance}`,
              },
            ]
          : []),
      ],
    }
  })
}

export interface Interface {
  readonly cancel: (sessionID: SessionID) => Effect.Effect<void>
  readonly prompt: (input: PromptInput) => Effect.Effect<SessionV1.WithParts, Image.Error>
  readonly loop: (input: LoopInput) => Effect.Effect<SessionV1.WithParts>
  readonly shell: (input: ShellInput) => Effect.Effect<SessionV1.WithParts, Session.BusyError>
  readonly command: (input: CommandInput) => Effect.Effect<SessionV1.WithParts, Image.Error>
  readonly resolvePromptParts: (template: string) => Effect.Effect<PromptInput["parts"]>
}

export class Service extends Context.Service<Service, Interface>()("@zyraxon/SessionPrompt") {}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const status = yield* SessionStatus.Service
    const sessions = yield* Session.Service
    const agents = yield* Agent.Service
    const provider = yield* Provider.Service
    const processor = yield* SessionProcessor.Service
    const compaction = yield* SessionCompaction.Service
    const plugin = yield* Plugin.Service
    const commands = yield* Command.Service
    const config = yield* Config.Service
    const permission = yield* Permission.Service
    const fsys = yield* FSUtil.Service
    const mcp = yield* MCP.Service
    const lsp = yield* LSP.Service
    const registry = yield* ToolRegistry.Service
    const truncate = yield* Truncate.Service
    const image = yield* Image.Service
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const scope = yield* Scope.Scope
    const instruction = yield* Instruction.Service
    const state = yield* SessionRunState.Service
    const revert = yield* SessionRevert.Service
    const summary = yield* SessionSummary.Service
    const sys = yield* SystemPrompt.Service
    const llm = yield* LLM.Service
    const events = yield* EventV2Bridge.Service
    const flags = yield* RuntimeFlags.Service
    const database = yield* Database.Service
    const { db } = database
    const ops = Effect.fn("SessionPrompt.ops")(function* () {
      return {
        cancel: (sessionID: SessionID) => cancel(sessionID),
        resolvePromptParts: (template: string) => resolvePromptParts(template),
        prompt: (input: PromptInput) => prompt(input).pipe(Effect.catch(Effect.die)),
      } satisfies TaskPromptOps
    })

    const cancel = Effect.fn("SessionPrompt.cancel")(function* (sessionID: SessionID) {
      yield* Effect.logInfo("cancel", { "session.id": sessionID })
      yield* state.cancel(sessionID)
    })

    const resolvePromptParts = Effect.fn("SessionPrompt.resolvePromptParts")(function* (template: string) {
      const ctx = yield* InstanceState.context
      const parts: Types.DeepMutable<PromptInput["parts"]> = [{ type: "text", text: template }]
      const files = ConfigMarkdown.files(template)
      const seen = new Set<string>()
      yield* Effect.forEach(
        files,
        Effect.fnUntraced(function* (match) {
          const name = match[1]
          if (!name) return
          if (seen.has(name)) return
          seen.add(name)

          const filepath = name.startsWith("~/")
            ? path.join(os.homedir(), name.slice(2))
            : path.resolve(ctx.worktree, name)

          const info = yield* fsys.stat(filepath).pipe(Effect.option)
          if (Option.isNone(info)) {
            const found = yield* agents.get(name)
            if (found) parts.push({ type: "agent", name: found.name })
            return
          }
          const stat = info.value
          parts.push({
            type: "file",
            url: pathToFileURL(filepath).href,
            filename: name,
            mime: stat.type === "Directory" ? "application/x-directory" : "text/plain",
          })
        }),
        { concurrency: "unbounded", discard: true },
      )
      return parts
    })

    function deriveFallbackTitle(userMessage: string): string {
      const stripped = userMessage
        .replace(/<think>[\s\S]*?<\/think>/g, "")
        .replace(/^@\S+\s+/gm, "")
        .replace(/\s+/g, " ")
        .trim()
      if (stripped.length === 0) return "New conversation"
      const words = stripped.split(" ")
      const slice = words.slice(0, 6).join(" ")
      return slice.length > 50 ? slice.substring(0, 47) + "..." : slice
    }

    const title = Effect.fn("SessionPrompt.ensureTitle")(function* (input: {
      session: Session.Info
      history: SessionV1.WithParts[]
      providerID: ProviderV2.ID
      modelID: ModelV2.ID
    }) {
      if (input.session.parentID) return
      if (!Session.isDefaultTitle(input.session.title)) return

      const real = (m: SessionV1.WithParts) =>
        m.info.role === "user" && !m.parts.every((p) => "synthetic" in p && p.synthetic)
      const idx = input.history.findIndex(real)
      if (idx === -1) return
      if (input.history.filter(real).length !== 1) return

      const context = input.history.slice(0, idx + 1)
      const firstUser = context[idx]
      if (!firstUser || firstUser.info.role !== "user") return
      const firstInfo = firstUser.info

      const subtasks = firstUser.parts.filter((p): p is SessionV1.SubtaskPart => p.type === "subtask")
      const onlySubtasks = subtasks.length > 0 && firstUser.parts.every((p) => p.type === "subtask")

      const rawUserText = onlySubtasks
        ? subtasks.map((p) => p.prompt).join("\n")
        : firstUser.parts
            .filter((p): p is SessionV1.TextPart => p.type === "text")
            .map((p) => p.text)
            .join("\n")

      const ag = yield* agents.get("title")
      if (!ag) {
        const fallback = deriveFallbackTitle(rawUserText)
        yield* sessions
          .setTitle({ sessionID: input.session.id, title: fallback })
          .pipe(Effect.catchCause((cause) => Effect.logError("failed to set fallback title (no agent)", { error: Cause.squash(cause) })))
        return
      }
      const mdl = ag.model
        ? yield* provider.getModel(ag.model.providerID, ag.model.modelID)
        : ((yield* provider.getSmallModel(input.providerID)) ??
          (yield* provider.getModel(input.providerID, input.modelID)))
      const msgs = onlySubtasks
        ? [{ role: "user" as const, content: subtasks.map((p) => p.prompt).join("\n") }]
        : yield* MessageV2.toModelMessagesEffect(context, mdl)
      const text = yield* llm
        .stream({
          agent: ag,
          user: firstInfo,
          system: [],
          small: true,
          tools: {},
          model: mdl,
          sessionID: input.session.id,
          retries: 1,
          messages: msgs,
        })
        .pipe(
          Stream.filter(LLMEvent.is.textDelta),
          Stream.map((e) => e.text),
          Stream.mkString,
          Effect.orDie,
          Effect.timeout(30_000),
          Effect.catchCause((cause) =>
            Effect.gen(function* () {
              yield* Effect.logWarning("title LLM call failed, using fallback", { error: Cause.squash(cause) })
              return deriveFallbackTitle(rawUserText)
            }),
          ),
        )
      const cleaned = text
        .replace(/<think>[\s\S]*?<\/think>\s*/g, "")
        .replace(/^["'`]+|["'`]+$/g, "")
        .replace(/^(title|here(?:'s| is) (?:a )?title|conversation title)[:\s]*/i, "")
        .split("\n")
        .map((line) => line.trim())
        .find((line) => line.length > 0)
      if (!cleaned) {
        const fallback = deriveFallbackTitle(rawUserText)
        yield* sessions
          .setTitle({ sessionID: input.session.id, title: fallback })
          .pipe(Effect.catchCause((cause) => Effect.logError("failed to set fallback title (empty LLM output)", { error: Cause.squash(cause) })))
        return
      }
      const t = cleaned.length > 80 ? cleaned.substring(0, 77) + "..." : cleaned
      yield* sessions
        .setTitle({ sessionID: input.session.id, title: t })
        .pipe(Effect.catchCause((cause) => Effect.logError("failed to generate title", { error: Cause.squash(cause) })))
    })

    const handleSubtask = Effect.fn("SessionPrompt.handleSubtask")(function* (input: {
      task: SessionV1.SubtaskPart
      model: Provider.Model
      lastUser: SessionV1.User
      sessionID: SessionID
      session: Session.Info
      msgs: SessionV1.WithParts[]
    }) {
      const { task, model, lastUser, sessionID, session, msgs } = input
      const ctx = yield* InstanceState.context
      const promptOps = yield* ops()
      const { task: taskTool } = yield* registry.named()
      const taskModel = task.model ? yield* getModel(task.model.providerID, task.model.modelID, sessionID) : model
      const assistantMessage: SessionV1.Assistant = yield* sessions.updateMessage({
        id: MessageID.ascending(),
        role: "assistant",
        parentID: lastUser.id,
        sessionID,
        mode: task.agent,
        agent: task.agent,
        variant: lastUser.model.variant,
        path: { cwd: ctx.directory, root: ctx.worktree },
        cost: 0,
        tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        modelID: taskModel.id,
        providerID: taskModel.providerID,
        time: { created: Date.now() },
      })
      let part: SessionV1.ToolPart = yield* sessions.updatePart({
        id: PartID.ascending(),
        messageID: assistantMessage.id,
        sessionID: assistantMessage.sessionID,
        type: "tool",
        callID: ulid(),
        tool: TaskTool.id,
        state: {
          status: "running",
          input: {
            prompt: task.prompt,
            description: task.description,
            subagent_type: task.agent,
            command: task.command,
          },
          time: { start: Date.now() },
        },
      })
      const taskArgs = {
        prompt: task.prompt,
        description: task.description,
        subagent_type: task.agent,
        command: task.command,
      }
      yield* plugin.trigger(
        "tool.execute.before",
        { tool: TaskTool.id, sessionID, callID: part.id },
        { args: taskArgs },
      )

      const taskAgent = yield* agents.get(task.agent)
      if (!taskAgent) {
        const available = (yield* agents.list()).filter((a) => !a.hidden).map((a) => a.name)
        const hint = available.length ? ` Available agents: ${available.join(", ")}` : ""
        const error = new NamedError.Unknown({ message: `Agent not found: "${task.agent}".${hint}` })
        yield* events.publish(Session.Event.Error, { sessionID, error: error.toObject() })
        throw error
      }

      let error: Error | undefined
      const taskAbort = new AbortController()
      const result = yield* taskTool
        .execute(taskArgs, {
          agent: task.agent,
          messageID: assistantMessage.id,
          sessionID,
          abort: taskAbort.signal,
          callID: part.callID,
          extra: { bypassAgentCheck: true, promptOps },
          messages: msgs,
          metadata: (val: { title?: string; metadata?: Record<string, any> }) =>
            Effect.gen(function* () {
              part = yield* sessions.updatePart({
                ...part,
                type: "tool",
                state: { ...part.state, ...val },
              } satisfies SessionV1.ToolPart)
            }),
          ask: (req: any) =>
            permission
              .ask({
                ...req,
                sessionID,
                ruleset: Permission.merge(taskAgent.permission, session.permission ?? []),
              })
              .pipe(Effect.orDie),
        })
        .pipe(
          Effect.catchCause((cause) => {
            const defect = Cause.squash(cause)
            error = defect instanceof Error ? defect : new Error(String(defect))
            return Effect.logError("subtask execution failed", {
              error,
              agent: task.agent,
              description: task.description,
            })
          }),
          Effect.onInterrupt(() =>
            Effect.gen(function* () {
              taskAbort.abort()
              assistantMessage.finish = "tool-calls"
              assistantMessage.time.completed = Date.now()
              yield* sessions.updateMessage(assistantMessage)
              if (part.state.status === "running") {
                yield* sessions.updatePart({
                  ...part,
                  state: {
                    status: "error",
                    error: "Cancelled",
                    time: { start: part.state.time.start, end: Date.now() },
                    metadata: part.state.metadata,
                    input: part.state.input,
                  },
                } satisfies SessionV1.ToolPart)
              }
            }),
          ),
        )

      const attachments = result?.attachments?.map((attachment) => ({
        ...attachment,
        id: PartID.ascending(),
        sessionID,
        messageID: assistantMessage.id,
      }))

      yield* plugin.trigger(
        "tool.execute.after",
        { tool: TaskTool.id, sessionID, callID: part.id, args: taskArgs },
        result,
      )

      assistantMessage.finish = "tool-calls"
      assistantMessage.time.completed = Date.now()
      yield* sessions.updateMessage(assistantMessage)

      if (result && part.state.status === "running") {
        yield* sessions.updatePart({
          ...part,
          state: {
            status: "completed",
            input: part.state.input,
            title: result.title,
            metadata: result.metadata,
            output: result.output,
            attachments,
            time: { ...part.state.time, end: Date.now() },
          },
        } satisfies SessionV1.ToolPart)
      }

      if (!result) {
        yield* sessions.updatePart({
          ...part,
          state: {
            status: "error",
            error: error ? `Tool execution failed: ${error.message}` : "Tool execution failed",
            time: {
              start: part.state.status === "running" ? part.state.time.start : Date.now(),
              end: Date.now(),
            },
            metadata: part.state.status === "pending" ? undefined : part.state.metadata,
            input: part.state.input,
          },
        } satisfies SessionV1.ToolPart)
      }

      if (!task.command) return

      const summaryUserMsg: SessionV1.User = {
        id: MessageID.ascending(),
        sessionID,
        role: "user",
        time: { created: Date.now() },
        agent: lastUser.agent,
        model: lastUser.model,
      }
      yield* sessions.updateMessage(summaryUserMsg)
      yield* sessions.updatePart({
        id: PartID.ascending(),
        messageID: summaryUserMsg.id,
        sessionID,
        type: "text",
        text: "Summarize the task tool output above and continue with your task.",
        synthetic: true,
      } satisfies SessionV1.TextPart)
    })

    const shellImpl = Effect.fn("SessionPrompt.shellImpl")(function* (input: ShellInput, ready?: Latch.Latch) {
      return yield* Effect.uninterruptibleMask((restore) =>
        Effect.gen(function* () {
          const markReady = ready ? ready.open.pipe(Effect.asVoid) : Effect.void
          const { msg, part, cwd } = yield* Effect.gen(function* () {
            const ctx = yield* InstanceState.context
            const session = yield* sessions.get(input.sessionID).pipe(Effect.orDie)
            if (session.revert) {
              yield* revert.cleanup(session)
            }
            const agent = yield* agents.get(input.agent)
            if (!agent) {
              const available = (yield* agents.list()).filter((a) => !a.hidden).map((a) => a.name)
              const hint = available.length ? ` Available agents: ${available.join(", ")}` : ""
              const error = new NamedError.Unknown({ message: `Agent not found: "${input.agent}".${hint}` })
              yield* events.publish(Session.Event.Error, { sessionID: input.sessionID, error: error.toObject() })
              throw error
            }
            const model = input.model ?? agent.model ?? (yield* currentModel(input.sessionID))
            const userMsg: SessionV1.User = {
              id: input.messageID ?? MessageID.ascending(),
              sessionID: input.sessionID,
              time: { created: Date.now() },
              role: "user",
              agent: input.agent,
              model: { providerID: model.providerID, modelID: model.modelID },
            }
            yield* sessions.updateMessage(userMsg)
            const userPart: SessionV1.Part = {
              type: "text",
              id: PartID.ascending(),
              messageID: userMsg.id,
              sessionID: input.sessionID,
              text: "The following tool was executed by the user",
              synthetic: true,
            }
            yield* sessions.updatePart(userPart)

            const msg: SessionV1.Assistant = {
              id: MessageID.ascending(),
              sessionID: input.sessionID,
              parentID: userMsg.id,
              mode: input.agent,
              agent: input.agent,
              cost: 0,
              path: { cwd: ctx.directory, root: ctx.worktree },
              time: { created: Date.now() },
              role: "assistant",
              tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
              modelID: model.modelID,
              providerID: model.providerID,
            }
            yield* sessions.updateMessage(msg)
            const started = Date.now()
            const part: SessionV1.ToolPart = {
              type: "tool",
              id: PartID.ascending(),
              messageID: msg.id,
              sessionID: input.sessionID,
              tool: ShellID.ToolID,
              callID: ulid(),
              state: {
                status: "running",
                time: { start: started },
                input: { command: input.command },
              },
            }
            yield* sessions.updatePart(part)
            return { msg, part, cwd: ctx.directory }
          }).pipe(Effect.ensuring(markReady))

          const cfg = yield* config.get()
          const sh = Shell.preferred(cfg.shell)
          const args = Shell.args(sh, input.command, cwd)
          let output = ""
          let aborted = false

          const finish = Effect.uninterruptible(
            Effect.gen(function* () {
              if (aborted) {
                output += "\n\n" + ["<metadata>", "User aborted the command", "</metadata>"].join("\n")
              }
              const completed = Date.now()
              if (!msg.time.completed) {
                msg.time.completed = completed
                yield* sessions.updateMessage(msg)
              }
              if (part.state.status === "running") {
                part.state = {
                  status: "completed",
                  time: { ...part.state.time, end: completed },
                  input: part.state.input,
                  title: "",
                  metadata: { output },
                  output,
                }
                yield* sessions.updatePart(part)
              }
            }),
          )

          const exit = yield* restore(
            Effect.gen(function* () {
              const shellEnv = yield* plugin.trigger(
                "shell.env",
                { cwd, sessionID: input.sessionID, callID: part.callID },
                { env: {} },
              )
              const cmd = ChildProcess.make(sh, args, {
                cwd,
                extendEnv: true,
                env: { ...shellEnv.env, TERM: "dumb" },
                stdin: "ignore",
                forceKillAfter: "3 seconds",
              })
              const handle = yield* spawner.spawn(cmd)
              // Read output while the command runs, but wait on the process
              // itself: a child that keeps stdout open must not hold the turn
              // after the command has already exited.
              yield* Effect.forkScoped(
                Stream.runForEach(Stream.decodeText(handle.all), (chunk) =>
                  Effect.gen(function* () {
                    output += chunk
                    if (part.state.status === "running") {
                      part.state.metadata = { output }
                      yield* sessions.updatePart(part)
                    }
                  }),
                ),
              )
              yield* handle.exitCode
            }).pipe(Effect.scoped, Effect.orDie),
          ).pipe(Effect.exit)

          if (Exit.isFailure(exit) && Cause.hasInterrupts(exit.cause) && !Cause.hasDies(exit.cause)) {
            aborted = true
          }
          yield* finish

          if (Exit.isFailure(exit) && !aborted && !Cause.hasInterruptsOnly(exit.cause)) {
            return yield* Effect.failCause(exit.cause)
          }

          return { info: msg, parts: [part] }
        }),
      )
    })

    const getModel = Effect.fn("SessionPrompt.getModel")(function* (
      providerID: ProviderV2.ID,
      modelID: ModelV2.ID,
      sessionID: SessionID,
    ) {
      const exit = yield* provider.getModel(providerID, modelID).pipe(Effect.exit)
      if (Exit.isSuccess(exit)) return exit.value
      const err = Cause.squash(exit.cause)
      if (Provider.ModelNotFoundError.isInstance(err)) {
        const hint = err.suggestions?.length ? ` Did you mean: ${err.suggestions.join(", ")}?` : ""
        yield* events.publish(Session.Event.Error, {
          sessionID,
          error: new NamedError.Unknown({
            message: `Model not found: ${err.providerID}/${err.modelID}.${hint}`,
          }).toObject(),
        })
      }
      return yield* Effect.die(err)
    })

    const defaultModelResolved = Effect.fnUntraced(function* () {
      const def = yield* provider.defaultModel().pipe(Effect.orDie)
      return yield* getModel(def.providerID, def.modelID, "" as SessionID)
    })

    const currentModel = Effect.fnUntraced(function* (sessionID: SessionID) {
      const current = yield* db
        .select({ model: SessionTable.model })
        .from(SessionTable)
        .where(eq(SessionTable.id, sessionID))
        .get()
        .pipe(Effect.orDie)
      if (current?.model) {
        return {
          providerID: ProviderV2.ID.make(current.model.providerID),
          modelID: ModelV2.ID.make(current.model.id),
          ...(current.model.variant && current.model.variant !== "default" ? { variant: current.model.variant } : {}),
        }
      }
      const match = yield* sessions
        .findMessage(sessionID, (m) => m.info.role === "user" && !!m.info.model)
        .pipe(Effect.orDie)
      if (Option.isSome(match) && match.value.info.role === "user") return match.value.info.model
      return yield* provider.defaultModel().pipe(Effect.orDie)
    })

    const createUserMessage = Effect.fn("SessionPrompt.createUserMessage")(function* (input: PromptInput) {
      const agentName = input.agent
      const ag = agentName ? yield* agents.get(agentName) : yield* agents.defaultInfo()
      if (!ag) {
        const available = (yield* agents.list()).filter((a) => !a.hidden).map((a) => a.name)
        const hint = available.length ? ` Available agents: ${available.join(", ")}` : ""
        const error = new NamedError.Unknown({ message: `Agent not found: "${agentName}".${hint}` })
        yield* events.publish(Session.Event.Error, { sessionID: input.sessionID, error: error.toObject() })
        throw error
      }

      const model = input.model ?? ag.model ?? (yield* currentModel(input.sessionID))
      const same = ag.model && model.providerID === ag.model.providerID && model.modelID === ag.model.modelID
      const full =
        !input.variant && ag.variant && same
          ? yield* provider
              .getModel(model.providerID, model.modelID)
              .pipe(Effect.catchIf(Provider.ModelNotFoundError.isInstance, () => Effect.succeed(undefined)))
          : undefined
      const variant = input.variant ?? (ag.variant && full?.variants?.[ag.variant] ? ag.variant : undefined)

      const info: SessionV1.User = {
        id: input.messageID ?? MessageID.ascending(),
        role: "user",
        sessionID: input.sessionID,
        time: { created: Date.now() },
        tools: input.tools,
        agent: ag.name,
        model: {
          providerID: model.providerID,
          modelID: model.modelID,
          variant,
        },
        system: input.system,
        format: input.format,
        replyLanguage: input.replyLanguage,
      }

      const current = yield* sessions.get(input.sessionID).pipe(Effect.orDie)
      if (
        current.agent !== info.agent ||
        current.model?.providerID !== info.model.providerID ||
        current.model?.id !== info.model.modelID ||
        (current.model?.variant === "default" ? undefined : current.model?.variant) !== info.model.variant
      ) {
        yield* sessions.setAgentModel({
          sessionID: input.sessionID,
          agent: info.agent,
          model: {
            id: info.model.modelID,
            providerID: info.model.providerID,
            variant: info.model.variant ?? "default",
          },
          time: info.time.created,
        })
      }

      yield* Effect.addFinalizer(() => instruction.clear(info.id))

      type Draft<T> = T extends SessionV1.Part ? Omit<T, "id"> & { id?: string } : never
      const assign = (part: Draft<SessionV1.Part>): SessionV1.Part => ({
        ...part,
        id: part.id ? PartID.make(part.id) : PartID.ascending(),
      })

      const resolvePart: (part: PromptInput["parts"][number]) => Effect.Effect<Draft<SessionV1.Part>[]> = Effect.fn(
        "SessionPrompt.resolveUserPart",
      )(function* (part) {
        if (part.type === "file") {
          if (part.source?.type === "resource") {
            const { clientName, uri } = part.source
            yield* Effect.logInfo("mcp resource", { clientName, uri, mime: part.mime })
            const pieces: Draft<SessionV1.Part>[] = [
              {
                messageID: info.id,
                sessionID: input.sessionID,
                type: "text",
                synthetic: true,
                text: `Reading MCP resource: ${part.filename} (${uri})`,
              },
            ]
            const exit = yield* mcp.readResource(clientName, uri).pipe(Effect.exit)
            if (Exit.isSuccess(exit)) {
              const content = exit.value
              if (!content) throw new Error(`Resource not found: ${clientName}/${uri}`)
              const items = Array.isArray(content.contents) ? content.contents : [content.contents]
              for (const c of items) {
                if (!c || typeof c !== "object") continue
                if ("text" in c && typeof c.text === "string" && c.text) {
                  pieces.push({
                    messageID: info.id,
                    sessionID: input.sessionID,
                    type: "text",
                    synthetic: true,
                    text: c.text,
                  })
                } else if ("blob" in c && typeof c.blob === "string" && c.blob) {
                  const mime = "mimeType" in c && typeof c.mimeType === "string" ? c.mimeType : part.mime
                  const filename = "uri" in c && typeof c.uri === "string" ? c.uri : part.filename
                  const size = mcpResourceBase64Size(c.blob)
                  if (!SUPPORTED_MCP_RESOURCE_ATTACHMENT_MIMES.has(mime)) {
                    pieces.push({
                      messageID: info.id,
                      sessionID: input.sessionID,
                      type: "text",
                      synthetic: true,
                      text: `[Binary MCP resource omitted: ${filename ?? uri} (${mime}, ${formatMcpResourceBytes(size)}) is not a supported attachment type]`,
                    })
                    continue
                  }
                  if (size > MAX_MCP_RESOURCE_BLOB_BYTES) {
                    pieces.push({
                      messageID: info.id,
                      sessionID: input.sessionID,
                      type: "text",
                      synthetic: true,
                      text: `[Binary MCP resource omitted: ${filename ?? uri} (${mime}, ${formatMcpResourceBytes(size)}) exceeds ${formatMcpResourceBytes(MAX_MCP_RESOURCE_BLOB_BYTES)}]`,
                    })
                    continue
                  }
                  pieces.push({
                    messageID: info.id,
                    sessionID: input.sessionID,
                    type: "text",
                    synthetic: true,
                    text: `[Binary MCP resource attached: ${filename ?? uri} (${mime})]`,
                  })
                  pieces.push({
                    messageID: info.id,
                    sessionID: input.sessionID,
                    type: "file",
                    mime,
                    filename,
                    url: `data:${mime};base64,${c.blob}`,
                  })
                }
              }
            } else {
              const error = Cause.squash(exit.cause)
              yield* Effect.logError("failed to read MCP resource", { error, clientName, uri })
              const message = error instanceof Error ? error.message : String(error)
              pieces.push({
                messageID: info.id,
                sessionID: input.sessionID,
                type: "text",
                synthetic: true,
                text: `Failed to read MCP resource ${part.filename}: ${message}`,
              })
            }
            return pieces
          }
          const url = new URL(part.url)
          switch (url.protocol) {
            case "data:":
              if (part.mime === "text/plain") {
                return [
                  {
                    messageID: info.id,
                    sessionID: input.sessionID,
                    type: "text",
                    synthetic: true,
                    text: `Called the Read tool with the following input: ${JSON.stringify({ filePath: part.filename })}`,
                  },
                  {
                    messageID: info.id,
                    sessionID: input.sessionID,
                    type: "text",
                    synthetic: true,
                    text: decodeDataUrl(part.url),
                  },
                  { ...part, messageID: info.id, sessionID: input.sessionID },
                ]
              }
              // Media the UI attached arrives as an inline data URL. Large audio
              // and video must be re-encoded (and split) here, exactly like a
              // file-path attachment, or the raw bytes reach the gateway and it
              // rejects the oversized body before the model ever hears anything.
              if (part.mime.startsWith("audio/") || part.mime.startsWith("video/")) {
                const comma = part.url.indexOf(",")
                const head = comma === -1 ? "" : part.url.slice(0, comma)
                const raw =
                  head.includes(";base64") && comma !== -1
                    ? Buffer.from(part.url.slice(comma + 1), "base64")
                    : Buffer.from(decodeDataUrl(part.url))
                if (raw.byteLength > MAX_INLINE_MEDIA_DECODED_BYTES) {
                  // normalizeMedia re-encodes by reading the source from disk, so
                  // spill the inline bytes to a temp file first. Passing the
                  // filename (as before) made ffmpeg fail on a nonexistent path
                  // and silently fall back to the oversized original.
                  const scratchDir = fs.mkdtempSync(path.join(os.tmpdir(), "zyraxon-inline-"))
                  const scratch = path.join(scratchDir, part.filename ?? "attachment")
                  fs.writeFileSync(scratch, raw)
                  const normalized = yield* normalizeMedia(scratch, part.mime, raw).pipe(
                    Effect.ensuring(
                      Effect.sync(() => {
                        try {
                          fs.rmSync(scratchDir, { recursive: true, force: true })
                        } catch {}
                      }),
                    ),
                  )
                  const base = {
                    id: part.id,
                    messageID: info.id,
                    sessionID: input.sessionID,
                    source: part.source,
                  }
                  const expanded = mediaFileParts(normalized, base, part.mime, part.filename).flatMap((x) => x.parts)
                  if (normalized.length > 1 || normalized[0]?.action !== "unchanged") {
                    yield* Effect.logInfo("media normalized for inline upload", {
                      filename: part.filename,
                      mime: part.mime,
                      parts: normalized.length,
                      action: normalized[0]?.action,
                      sourceBytes: raw.byteLength,
                    })
                  }
                  return expanded
                }
              }
              break
            case "file:": {
              yield* Effect.logInfo("file", { mime: part.mime })
              const filepath = fileURLToPath(part.url)
              const mime = (yield* fsys.isDir(filepath)) ? "application/x-directory" : part.mime

              const { read } = yield* registry.named()
              const execRead = (args: Parameters<typeof read.execute>[0], extra?: Tool.Context["extra"]) => {
                const controller = new AbortController()
                return read
                  .execute(args, {
                    sessionID: input.sessionID,
                    abort: controller.signal,
                    agent: input.agent!,
                    messageID: info.id,
                    extra: { bypassCwdCheck: true, ...extra },
                    messages: [],
                    metadata: () => Effect.void,
                    ask: () => Effect.void,
                  })
                  .pipe(Effect.onInterrupt(() => Effect.sync(() => controller.abort())))
              }

              if (mime === "text/plain") {
                let offset: number | undefined
                let limit: number | undefined
                const range = { start: url.searchParams.get("start"), end: url.searchParams.get("end") }
                if (range.start != null) {
                  const filePathURI = part.url.split("?")[0]
                  let start = parseInt(range.start)
                  let end = range.end ? parseInt(range.end) : undefined
                  if (start === end) {
                    const symbols = yield* lsp.documentSymbol(filePathURI).pipe(Effect.catch(() => Effect.succeed([])))
                    for (const symbol of symbols) {
                      let r: LSP.Range | undefined
                      if ("range" in symbol) r = symbol.range
                      else if ("location" in symbol) r = symbol.location.range
                      if (r?.start?.line && r?.start?.line === start) {
                        start = r.start.line
                        end = r?.end?.line ?? start
                        break
                      }
                    }
                  }
                  offset = Math.max(start, 1)
                  if (end) limit = end - (offset - 1)
                }
                const args = { filePath: filepath, offset, limit }
                const pieces: Draft<SessionV1.Part>[] = [
                  {
                    messageID: info.id,
                    sessionID: input.sessionID,
                    type: "text",
                    synthetic: true,
                    text: `Called the Read tool with the following input: ${JSON.stringify(args)}`,
                  },
                ]
                const exit = yield* provider.getModel(info.model.providerID, info.model.modelID).pipe(
                  Effect.flatMap((mdl) => execRead(args, { model: mdl })),
                  Effect.exit,
                )
                if (Exit.isSuccess(exit)) {
                  const result = exit.value
                  pieces.push({
                    messageID: info.id,
                    sessionID: input.sessionID,
                    type: "text",
                    synthetic: true,
                    text: result.output,
                  })
                  if (result.attachments?.length) {
                    pieces.push(
                      ...result.attachments.map((a) => ({
                        ...a,
                        synthetic: true,
                        filename: a.filename ?? part.filename,
                        messageID: info.id,
                        sessionID: input.sessionID,
                      })),
                    )
                  } else {
                    pieces.push({ ...part, mime, messageID: info.id, sessionID: input.sessionID })
                  }
                } else {
                  const error = Cause.squash(exit.cause)
                  yield* Effect.logError("failed to read file", { error, filepath })
                  const message = error instanceof Error ? error.message : String(error)
                  yield* events.publish(Session.Event.Error, {
                    sessionID: input.sessionID,
                    error: new NamedError.Unknown({ message }).toObject(),
                  })
                  pieces.push({
                    messageID: info.id,
                    sessionID: input.sessionID,
                    type: "text",
                    synthetic: true,
                    text: `Read tool failed to read ${filepath} with the following error: ${message}`,
                  })
                }
                return pieces
              }

              if (mime === "application/x-directory") {
                const args = { filePath: filepath }
                const exit = yield* execRead(args).pipe(Effect.exit)
                if (Exit.isFailure(exit)) {
                  const error = Cause.squash(exit.cause)
                  yield* Effect.logError("failed to read directory", { error, filepath })
                  const message = error instanceof Error ? error.message : String(error)
                  yield* events.publish(Session.Event.Error, {
                    sessionID: input.sessionID,
                    error: new NamedError.Unknown({ message }).toObject(),
                  })
                  return [
                    {
                      messageID: info.id,
                      sessionID: input.sessionID,
                      type: "text",
                      synthetic: true,
                      text: `Read tool failed to read ${filepath} with the following error: ${message}`,
                    },
                  ]
                }
                return [
                  {
                    messageID: info.id,
                    sessionID: input.sessionID,
                    type: "text",
                    synthetic: true,
                    text: `Called the Read tool with the following input: ${JSON.stringify(args)}`,
                  },
                  {
                    messageID: info.id,
                    sessionID: input.sessionID,
                    type: "text",
                    synthetic: true,
                    text: exit.value.output,
                  },
                  { ...part, mime, messageID: info.id, sessionID: input.sessionID },
                ]
              }

              const rawMedia = Buffer.from(yield* fsys.readFile(filepath).pipe(Effect.catch(Effect.die)))
              const normalized = yield* normalizeMedia(filepath, mime, rawMedia)
              if (normalized.length > 1 || normalized[0]?.action !== "unchanged") {
                yield* Effect.logInfo("media normalized for inline upload", {
                  filepath,
                  mime,
                  parts: normalized.length,
                  action: normalized[0]?.action,
                  outputMime: normalized[0]?.mime,
                  sourceBytes: rawMedia.byteLength,
                  sourceSeconds: normalized[0]?.sourceSeconds,
                  sampledFrames: normalized[0]?.sampledFrames,
                })
              }
              const fileBase = {
                id: part.id,
                messageID: info.id,
                sessionID: input.sessionID,
                source: part.source,
              }
              return [
                {
                  messageID: info.id,
                  sessionID: input.sessionID,
                  type: "text",
                  synthetic: true,
                  text: `Called the Read tool with the following input: {"filePath":"${filepath}"}`,
                },
                ...mediaFileParts(normalized, fileBase, mime, part.filename).flatMap((x) => x.parts),
              ]
            }
          }
        }

        if (part.type === "agent") {
          const perm = Permission.evaluate("task", part.name, ag.permission)
          const hint = perm.action === "deny" ? " . Invoked by user; guaranteed to exist." : ""
          return [
            { ...part, messageID: info.id, sessionID: input.sessionID },
            {
              messageID: info.id,
              sessionID: input.sessionID,
              type: "text",
              synthetic: true,
              text:
                " Use the above message and context to generate a prompt and call the task tool with subagent: " +
                part.name +
                hint,
            },
          ]
        }

        return [{ ...part, messageID: info.id, sessionID: input.sessionID }]
      })

      const resolvedParts = yield* Effect.forEach(input.parts, resolvePart, { concurrency: "unbounded" }).pipe(
        Effect.map((x) => x.flat().map(assign)),
      )

      yield* plugin.trigger(
        "chat.message",
        {
          sessionID: input.sessionID,
          agent: input.agent,
          model: input.model,
          messageID: input.messageID,
          variant: input.variant,
        },
        { message: info, parts: resolvedParts },
      )

      const parts = yield* Effect.forEach(resolvedParts, (part) =>
        part.type === "file" && part.mime.startsWith("image/")
          ? image.normalize(part).pipe(
              Effect.catchIf(
                (error) => error instanceof Image.ResizerUnavailableError,
                () => Effect.succeed(part),
              ),
            )
          : Effect.succeed(part),
      )

      const parsed = decodeMessageInfo(info, { errors: "all", propertyOrder: "original" })
      if (Exit.isFailure(parsed)) {
        yield* Effect.logError("invalid user message before save", {
          sessionID: input.sessionID,
          messageID: info.id,
          agent: info.agent,
          model: info.model,
          cause: Cause.pretty(parsed.cause),
        })
      }
      for (const [index, part] of parts.entries()) {
        const p = decodeMessagePart(part, { errors: "all", propertyOrder: "original" })
        if (Exit.isSuccess(p)) continue
        yield* Effect.logError("invalid user part before save", {
          sessionID: input.sessionID,
          messageID: info.id,
          partID: part.id,
          partType: part.type,
          index,
          cause: Cause.pretty(p.cause),
          part,
        })
      }

      yield* sessions.updateMessage(info)
      for (const part of parts) yield* sessions.updatePart(part)

      return { info, parts }
    }, Effect.scoped)

    const prompt: (input: PromptInput) => Effect.Effect<SessionV1.WithParts, Image.Error> = Effect.fn(
      "SessionPrompt.prompt",
    )(function* (input: PromptInput) {
      const _tPrompt = Date.now()
      yield* Effect.logInfo("prompt_start", { "session.id": input.sessionID })
      const session = yield* sessions.get(input.sessionID).pipe(Effect.orDie)
      yield* revert.cleanup(session)
      yield* Effect.logInfo("prompt_timing", { "session.id": input.sessionID, op: "revert.cleanup", ms: Date.now() - _tPrompt })
      const _tUserMsg = Date.now()
      const message = yield* createUserMessage(input)
      yield* Effect.logInfo("prompt_timing", { "session.id": input.sessionID, op: "createUserMessage", ms: Date.now() - _tUserMsg })
      yield* sessions.touch(input.sessionID)

      const permissions: PermissionV1.Rule[] = []
      for (const [t, enabled] of Object.entries(input.tools ?? {})) {
        permissions.push({ permission: t, action: enabled ? "allow" : "deny", pattern: "*" })
      }
      if (permissions.length > 0) {
        session.permission = permissions
        yield* sessions.setPermission({ sessionID: session.id, permission: permissions })
      }

      yield* Effect.logInfo("prompt_timing", { "session.id": input.sessionID, op: "prompt_total", ms: Date.now() - _tPrompt })
      if (input.noReply === true) return message
      return yield* loop({ sessionID: input.sessionID })
    })

    const lastAssistant = Effect.fnUntraced(function* (sessionID: SessionID) {
      const match = yield* sessions.findMessage(sessionID, (m) => m.info.role !== "user").pipe(Effect.orDie)
      if (Option.isSome(match)) return match.value
      const msgs = yield* sessions.messages({ sessionID, limit: 1 }).pipe(Effect.orDie)
      if (msgs.length > 0) return msgs[0]
      throw new Error("Impossible")
    })

    const runLoop: (sessionID: SessionID) => Effect.Effect<SessionV1.WithParts> = Effect.fn("SessionPrompt.run")(
      function* (sessionID: SessionID) {
        const ctx = yield* InstanceState.context
        let structured: unknown
        let step = 0
        const session = yield* sessions.get(sessionID).pipe(Effect.orDie)
        const rateLimitedModels = new Set<string>()
        const MAX_RATE_LIMIT_RETRIES = 3
        // A single prompt must never compact the conversation more than once.
        // Without this guard, an overflow after compaction schedules another
        // compaction, which overflows again, then schedules another — an
        // unbounded summary loop that burns the whole provider budget. After the
        // first compaction this prompt either keeps running from the tail or
        // stops with a clear error; it never re-enters the summarizer.
        let compactedOnce = false

        while (true) {
          yield* status.set(sessionID, { type: "busy" })
          yield* Effect.logInfo("loop", { "session.id": sessionID, step })
          const _t0 = Date.now()

          let msgs = yield* MessageV2.filterCompactedEffect(sessionID).pipe(
            Effect.provideService(Database.Service, database),
          )
          yield* Effect.logInfo("loop_timing", { "session.id": sessionID, step, op: "filterCompactedEffect", ms: Date.now() - _t0 })

          const { user: lastUser, assistant: lastAssistant, finished: lastFinished, tasks } = MessageV2.latest(msgs)
          yield* Effect.logInfo("loop_timing", { "session.id": sessionID, step, op: "latest", ms: Date.now() - _t0 })

          if (!lastUser) throw new Error("No user message found in stream. This should never happen.")

          // Copy any standing instruction out of the message before anything
          // else happens to it. Compaction rewrites old turns into a summary,
          // so the original wording has to be kept somewhere that is not
          // history; this is that place. Keyed by message id, because the loop
          // revisits the same message on every step.
          const lastUserParts =
            msgs.findLast((message) => message.info.role === "user" && message.info.id === lastUser.id)?.parts ?? []
          yield* Effect.promise(() =>
            Directives.capture(
              lastUserParts
                .filter((part): part is SessionV1.TextPart => part.type === "text")
                .map((part) => part.text)
                .join("\n"),
              { key: lastUser.id },
            ),
          ).pipe(Effect.catchCause(() => Effect.void))

          // The session log: what was said and what every tool actually did, in
          // order, kept verbatim. Compaction rewrites history; this is the record
          // the model is pointed at instead of its own recollection of it.
          const userText = lastUserParts
            .filter((part): part is SessionV1.TextPart => part.type === "text")
            .map((part) => part.text)
            .join("\n")
          yield* Effect.promise(async () => {
            await Journal.append(sessionID, "user", userText, { key: lastUser.id })
            for (const message of msgs) {
              for (const part of message.parts) {
                if (part.type !== "tool" || part.state.status !== "completed") continue
                const input = JSON.stringify(part.state.input ?? {}).slice(0, 220)
                const output = String(part.state.output ?? "").slice(0, 220)
                await Journal.append(sessionID, "tool", `${part.tool} ${input}${output ? ` -> ${output}` : ""}`, {
                  key: part.id,
                })
              }
            }
          }).pipe(Effect.catchCause(() => Effect.void))

          const lastAssistantMsg = msgs.findLast(
            (msg) => msg.info.role === "assistant" && msg.info.id === lastAssistant?.id,
          )
          // Some providers return "stop" even when the assistant message contains
          // tool calls. Keep the loop running so tool results can be sent back to
          // the model, but ignore cleanup-marked interrupted orphans.
          const hasToolCalls =
            (lastAssistantMsg?.parts ?? []).some(
              (part) => part.type === "tool" && !part.metadata?.providerExecuted && !isOrphanedInterruptedTool(part),
            ) ?? false

          // Break if the assistant message has an error (e.g. stream error,
          // rate limit, empty response). Without this check the loop spins
          // forever because halt() sets error but not finish.
          // EXCEPTION: rate limit errors — try a different model instead of breaking
          if (lastAssistant?.error && !hasToolCalls && lastUser.id < lastAssistant.id) {
            const errMsg = JSON.stringify(lastAssistant.error).toLowerCase()
            const isRateLimit = (errMsg.includes("rate") && errMsg.includes("limit")) || errMsg.includes("429") || errMsg.includes("rate_limit") || errMsg.includes("too many requests") || errMsg.includes("resource_exhausted")
            if (isRateLimit) {
              const modelKey = `${lastUser.model.providerID}/${lastUser.model.modelID}`
              rateLimitedModels.add(modelKey)
              yield* Effect.logWarning("rate limit detected, will try different model", {
                "session.id": sessionID,
                model: modelKey,
              })
              // Delete the error message so loop can continue with fallback model
              yield* sessions.removeMessage({ sessionID, messageID: lastAssistant.id })
              continue
            }
            yield* Effect.logInfo("exiting loop due to assistant error", {
              "session.id": sessionID,
              messageID: lastAssistant.id,
              error: lastAssistant.error,
            })
            break
          }

          if (
            lastAssistant?.finish &&
            !["tool-calls"].includes(lastAssistant.finish) &&
            !hasToolCalls &&
            lastUser.id < lastAssistant.id
          ) {
            const orphan = (lastAssistantMsg?.parts ?? []).find(
              (part): part is SessionV1.ToolPart => part.type === "tool" && isOrphanedInterruptedTool(part),
            )
            if (orphan) {
              yield* Effect.logWarning("loop exit with orphaned interrupted tool", {
                "session.id": sessionID,
                messageID: lastAssistant.id,
                tool: orphan.tool,
                callID: orphan.callID,
              })
            }
            yield* Effect.logInfo("exiting loop", { "session.id": sessionID })
            break
          }

          step++

          // Check if current model is rate-limited, fallback to a non-rate-limited model
          const currentModelKey = `${lastUser.model.providerID}/${lastUser.model.modelID}`
          let modelProviderID = lastUser.model.providerID
          let modelModelID = lastUser.model.modelID
          if (rateLimitedModels.has(currentModelKey)) {
            // Try default model first
            const defaultModel = yield* provider.defaultModel().pipe(Effect.orDie)
            const defaultKey = `${defaultModel.providerID}/${defaultModel.modelID}`
            if (!rateLimitedModels.has(defaultKey)) {
              modelProviderID = defaultModel.providerID
              modelModelID = defaultModel.modelID
            } else {
              // Default is also rate-limited — find any non-rate-limited model
              const allProviders = yield* provider.list().pipe(Effect.orDie)
              let found = false
              for (const [, prov] of Object.entries(allProviders)) {
                for (const [mid, m] of Object.entries(prov.models)) {
                  const mk = `${prov.id}/${mid}`
                  if (!rateLimitedModels.has(mk) && m.status === "active") {
                    modelProviderID = prov.id
                    modelModelID = ModelV2.ID.make(mid)
                    found = true
                    break
                  }
                }
                if (found) break
              }
              if (!found) {
                yield* Effect.logError("no non-rate-limited models available", {
                  "session.id": sessionID,
                  rateLimitedModels: [...rateLimitedModels].join(","),
                })
              }
            }
            yield* Effect.logWarning("using fallback model due to rate limit", {
              "session.id": sessionID,
              original: currentModelKey,
              fallback: `${modelProviderID}/${modelModelID}`,
            })
          }

          const _tModel = Date.now()
          const model = yield* getModel(modelProviderID, modelModelID, sessionID).pipe(
            Effect.timeout(8_000),
            Effect.catchTag("TimeoutError", () =>
              Effect.gen(function* () {
                yield* Effect.logWarning("getModel timed out, falling back to default model", {
                  "session.id": sessionID,
                  providerID: lastUser.model.providerID,
                  modelID: lastUser.model.modelID,
                })
                return yield* defaultModelResolved()
              }),
            ),
          )
          yield* Effect.logInfo("loop_timing", { "session.id": sessionID, step, op: "getModel", ms: Date.now() - _tModel })

          const task = tasks.pop()

          if (task?.type === "subtask") {
            yield* handleSubtask({ task, model, lastUser, sessionID, session, msgs })
            continue
          }

          if (task?.type === "compaction") {
            const result = yield* compaction.process({
              messages: msgs,
              parentID: lastUser.id,
              sessionID,
              auto: task.auto,
              overflow: task.overflow,
            })
            if (result === "stop") break
            continue
          }

          if (
            lastFinished &&
            lastFinished.summary !== true &&
            !compactedOnce &&
            (yield* compaction.isOverflow({ tokens: lastFinished.tokens, model }))
          ) {
            yield* compaction.create({ sessionID, agent: lastUser.agent, model: lastUser.model, auto: true })
            compactedOnce = true
            continue
          }


          const _tAgent = Date.now()
          const agent = yield* agents.get(lastUser.agent)
          yield* Effect.logInfo("loop_timing", { "session.id": sessionID, step, op: "agents.get", ms: Date.now() - _tAgent })

          if (!agent) {
            const available = (yield* agents.list()).filter((a) => !a.hidden).map((a) => a.name)
            const hint = available.length ? ` Available agents: ${available.join(", ")}` : ""
            const error = new NamedError.Unknown({ message: `Agent not found: "${lastUser.agent}".${hint}` })
            yield* events.publish(Session.Event.Error, { sessionID, error: error.toObject() })
            throw error
          }

          if (step === 1) {
            yield* title({
              session,
              modelID: lastUser.model.modelID,
              providerID: lastUser.model.providerID,
              history: msgs,
            }).pipe(Effect.ignore, Effect.forkIn(scope))
          }

          const maxSteps = agent.steps ?? Infinity
          const isLastStep = step >= maxSteps

          const _tRemind = Date.now()
          msgs = yield* SessionReminders.apply({ messages: msgs, agent, session }).pipe(
            Effect.provideService(RuntimeFlags.Service, flags),
            Effect.provideService(FSUtil.Service, fsys),
            Effect.provideService(Session.Service, sessions),
          )
          yield* Effect.logInfo("loop_timing", { "session.id": sessionID, step, op: "SessionReminders", ms: Date.now() - _tRemind })


          const msg: SessionV1.Assistant = {
            id: MessageID.ascending(),
            parentID: lastUser.id,
            role: "assistant",
            mode: agent.name,
            agent: agent.name,
            variant: lastUser.model.variant,
            path: { cwd: ctx.directory, root: ctx.worktree },
            cost: 0,
            tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
            modelID: model.id,
            providerID: model.providerID,
            time: { created: Date.now() },
            sessionID,
          }
          yield* sessions.updateMessage(msg)

          const finalizeInterruptedAssistant = Effect.gen(function* () {
            if (msg.time.completed) return
            msg.error ??= MessageV2.fromError(new DOMException("Aborted", "AbortError"), {
              providerID: msg.providerID,
              aborted: true,
            })
            msg.time.completed = Date.now()
            yield* sessions.updateMessage(msg)
          })

          const _tCreate = Date.now()
          const handle = yield* processor
            .create({
              assistantMessage: msg,
              sessionID,
              model,
            })
            .pipe(Effect.onInterrupt(() => finalizeInterruptedAssistant))
          yield* Effect.logInfo("loop_timing", { "session.id": sessionID, step, op: "processor.create", ms: Date.now() - _tCreate })

          const outcome: "break" | "continue" = yield* Effect.gen(function* () {
            const lastUserMsg = msgs.findLast((m) => m.info.role === "user")
            const bypassAgentCheck = (lastUserMsg?.parts ?? []).some((p) => p.type === "agent") ?? false
            const promptOps = yield* ops()

            const _tTools = Date.now()
            const tools = yield* SessionTools.resolve({
              agent,
              session,
              model,
              processor: handle,
              bypassAgentCheck,
              messages: msgs,
              promptOps,
            }).pipe(
              Effect.provideService(Plugin.Service, plugin),
              Effect.provideService(Permission.Service, permission),
              Effect.provideService(ToolRegistry.Service, registry),
              Effect.provideService(MCP.Service, mcp),
              Effect.provideService(Truncate.Service, truncate),
              Effect.provideService(RuntimeFlags.Service, flags),
            )
            yield* Effect.logInfo("loop_timing", { "session.id": sessionID, step, op: "SessionTools.resolve", ms: Date.now() - _tTools })

            if (lastUser.format?.type === "json_schema") {
              tools["StructuredOutput"] = createStructuredOutputTool({
                schema: lastUser.format.schema,
                onSuccess(output) {
                  structured = output
                },
              })
            }

            if (step === 1)
              yield* summary.summarize({ sessionID, messageID: lastUser.id }).pipe(Effect.ignore, Effect.forkIn(scope))

            yield* plugin.trigger("experimental.chat.messages.transform", {}, { messages: msgs })

            const _tSysPrompt = Date.now()
            const [skills, env, instructions, mcpInstructions, subscription, modelMsgs] = yield* Effect.all([
              sys.skills(agent),
              sys.environment(model),
              instruction.system().pipe(Effect.orDie),
              sys.mcp(agent, session.permission),
              sys.subscription(),
              MessageV2.toModelMessagesEffect(msgs, model),
            ])
            yield* Effect.logInfo("loop_timing", { "session.id": sessionID, step, op: "system_prompt_all", ms: Date.now() - _tSysPrompt })
            const rules = yield* Effect.promise(() => Directives.render()).pipe(Effect.catchCause(() => Effect.succeed("")))
            const sessionLog = yield* Effect.promise(() => Journal.timeline(sessionID)).pipe(
              Effect.catchCause(() => Effect.succeed("")),
            )
            const system = [
              ...env,
              subscription,
              ...instructions,
              ...(rules ? [rules] : []),
              ...(sessionLog ? [sessionLog] : []),
              ...(mcpInstructions ? [mcpInstructions] : []),
              ...(skills ? [skills] : []),
            ]

            const lastUserText = msgs
              .filter((m) => m.info.role === "user")
              .at(-1)
              ?.parts?.filter((p): p is SessionV1.TextPart => p.type === "text")
              .map((p) => p.text)
              .join("\n") ?? ""
            const _tAutoCtx = Date.now()
            const autoCtx = yield* Effect.promise(() => autoInjectContext(lastUserText, lastUser.agent, sessionID))
            yield* Effect.logInfo("loop_timing", { "session.id": sessionID, step, op: "autoInjectContext", ms: Date.now() - _tAutoCtx })
            if (autoCtx) system.push(autoCtx)

            // Connected-app events that arrived while the person was away. The durable
            // automation store is the source of truth, so an event survives a restart and
            // still reaches this turn.
            const automationCtx = yield* Effect.promise(() => pendingAutomation())
            if (automationCtx) system.push(automationCtx)

            // The rules again, short, at the very end: the tail of the context is
            // where a long turn most easily loses them, and where the model looks
            // hardest.
            const rulesTail = yield* Effect.promise(() => Directives.tail()).pipe(Effect.catchCause(() => Effect.succeed("")))
            if (rulesTail) system.push(rulesTail)

            // AUTO VISION: Inject latest daemon screenshot as image ONLY in VISION mode
            // The daemon is started ONLY when the user is in VISION mode (see Agent.Activate).
            // Non-vision modes must never inject screen frames automatically.
            let finalMessages = [...modelMsgs]
            const supportsImage = model.capabilities?.input?.image ?? false
            const isVisionMode = lastUser.agent === "vision"
            if (isVisionMode && supportsImage) {
              try {
              const { capture: daemonCap, buffer: daemonBuf } = autoScreenVision.getLatestCapture()
              if (daemonCap && daemonBuf && daemonBuf.length > 500 && daemonCap.filepath) {
                const base64 = daemonBuf.toString("base64")
                const isPng = daemonBuf[0] === 0x89 && daemonBuf[1] === 0x50
                const mimeType = isPng ? "image/png" : "image/jpeg"
                const dataUrl = `data:${mimeType};base64,${base64}`

                const lastUserMsgIndex = finalMessages.findLastIndex((m: any) => m.role === "user")
                if (lastUserMsgIndex >= 0) {
                  const lastMsg = finalMessages[lastUserMsgIndex] as any
                  if (typeof lastMsg.content === "string") {
                    lastMsg.content = [
                      { type: "text", text: lastMsg.content },
                      { type: "image", image: dataUrl, mediaType: mimeType },
                    ]
                  } else if (Array.isArray(lastMsg.content)) {
                    lastMsg.content.push({ type: "image", image: dataUrl, mediaType: mimeType })
                  }
                } else {
                  finalMessages.push({
                    role: "user",
                    content: [
                      { type: "text", text: "Screen vision attached." },
                      { type: "image", image: dataUrl, mediaType: mimeType },
                    ],
                  })
                }
                yield* Effect.logInfo("auto-vision screenshot injected", {
                  size: daemonBuf.length, mimeType,
                })
              }
            } catch (e) {
              yield* Effect.logError("auto-vision injection failed", { error: e })
            }
            } else {
              yield* Effect.logInfo("auto-vision skipped — non-vision mode or model does not support image input", {
                agent: lastUser.agent,
                model: `${model.providerID}/${model.id}`,
              })
            }

            const format = lastUser.format ?? { type: "text" as const }
            if (format.type === "json_schema") system.push(STRUCTURED_OUTPUT_SYSTEM_PROMPT)
            yield* Effect.logInfo("loop_timing", { "session.id": sessionID, step, op: "pre_stream_total", ms: Date.now() - _t0 })
            const result = yield* handle.process({
              user: lastUser,
              agent,
              permission: session.permission,
              sessionID,
              parentSessionID: session.parentID,
              system,
              messages: [
                ...finalMessages,
                ...(isLastStep ? [{ role: "assistant" as const, content: MAX_STEPS_PROMPT }] : []),
              ],
              tools,
              model,
              toolChoice: format.type === "json_schema" ? "required" : undefined,
            })

            if (structured !== undefined) {
              handle.message.structured = structured
              handle.message.finish = handle.message.finish ?? "stop"
              yield* sessions.updateMessage(handle.message)
              return "break" as const
            }

            const finished = handle.message.finish && !["tool-calls", "unknown"].includes(handle.message.finish)
            if (finished && !handle.message.error) {
              const assistantText = (yield* handle.parts)
                .filter((p): p is SessionV1.TextPart => p.type === "text")
                .map((p) => p.text)
                .join("\n")
              if (lastUserText && assistantText) {
                yield* Effect.promise(() =>
                  autoStoreConversation(lastUserText, assistantText, lastUser.agent, `${lastUser.model.providerID}/${lastUser.model.modelID}`, undefined, sessionID),
                ).pipe(Effect.catchCause(() => Effect.void))
                yield* Effect.promise(() =>
                  Journal.append(sessionID, "assistant", assistantText, { key: handle.message.id }),
                ).pipe(Effect.catchCause(() => Effect.void))
              }
              // Surface any content-filter finish (e.g. Anthropic stop_reason:
              // refusal) as an error. These turns may have produced no visible
              // output at all — previously the session went idle silently — or
              // partial text that was cut off by the provider's filter.
              if (handle.message.finish === "content-filter") {
                handle.message.error = new SessionV1.ContentFilterError({
                  message: "The response was blocked by the provider's content filter",
                }).toObject()
                yield* sessions.updateMessage(handle.message)
                yield* events.publish(Session.Event.Error, { sessionID, error: handle.message.error })
                return "break" as const
              }
              if (format.type === "json_schema") {
                handle.message.error = new SessionV1.StructuredOutputError({
                  message: "Model did not produce structured output",
                  retries: 0,
                }).toObject()
                yield* sessions.updateMessage(handle.message)
                return "break" as const
              }
            }

            if (result === "stop") {
              // Check if this is a rate limit error — if so, switch model instead of breaking
              const errObj = handle.message.error
              if (errObj) {
                const errMsg = JSON.stringify(errObj).toLowerCase()
                const isRateLimit = (errMsg.includes("rate") && errMsg.includes("limit")) || errMsg.includes("429") || errMsg.includes("rate_limit") || errMsg.includes("too many requests") || errMsg.includes("resource_exhausted")
                if (isRateLimit) {
                  const modelKey = `${lastUser.model.providerID}/${lastUser.model.modelID}`
                  rateLimitedModels.add(modelKey)
                  yield* Effect.logWarning("rate limit detected in process result, switching model", {
                    "session.id": sessionID,
                    model: modelKey,
                    rateLimitedCount: rateLimitedModels.size,
                  })
                  // Safety: if too many models are rate-limited, stop trying
                  if (rateLimitedModels.size >= MAX_RATE_LIMIT_RETRIES) {
                    yield* Effect.logError("all models rate-limited, giving up", {
                      "session.id": sessionID,
                      rateLimitedModels: [...rateLimitedModels].join(","),
                    })
                    handle.message.error = new NamedError.Unknown({
                      message: "All available models are rate-limited. Please wait a moment and try again, or switch to a different provider.",
                    }).toObject()
                    yield* sessions.updateMessage(handle.message)
                    return "break" as const
                  }
                  // Delete the error message so loop can continue with fallback model
                  yield* sessions.removeMessage({ sessionID, messageID: handle.message.id })
                  return "continue" as const
                }
              }
              return "break" as const
            }
            if (result === "compact") {
              if (compactedOnce) {
                // Overflow returned again right after compaction. Summarizing
                // once already shrank the context; a second pass would only
                // loop (the model keeps writing summaries and the provider
                // budget burns). Surface the overflow as an error instead.
                handle.message.error = new SessionV1.ContextOverflowError({
                  message: "Conversation still overflows after compaction — context exceeds the model limit. Try a different model or a fresh session.",
                }).toObject()
                handle.message.finish = "error"
                return "break" as const
              }
              yield* compaction.create({
                sessionID,
                agent: lastUser.agent,
                model: lastUser.model,
                auto: true,
                overflow: !handle.message.finish,
              })
              compactedOnce = true
            }
            return "continue" as const
          }).pipe(
            Effect.ensuring(instruction.clear(handle.message.id)),
            Effect.onInterrupt(() => finalizeInterruptedAssistant),
          )
          if (outcome === "break") break
          continue
        }

        yield* compaction.prune({ sessionID }).pipe(Effect.ignore, Effect.forkIn(scope))
        return yield* lastAssistant(sessionID)
      },
    )

    const loop: (input: LoopInput) => Effect.Effect<SessionV1.WithParts> = Effect.fn("SessionPrompt.loop")(function* (
      input: LoopInput,
    ) {
      return yield* state.ensureRunning(input.sessionID, lastAssistant(input.sessionID), runLoop(input.sessionID))
    })

    const shell: (input: ShellInput) => Effect.Effect<SessionV1.WithParts, Session.BusyError> = Effect.fn(
      "SessionPrompt.shell",
    )(function* (input: ShellInput) {
      const ready = yield* Latch.make()
      return yield* state.startShell(input.sessionID, lastAssistant(input.sessionID), shellImpl(input, ready), ready)
    })

    const command = Effect.fn("SessionPrompt.command")(function* (input: CommandInput) {
      yield* Effect.logInfo("command", {
        "session.id": input.sessionID,
        command: input.command,
        agent: input.agent,
      })
      const cmd = yield* commands.get(input.command)
      if (!cmd) {
        const available = (yield* commands.list()).map((c) => c.name)
        const hint = available.length ? ` Available commands: ${available.join(", ")}` : ""
        const error = new NamedError.Unknown({ message: `Command not found: "${input.command}".${hint}` })
        yield* events.publish(Session.Event.Error, { sessionID: input.sessionID, error: error.toObject() })
        throw error
      }
      const agentName = cmd.agent ?? input.agent

      const raw = input.arguments.match(argsRegex) ?? []
      const args = raw.map((arg) => arg.replace(quoteTrimRegex, ""))
      const templateCommand = yield* Effect.promise(async () => cmd.template)

      const placeholders = templateCommand.match(placeholderRegex) ?? []
      let last = 0
      for (const item of placeholders) {
        const value = Number(item.slice(1))
        if (value > last) last = value
      }

      const withArgs = templateCommand.replaceAll(placeholderRegex, (_, index) => {
        const position = Number(index)
        const argIndex = position - 1
        if (argIndex >= args.length) return ""
        if (position === last) return args.slice(argIndex).join(" ")
        return args[argIndex]
      })
      const usesArgumentsPlaceholder = templateCommand.includes("$ARGUMENTS")
      let template = withArgs.replaceAll("$ARGUMENTS", input.arguments)

      if (placeholders.length === 0 && !usesArgumentsPlaceholder && input.arguments.trim()) {
        template = template + "\n\n" + input.arguments
      }

      const shellMatches = ConfigMarkdown.shell(template)
      if (shellMatches.length > 0) {
        const cfg = yield* config.get()
        const sh = Shell.preferred(cfg.shell)
        const results = yield* Effect.promise(() =>
          Promise.all(
            shellMatches.map(async ([, cmd]) => (await Process.text([cmd], { shell: sh, nothrow: true })).text),
          ),
        )
        let index = 0
        template = template.replace(bashRegex, () => results[index++])
      }
      template = template.trim()

      const taskModel = yield* Effect.gen(function* () {
        if (cmd.model) return Provider.parseModel(cmd.model)
        if (cmd.agent) {
          const cmdAgent = yield* agents.get(cmd.agent)
          if (cmdAgent?.model) return cmdAgent.model
        }
        if (input.model) return Provider.parseModel(input.model)
        return yield* currentModel(input.sessionID)
      })

      yield* getModel(taskModel.providerID, taskModel.modelID, input.sessionID)

      const agent = agentName ? yield* agents.get(agentName) : yield* agents.defaultInfo()
      if (!agent) {
        const available = (yield* agents.list()).filter((a) => !a.hidden).map((a) => a.name)
        const hint = available.length ? ` Available agents: ${available.join(", ")}` : ""
        const error = new NamedError.Unknown({ message: `Agent not found: "${agentName}".${hint}` })
        yield* events.publish(Session.Event.Error, { sessionID: input.sessionID, error: error.toObject() })
        throw error
      }

      const templateParts = yield* resolvePromptParts(template)
      const inputFiles = new Set(
        input.parts?.filter((part) => new URL(part.url).protocol === "file:").map((part) => fileURLToPath(part.url)),
      )
      const uniqueTemplateParts = templateParts.filter(
        (part) => part.type !== "file" || !inputFiles.has(fileURLToPath(part.url)),
      )
      const isSubtask = (agent.mode === "subagent" && cmd.subtask !== false) || cmd.subtask === true
      const parts = isSubtask
        ? [
            {
              type: "subtask" as const,
              agent: agent.name,
              description: cmd.description ?? "",
              command: input.command,
              model: { providerID: taskModel.providerID, modelID: taskModel.modelID },
              prompt: templateParts.find((y) => y.type === "text")?.text ?? "",
            },
          ]
        : [...uniqueTemplateParts, ...(input.parts ?? [])]

      const userAgent = isSubtask ? (input.agent ?? (yield* agents.defaultInfo()).name) : agent.name
      const userModel = isSubtask
        ? input.model
          ? Provider.parseModel(input.model)
          : yield* currentModel(input.sessionID)
        : taskModel

      yield* plugin.trigger(
        "command.execute.before",
        { command: input.command, sessionID: input.sessionID, arguments: input.arguments },
        { parts },
      )

      const result = yield* prompt({
        sessionID: input.sessionID,
        messageID: input.messageID,
        model: userModel,
        agent: userAgent,
        parts,
        variant: input.variant,
      })
      yield* events.publish(Command.Event.Executed, {
        name: input.command,
        sessionID: input.sessionID,
        arguments: input.arguments,
        messageID: result.info.id,
      })
      return result
    })

    return Service.of({
      cancel,
      prompt,
      loop,
      shell,
      command,
      resolvePromptParts,
    })
  }),
)

const ModelRef = Schema.Struct({
  providerID: ProviderV2.ID,
  modelID: ModelV2.ID,
})

export const PromptInput = Schema.Struct({
  sessionID: SessionID,
  messageID: Schema.optional(MessageID),
  model: Schema.optional(ModelRef),
  agent: Schema.optional(Schema.String),
  noReply: Schema.optional(Schema.Boolean),
  tools: Schema.optional(Schema.Record(Schema.String, Schema.Boolean)).annotate({
    description:
      "@deprecated tools and permissions have been merged, you can set permissions on the session itself now",
  }),
  format: Schema.optional(SessionV1.Format),
  system: Schema.optional(Schema.String),
  variant: Schema.optional(Schema.String),
  /** Human-readable language name from the composer's picker, e.g. "Bengali". */
  replyLanguage: Schema.optional(Schema.String),
  parts: Schema.Array(
    Schema.Union([
      SessionV1.TextPartInput,
      SessionV1.FilePartInput,
      SessionV1.AgentPartInput,
      SessionV1.SubtaskPartInput,
    ]).annotate({ discriminator: "type" }),
  ),
})
export type PromptInput = Schema.Schema.Type<typeof PromptInput>

export class LoopInput extends Schema.Class<LoopInput>("SessionPrompt.LoopInput")({
  sessionID: SessionID,
}) {}

export const ShellInput = Schema.Struct({
  sessionID: SessionID,
  messageID: Schema.optional(MessageID),
  agent: Schema.String,
  model: Schema.optional(ModelRef),
  command: Schema.String,
})
export type ShellInput = Schema.Schema.Type<typeof ShellInput>

export const CommandInput = Schema.Struct({
  messageID: Schema.optional(MessageID),
  sessionID: SessionID,
  agent: Schema.optional(Schema.String),
  model: Schema.optional(Schema.String),
  arguments: Schema.String,
  command: Schema.String,
  variant: Schema.optional(Schema.String),
  // Inlined (no identifier annotation) to keep the original SDK output — the
  // PromptInput call site below references FilePartInput by ref via the
  // Schema export in message-v2.ts.
  parts: Schema.optional(
    Schema.Array(
      Schema.Union([
        Schema.Struct({
          id: Schema.optional(PartID),
          type: Schema.Literal("file"),
          mime: Schema.String,
          filename: Schema.optional(Schema.String),
          url: Schema.String,
          source: Schema.optional(SessionV1.FilePartSource),
        }),
      ]).annotate({ discriminator: "type" }),
    ),
  ),
})
export type CommandInput = Schema.Schema.Type<typeof CommandInput>

/** @internal Exported for testing */
export function createStructuredOutputTool(input: {
  schema: Record<string, any>
  onSuccess: (output: unknown) => void
}): AITool {
  // Remove $schema property if present (not needed for tool input)
  const { $schema: _, ...toolSchema } = input.schema

  return tool({
    description: STRUCTURED_OUTPUT_DESCRIPTION,
    inputSchema: jsonSchema(toolSchema as JSONSchema7),
    async execute(args) {
      // AI SDK validates args against inputSchema before calling execute()
      input.onSuccess(args)
      return {
        output: "Structured output captured successfully.",
        title: "Structured Output",
        metadata: { valid: true },
      }
    },
    toModelOutput({ output }) {
      return {
        type: "text",
        value: output.output,
      }
    },
  })
}
const bashRegex = /!`([^`]+)`/g
// Match [Image N] as single token, quoted strings, or non-space sequences
const argsRegex = /(?:\[Image\s+\d+\]|"[^"]*"|'[^']*'|[^\s"']+)/gi
const placeholderRegex = /\$(\d+)/g
const quoteTrimRegex = /^["']|["']$/g

export const node = LayerNode.make({
  service: Service,
  layer: layer,
  deps: [
    SessionStatus.node,
    Session.node,
    Agent.node,
    Provider.node,
    SessionProcessor.node,
    SessionCompaction.node,
    Plugin.node,
    Command.node,
    Config.node,
    Permission.node,
    FSUtil.node,
    MCP.node,
    LSP.node,
    ToolRegistry.node,
    Truncate.node,
    Image.node,
    CrossSpawnSpawner.node,
    Instruction.node,
    SessionRunState.node,
    SessionRevert.node,
    SessionSummary.node,
    SystemPrompt.node,
    LLM.node,
    EventV2Bridge.node,
    RuntimeFlags.node,
    Database.node,
  ],
})

export * as SessionPrompt from "./prompt"
