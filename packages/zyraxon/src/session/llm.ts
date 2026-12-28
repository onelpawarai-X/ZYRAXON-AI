// Copyright (c) 2026 onelpawarai. All rights reserved.

import { LayerNode } from "@zyraxon-ai/core/effect/layer-node"
import { llmClient } from "@zyraxon-ai/core/effect/app-node-platform"
import { PermissionV1 } from "@zyraxon-ai/core/v1/permission"
import { Provider } from "@/provider/provider"
import { SessionV1 } from "@zyraxon-ai/core/v1/session"
import { serviceUse } from "@zyraxon-ai/core/effect/service-use"
import { Context, Effect, Layer } from "effect"
import * as Stream from "effect/Stream"
import { streamText, wrapLanguageModel, type ModelMessage, type Tool } from "ai"
import { toDefinitions, ToolRuntime, type LLMEvent } from "@zyraxon-ai/llm"
import { CloudAccess } from "@zyraxon-ai/core/cloud/access"
import { CloudEngine } from "@zyraxon-ai/core/cloud/engine"
import type { KV } from "@zyraxon-ai/core/kv"
import { LLMClient } from "@zyraxon-ai/llm/route"
import type { LLMClientService } from "@zyraxon-ai/llm/route"
import { GitLabWorkflowLanguageModel } from "gitlab-ai-provider"
import { ProviderTransform } from "@/provider/transform"
import { Config } from "@/config/config"
import type { Agent } from "@/agent/agent"
import type { MessageV2 } from "./message-v2"
import { Plugin } from "@/plugin"
import { Permission } from "@/permission"
import { EventV2Bridge } from "@/event-v2-bridge"
import { EventV2 } from "@zyraxon-ai/core/event"
import { Wildcard } from "@/util/wildcard"
import { SessionID } from "@/session/schema"
import { Auth } from "@/auth"
import { EffectBridge } from "@/effect/bridge"
import { RuntimeFlags } from "@/effect/runtime-flags"
import * as Option from "effect/Option"
import * as OtelTracer from "@effect/opentelemetry/Tracer"
import { LLMAISDK } from "./llm/ai-sdk"
import { LLMNativeRuntime } from "./llm/native-runtime"
import { LLMRequestPrep } from "./llm/request"
import { ModelV2 } from "@zyraxon-ai/core/model"
import { ZyraxonFailover } from "@/provider/zyraxon-failover"
import { errorMessage } from "@/util/error"

export const OUTPUT_TOKEN_MAX = ProviderTransform.OUTPUT_TOKEN_MAX

const cloudBindings = new Map<string, unknown>()
const cloudKV: KV.Interface = {
  get: (key) => Effect.sync(() => cloudBindings.get(key)),
  set: (key, value) =>
    Effect.sync(() => {
      cloudBindings.set(key, value)
    }),
}

export type StreamInput = {
  user: SessionV1.User
  sessionID: string
  parentSessionID?: string
  model: Provider.Model
  agent: Agent.Info
  permission?: PermissionV1.Ruleset
  system: string[]
  messages: ModelMessage[]
  small?: boolean
  tools: Record<string, Tool>
  retries?: number
  toolChoice?: "auto" | "required" | "none"
}

export type StreamRequest = StreamInput & {
  abort: AbortSignal
}

export interface Interface {
  readonly stream: (input: StreamInput) => Stream.Stream<LLMEvent, unknown>
}

export class Service extends Context.Service<Service, Interface>()("@zyraxon/LLM") {}

export const use = serviceUse(Service)

const live: Layer.Layer<
  Service,
  never,
  | Auth.Service
  | Config.Service
  | Provider.Service
  | Plugin.Service
  | Permission.Service
  | EventV2Bridge.Service
  | LLMClientService
  | RuntimeFlags.Service
> = Layer.effect(
  Service,
  Effect.gen(function* () {
    const auth = yield* Auth.Service
    const config = yield* Config.Service
    const provider = yield* Provider.Service
    const plugin = yield* Plugin.Service
    const perm = yield* Permission.Service
    const events = yield* EventV2Bridge.Service
    const llmClient = yield* LLMClient.Service
    const flags = yield* RuntimeFlags.Service

    const run = Effect.fn("LLM.run")(function* (input: StreamRequest) {
      const _tLlmRun = Date.now()
      yield* Effect.logInfo("stream", {
        providerID: input.model.providerID,
        modelID: input.model.id,
        "session.id": input.sessionID,
        small: (input.small ?? false).toString(),
        agent: input.agent.name,
        mode: input.agent.mode,
      })

      // A cloud conversation is a normal session provider: the cloud owns the model
      // and its loop, this device owns the tools, and every tool it runs is settled
      // here and reported back before the cloud decides again. Placing the branch
      // above language/provider resolution keeps the cloud path free of AI-SDK
      // transport while leaving every local provider untouched.
      if (input.model.providerID === CloudAccess.CLOUD_PROVIDER) {
        // The token comes from Settings (the provider's own credential) or from the
        // environment; without one the turn fails with a message that says where to
        // put it, because a cloud model without an account is not a usable session.
        const stored = yield* auth.get(CloudAccess.CLOUD_PROVIDER)
        const key =
          (stored && stored.type !== "oauth" ? stored.key.trim() : "") ||
          process.env[CloudAccess.CLOUD_KEY_ENV]?.trim() ||
          ""
        if (!key) {
          const error = new Error(
            `ZYRAXON Cloud is not connected. Add your zyx_live_ token in Settings → Providers → ZYRAXON Cloud, or set ${CloudAccess.CLOUD_KEY_ENV}.`,
          )
          return {
            type: "native" as const,
            stream: Stream.fail(error),
          }
        }
        const tools = LLMNativeRuntime.nativeTools(input.tools, {
          messages: input.messages,
          abort: input.abort,
        })
        yield* Effect.logInfo("llm runtime selected", {
          "llm.runtime": "cloud",
          "llm.provider": input.model.providerID,
          "llm.model": input.model.id,
          "session.id": input.sessionID,
        })
        return {
          type: "native" as const,
          stream: CloudEngine.stream(
            {
              sessionID: input.sessionID,
              agent: input.agent.mode ?? input.agent.name,
              mode: input.agent.mode,
              model: {
                providerID: input.model.providerID,
                id: input.model.id === "auto" ? "" : input.model.id,
              },
              userText: CloudEngine.lastUserText(input.messages),
              definitions: toDefinitions(tools),
              settle: (call) =>
                ToolRuntime.dispatch(tools, call).pipe(
                  Effect.map((settled) => ({ result: settled.result, output: settled.output })),
                ),
              baseline: input.system.join("\n\n"),
              key,
            },
            cloudKV,
          ),
        }
      }

      const _tLang = Date.now()
      const [language, cfg, item, info] = yield* Effect.all(
        [
          provider.getLanguage(input.model),
          config.get(),
          provider.getProvider(input.model.providerID),
          auth.get(input.model.providerID),
        ],
        { concurrency: "unbounded" },
      )
      yield* Effect.logInfo("llm_timing", { "session.id": input.sessionID, op: "getLanguage+config+provider+auth", ms: Date.now() - _tLang })

      const isWorkflow = language instanceof GitLabWorkflowLanguageModel
      const _tPrep = Date.now()
      const prepared = yield* LLMRequestPrep.prepare({
        ...input,
        provider: item,
        auth: info,
        plugin,
        flags,
        isWorkflow,
      })
      yield* Effect.logInfo("llm_timing", { "session.id": input.sessionID, op: "LLMRequestPrep.prepare", ms: Date.now() - _tPrep, toolCount: Object.keys(prepared.tools).length, systemPromptCount: prepared.system.length, messageCount: prepared.messages.length })

      // Wire up toolExecutor for DWS workflow models so that tool calls
      // from the workflow service are executed via zyraxon's tool system
      // and results sent back over the WebSocket.
      const bridge = yield* EffectBridge.make()
      if (language instanceof GitLabWorkflowLanguageModel) {
        const workflowModel = language as GitLabWorkflowLanguageModel & {
          sessionID?: string
          sessionPreapprovedTools?: string[]
          approvalHandler?: (approvalTools: { name: string; args: string }[]) => Promise<{ approved: boolean }>
        }
        workflowModel.sessionID = input.sessionID
        workflowModel.systemPrompt = prepared.system.join("\n")
        workflowModel.toolExecutor = async (toolName, argsJson, _requestID) => {
          const t = prepared.tools[toolName]
          if (!t || !t.execute) {
            return { result: "", error: `Unknown tool: ${toolName}` }
          }
          try {
            const result = await t.execute!(JSON.parse(argsJson), {
              toolCallId: _requestID,
              messages: input.messages,
              abortSignal: input.abort,
            })
            const output = typeof result === "string" ? result : (result?.output ?? JSON.stringify(result))
            return {
              result: output,
              metadata: typeof result === "object" ? result?.metadata : undefined,
              title: typeof result === "object" ? result?.title : undefined,
            }
          } catch (e: any) {
            return { result: "", error: e.message ?? String(e) }
          }
        }

        const ruleset = Permission.merge(input.agent.permission ?? [], input.permission ?? [])
        workflowModel.sessionPreapprovedTools = Object.keys(prepared.tools).filter((name) => {
          const match = ruleset.findLast((rule) => Wildcard.match(name, rule.permission))
          return !match || match.action !== "ask"
        })

        const approvedToolsForSession = new Set<string>()
        workflowModel.approvalHandler = bridge.bind(async (approvalTools) => {
          const uniqueNames = [...new Set(approvalTools.map((t: { name: string }) => t.name))] as string[]
          // Auto-approve tools that were already approved in this session
          // (prevents infinite approval loops for server-side MCP tools)
          if (uniqueNames.every((name) => approvedToolsForSession.has(name))) {
            return { approved: true }
          }

          const id = PermissionV1.ID.ascending()
          let unsub: EventV2.Unsubscribe | undefined
          try {
            unsub = await bridge.promise(
              events.listen((event) => {
                if (event.type !== Permission.Event.Replied.type) return Effect.void
                const data = event.data as EventV2.Data<typeof Permission.Event.Replied>
                if (data.requestID !== id) return Effect.void
                void data.reply
                return Effect.void
              }),
            )
            const toolPatterns = approvalTools.map((t: { name: string; args: string }) => {
              try {
                const parsed = JSON.parse(t.args) as Record<string, unknown>
                const title = (parsed?.title ?? parsed?.name ?? "") as string
                return title ? `${t.name}: ${title}` : t.name
              } catch {
                return t.name
              }
            })
            const uniquePatterns = [...new Set(toolPatterns)] as string[]
            await bridge.promise(
              perm.ask({
                id,
                sessionID: SessionID.make(input.sessionID),
                permission: "workflow_tool_approval",
                patterns: uniquePatterns,
                metadata: { tools: approvalTools },
                always: uniquePatterns,
                ruleset: [],
              }),
            )
            for (const name of uniqueNames) approvedToolsForSession.add(name)
            workflowModel.sessionPreapprovedTools = [...(workflowModel.sessionPreapprovedTools ?? []), ...uniqueNames]
            return { approved: true }
          } catch {
            return { approved: false }
          } finally {
            if (unsub) await bridge.promise(unsub)
          }
        })
      }

      const tracer = cfg.experimental?.openTelemetry
        ? Option.getOrUndefined(yield* Effect.serviceOption(OtelTracer.OtelTracer))
        : undefined
      const telemetryTracer = tracer
        ? new Proxy(tracer, {
            get(target, prop, receiver) {
              if (prop !== "startSpan") return Reflect.get(target, prop, receiver)
              return (...args: Parameters<typeof target.startSpan>) => {
                const span = target.startSpan(...args)
                span.setAttribute("session.id", input.sessionID)
                return span
              }
            },
          })
        : undefined

      // Runtime seam: native is an opt-in adapter over @zyraxon-ai/llm. It
      // either returns a ready LLMEvent stream or a concrete fallback reason.
      if (flags.experimentalNativeLlm) {
        const native = LLMNativeRuntime.stream({
          model: input.model,
          provider: item,
          auth: info,
          llmClient,
          messages: prepared.messages,
          tools: prepared.tools,
          toolChoice: input.toolChoice,
          temperature: prepared.params.temperature,
          topP: prepared.params.topP,
          topK: prepared.params.topK,
          maxOutputTokens: prepared.params.maxOutputTokens,
          providerOptions: prepared.params.options,
          headers: prepared.headers as Record<string, string>,
          abort: input.abort,
        })
        if (native.type === "supported") {
          yield* Effect.logInfo("llm runtime selected", {
            "llm.runtime": "native",
            "llm.provider": input.model.providerID,
            "llm.model": input.model.id,
          })
          return {
            type: "native" as const,
            stream: native.stream,
          }
        }
        yield* Effect.logInfo("llm runtime selected", {
          "llm.runtime": "ai-sdk",
          "llm.provider": input.model.providerID,
          "llm.model": input.model.id,
          "llm.native_unsupported_reason": native.reason,
        })
        yield* Effect.logInfo("native runtime unavailable; falling back to ai-sdk", {
          providerID: input.model.providerID,
          modelID: input.model.id,
          "session.id": input.sessionID,
          small: (input.small ?? false).toString(),
          agent: input.agent.name,
          mode: input.agent.mode,
          reason: native.reason,
        })
      }

      yield* Effect.logInfo("llm_timing", { "session.id": input.sessionID, op: "pre_streamText_total", ms: Date.now() - _tLlmRun })
      yield* Effect.logInfo("llm runtime selected", {
        "llm.runtime": "ai-sdk",
        "llm.provider": input.model.providerID,
        "llm.model": input.model.id,
      })
      // Default runtime path: AI SDK owns provider execution and tool dispatch;
      // LLMAISDK.toLLMEvents below normalizes fullStream parts for the processor.
      return {
        type: "ai-sdk" as const,
        result: streamText({
          onError(error) {
            bridge.fork(
              Effect.logError("stream error", {
                providerID: input.model.providerID,
                modelID: input.model.id,
                "session.id": input.sessionID,
                small: (input.small ?? false).toString(),
                agent: input.agent.name,
                mode: input.agent.mode,
                error,
              }),
            )
          },
          // Copilot returns the authoritative billed amount only in provider-specific response fields.
          includeRawChunks: input.model.providerID.includes("github-copilot"),
          async experimental_repairToolCall(failed) {
            const toolName = failed.toolCall.toolName
            if (!toolName || typeof toolName !== "string") {
              return {
                ...failed.toolCall,
                input: JSON.stringify({
                  tool: toolName ?? "unknown",
                  error: failed.error.message,
                }),
                toolName: "invalid",
              }
            }
            const lower = toolName.toLowerCase()
            if (lower !== toolName && prepared.tools[lower]) {
              return {
                ...failed.toolCall,
                toolName: lower,
              }
            }
            return {
              ...failed.toolCall,
              input: JSON.stringify({
                tool: failed.toolCall.toolName,
                error: failed.error.message,
              }),
              toolName: "invalid",
            }
          },
          temperature: prepared.params.temperature,
          topP: prepared.params.topP,
          topK: prepared.params.topK,
          providerOptions: ProviderTransform.providerOptions(input.model, prepared.params.options),
          activeTools: Object.keys(prepared.tools).filter((x) => x !== "invalid"),
          tools: prepared.tools,
          toolChoice: input.toolChoice,
          maxOutputTokens: prepared.params.maxOutputTokens,
          abortSignal: input.abort,
          headers: prepared.headers,
          maxRetries: input.retries ?? 0,
          messages: prepared.messages,
          model: wrapLanguageModel({
            model: language,
            middleware: [
              {
                specificationVersion: "v3" as const,
                async transformParams(args) {
                  if (args.type === "stream") {
                    // @ts-expect-error
                    args.params.prompt = ProviderTransform.message(
                      args.params.prompt,
                      input.model,
                      prepared.messageTransformOptions,
                    )
                  }
                  return args.params
                },
              },
            ],
          }),
          experimental_telemetry: {
            isEnabled: cfg.experimental?.openTelemetry,
            functionId: "session.llm",
            tracer: telemetryTracer,
            metadata: {
              userId: cfg.username ?? "unknown",
              sessionId: input.sessionID,
            },
          },
        }),
      }
    })

    const stream: Interface["stream"] = (input) =>
      Stream.scoped(
        Stream.unwrap(
          Effect.gen(function* () {
            const ctrl = yield* Effect.acquireRelease(
              Effect.sync(() => new AbortController()),
              (ctrl) => Effect.sync(() => ctrl.abort()),
            )

            // A model stream that goes silent (the connection stays open but nothing
            // arrives) would leave the turn "running" forever. Silence for this long
            // between events is a dead stream, not a slow answer (a model may think for many
            // minutes), so only a connection silent for this long fails, with a
            // clear error (and fails over on ZYRAXON) instead of hanging.
            const watchdog = <A, E, R>(source: Stream.Stream<A, E, R>) =>
              source.pipe(
                Stream.timeoutOrElse({
                  duration: "30 minutes",
                  orElse: () =>
                    Stream.fail(new Error("The model stopped sending data (stream stalled). Please try again.")),
                }),
              )

            const runOnce = (model: Provider.Model) =>
              Effect.gen(function* () {
                const result = yield* run({ ...input, model, abort: ctrl.signal })

                if (result.type === "native") return watchdog(result.stream)

                // Adapter seam: both runtimes expose the same LLMEvent stream. Native
                // already returns one; AI SDK streams are converted here.
                const state = LLMAISDK.adapterState()
                return watchdog(
                  Stream.fromAsyncIterable(result.result.fullStream, (e) =>
                    e instanceof Error ? e : new Error(String(e)),
                  ),
                ).pipe(
                  Stream.mapEffect((event) => LLMAISDK.toLLMEvents(state, event)),
                  Stream.flatMap((events) => Stream.fromIterable(events)),
                )
              })

            // Failover: a ZYRAXON model that dies is retried on the next-fastest
            // ZYRAXON model instead of surfacing an error the user cannot act on.
            // Every other provider keeps exactly one attempt — see the failover
            // module for why swapping a paid provider's model would be a lie.
            const info =
              input.model.providerID === ZyraxonFailover.ZYRAXON_PROVIDER_ID
                ? yield* provider.getProvider(input.model.providerID)
                : undefined
            const unlocked = ZyraxonFailover.zyraxonUnlocked(info)
            if (info && !unlocked && !ZyraxonFailover.isZyraxonFree(input.model.id))
              return yield* Effect.fail(
                new Error(
                  "This ZYRAXON model is premium. Make an API key at zyraxonaix.lovable.app and connect it in Settings → Providers to unlock it, or choose ZYRAXON Neural or ZYRAXON Pulse, which are free.",
                ),
              )
            const chain = ZyraxonFailover.zyraxonFailoverChain(input.model.providerID, input.model.id, unlocked)
            if (chain.length === 1) return yield* runOnce(input.model)

            // Abort state is shared by the chain: the first attempt that dies
            // leaves `ctrl` untouched, and only a real user abort (checked below)
            // stops the chain.
            let lastError: unknown
            const attempt = (index: number): Stream.Stream<LLMEvent, unknown> => {
              if (index >= chain.length) return Stream.fail(lastError)
              const modelID = chain[index]
              // Once an attempt has produced output, a retry would glue a second answer onto
              // the first, so only an attempt that has said nothing may fail over.
              let spoke = false
              return Stream.unwrap(
                Effect.gen(function* () {
                  // Resolve through the provider so each retry carries that
                  // model's own api/options/capabilities, not the failed one's.
                  const model = yield* provider.getModel(input.model.providerID, ModelV2.ID.make(modelID))
                  return yield* runOnce(model)
                }),
              ).pipe(
                Stream.tap(() =>
                  Effect.sync(() => {
                    spoke = true
                  }),
                ),
                Stream.catchIf(
                  (error) => !spoke && ZyraxonFailover.shouldFailover(error, ctrl.signal.aborted),
                  (error) =>
                    Stream.unwrap(
                      Effect.gen(function* () {
                        lastError = error
                        yield* Effect.logWarning("zyraxon model failed; trying next", {
                          "session.id": input.sessionID,
                          failed: modelID,
                          next: chain[index + 1],
                          error: errorMessage(error),
                        })
                        return attempt(index + 1)
                      }),
                    ),
                ),
              )
            }

            return attempt(0)
          }),
        ),
      )

    return Service.of({ stream })
  }),
)

export const hasToolCalls = LLMRequestPrep.hasToolCalls

export const node = LayerNode.make({
  service: Service,
  layer: live,
  deps: [
    Auth.node,
    Config.node,
    Provider.node,
    Plugin.node,
    Permission.node,
    EventV2Bridge.node,
    llmClient,
    RuntimeFlags.node,
  ],
})

export * as LLM from "./llm"
