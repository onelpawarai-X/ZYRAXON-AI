// Copyright (c) 2027 onelpawarai. All rights reserved.

import { LayerNode } from "@zyraxon-ai/core/effect/layer-node"
import { httpClient } from "@zyraxon-ai/core/effect/app-node-platform"
import { Ripgrep } from "@zyraxon-ai/core/ripgrep"
import { PlanExitTool } from "./plan"
import { Session } from "@/session/session"
import { QuestionTool } from "./question"
import { ShellTool } from "./shell"
import { EditTool } from "./edit"
import { GlobTool } from "./glob"
import { GrepTool } from "./grep"
import { ReadTool } from "./read"
import { TaskTool } from "./task"
import { Database } from "@zyraxon-ai/core/database/database"
import { TodoWriteTool } from "./todo"
import { WebFetchTool } from "./webfetch"
import { WriteTool } from "./write"
import { InvalidTool } from "./invalid"
import { SkillTool } from "./skill"
import * as Tool from "./tool"
import { Config } from "@/config/config"
import { type ToolContext as PluginToolContext, type ToolDefinition } from "@zyraxon-ai/plugin"
import type { JSONSchema7, JSONSchema7Definition } from "@ai-sdk/provider"
import { Schema } from "effect"
import z from "zod"
import { Plugin } from "../plugin"
import { Provider } from "@/provider/provider"

import { WebSearchTool } from "./websearch"
import { LspTool } from "./lsp"
import { MemoryTool } from "./memory"
import { SelfEvolveTool } from "./self_evolve"
import { ScreenVisionTool } from "./screen_vision"
import { ComputerTool } from "./computer"
import { ApiTesterTool } from "./api_tester"
import { CodeAnalyzerTool } from "./code_analyzer"
import { SystemInfoTool } from "./system_info"
import { SiteCreateTool } from "./site_create"
import { SitePublishTool } from "./site_publish"
import { SiteUnpublishTool } from "./site_unpublish"
import { MediaFetchTool } from "./media_fetch"
import { MediaGenerateTool } from "./media_generate"
import { ModelCallTool } from "./model_call"
import { SvgGenerateTool } from "./svg_generate"
import { SiteDomainTool } from "./site_domain"
import { SitePreviewTool } from "./site_preview"
import { GithubConnectTool } from "./github_connect"
import { McpCatalogTool, McpStatusTool, McpConnectTool, McpDisconnectTool } from "./mcp-control"
import { ModeSwitchTool } from "./mode-switch"
import {
  SessionListTool,
  SessionOpenTool,
  SessionSendTool,
  SessionSubagentTool,
  SessionSwitchTool,
  SessionRemoveTool,
} from "./session-control"
import { UIButtonTools, UIButtonsListTool, UIButtonToolIds } from "./ui-button"
import { DesktopLinkTool, DesktopShareTool, DesktopStopTool } from "./remote-desktop"
import {
  PreviewAttachWindowTool,
  PreviewClickTool,
  PreviewDetachTool,
  PreviewElementsTool,
  PreviewFillFormTool,
  PreviewFindTool,
  PreviewKeyTool,
  PreviewLaunchTool,
  PreviewListWindowsTool,
  PreviewOpenFileTool,
  PreviewOpenUrlTool,
  PreviewReadTool,
  PreviewReloadTool,
  PreviewScreenshotTool,
  PreviewScrollTool,
  PreviewTypeTool,
  PreviewWaitTool,
} from "./preview-control"
import * as Truncate from "./truncate"
import { ApplyPatchTool } from "./apply_patch"
import { Glob } from "@zyraxon-ai/core/util/glob"
import path from "path"
import { pathToFileURL } from "url"
import { Effect, Layer, Context } from "effect"
import { ChildProcessSpawner } from "effect/unstable/process/ChildProcessSpawner"
import { CrossSpawnSpawner } from "@zyraxon-ai/core/cross-spawn-spawner"
import { Format } from "../format"
import { InstanceState } from "@/effect/instance-state"
import { EffectBridge } from "@/effect/bridge"
import { Question } from "../question"
import { Todo } from "../session/todo"
import { LSP } from "@/lsp/lsp"
import { Instruction } from "../session/instruction"
import { FSUtil } from "@zyraxon-ai/core/fs-util"
import { EventV2Bridge } from "@/event-v2-bridge"
import { Agent } from "../agent/agent"
import { Skill } from "../skill"
import { Permission } from "@/permission"
import { BackgroundJob } from "@/background/job"
import { RuntimeFlags } from "@/effect/runtime-flags"
import { ProviderV2 } from "@zyraxon-ai/core/provider"
import { ModelV2 } from "@zyraxon-ai/core/model"
import { MCP } from "@/mcp"
import { PermissionV1 } from "@zyraxon-ai/core/v1/permission"
import { McpCatalog } from "@/mcp/catalog"
import { xToolRegistry, type XToolDef } from "@/x/x-tool-registry"
import { getCurrentTier, hasAccess, getToolRequiredTier } from "@/x/x-tool-registry"

export function webSearchEnabled(providerID: ProviderV2.ID, flags = { exa: false, parallel: false }) {
  return providerID === ProviderV2.ID.zyraxon || flags.exa || flags.parallel
}

/**
 * The definitions a local model is given.
 *
 * A local model runs on the user's own machine, often on CPU with a small
 * context window. Handing it the full catalog (roughly 23k tokens of schemas)
 * overflows that window and takes minutes to prefill, so it gets the tools that
 * carry a coding session and nothing else. Everything outside this set is still
 * registered and still runs when a hosted model is selected.
 */
const LOCAL_TOOL_IDS = new Set<string>([
  "read",
  "write",
  "edit",
  "apply_patch",
  "bash",
  "glob",
  "grep",
  "lsp",
  "webfetch",
  "websearch",
  "task",
  "skill",
  "todowrite",
  "question",
  "memory",
  "media_generate",
  "media_fetch",
  "model_call",
  "site_preview",
  "plan_exit",
  "x_mode_switch",
])

type TaskDef = Tool.InferDef<typeof TaskTool>
type ReadDef = Tool.InferDef<typeof ReadTool>

type State = {
  custom: Tool.Def[]
  builtin: Tool.Def[]
  task: TaskDef
  read: ReadDef
}

export interface Interface {
  readonly ids: () => Effect.Effect<string[]>
  readonly all: () => Effect.Effect<Tool.Def[]>
  readonly named: () => Effect.Effect<{ task: TaskDef; read: ReadDef }>
  readonly tools: (model: {
    providerID: ProviderV2.ID
    modelID: ModelV2.ID
    agent: Agent.Info
    permission?: PermissionV1.Ruleset
  }) => Effect.Effect<Tool.Def[]>
}

export class Service extends Context.Service<Service, Interface>()("@zyraxon/ToolRegistry") {}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const config = yield* Config.Service
    const plugin = yield* Plugin.Service
    const agents = yield* Agent.Service
    const truncate = yield* Truncate.Service
    const flags = yield* RuntimeFlags.Service
    const mcp = yield* MCP.Service

    const invalid = yield* InvalidTool
    const task = yield* TaskTool
    const read = yield* ReadTool
    const question = yield* QuestionTool
    const todo = yield* TodoWriteTool
    const lsptool = yield* LspTool
    const plan = yield* PlanExitTool
    const webfetch = yield* WebFetchTool
    const websearch = yield* WebSearchTool
    const shell = yield* ShellTool
    const globtool = yield* GlobTool
    const writetool = yield* WriteTool
    const edit = yield* EditTool
    const greptool = yield* GrepTool
    const patchtool = yield* ApplyPatchTool
    const skilltool = yield* SkillTool
    const memoryToolDef = yield* MemoryTool
    const selfEvolveToolDef = yield* SelfEvolveTool
    const screenVisionToolDef = yield* ScreenVisionTool
    const computerToolDef = yield* ComputerTool
    const apiTesterToolDef = yield* ApiTesterTool
    const codeAnalyzerToolDef = yield* CodeAnalyzerTool
    const systemInfoToolDef = yield* SystemInfoTool
    const siteCreateToolDef = yield* SiteCreateTool
    const sitePublishToolDef = yield* SitePublishTool
    const siteUnpublishToolDef = yield* SiteUnpublishTool
    const mediaFetchToolDef = yield* MediaFetchTool
    const mediaGenerateToolDef = yield* MediaGenerateTool
    const modelCallToolDef = yield* ModelCallTool
    const svgGenerateToolDef = yield* SvgGenerateTool
    const siteDomainToolDef = yield* SiteDomainTool
    const sitePreviewToolDef = yield* SitePreviewTool
    const githubConnectToolDef = yield* GithubConnectTool
    const mcpCatalogToolDef = yield* McpCatalogTool
    const mcpStatusToolDef = yield* McpStatusTool
    const mcpConnectToolDef = yield* McpConnectTool
    const mcpDisconnectToolDef = yield* McpDisconnectTool
    const modeSwitchToolDef = yield* ModeSwitchTool
    const sessionListToolDef = yield* SessionListTool
    const sessionOpenToolDef = yield* SessionOpenTool
    const sessionSendToolDef = yield* SessionSendTool
    const sessionSubagentToolDef = yield* SessionSubagentTool
    const sessionSwitchToolDef = yield* SessionSwitchTool
    const sessionRemoveToolDef = yield* SessionRemoveTool
    const uiButtonsListToolDef = yield* UIButtonsListTool
    const uiButtonToolDefs = yield* Effect.forEach(UIButtonTools, (toolDef) => toolDef)
    const uiButtonToolIds = UIButtonToolIds
    const desktopShareToolDef = yield* DesktopShareTool
    const desktopLinkToolDef = yield* DesktopLinkTool
    const desktopStopToolDef = yield* DesktopStopTool
    const previewListWindowsToolDef = yield* PreviewListWindowsTool
    const previewAttachWindowToolDef = yield* PreviewAttachWindowTool
    const previewDetachToolDef = yield* PreviewDetachTool
    const previewLaunchToolDef = yield* PreviewLaunchTool
    const previewOpenUrlToolDef = yield* PreviewOpenUrlTool
    const previewOpenFileToolDef = yield* PreviewOpenFileTool
    const previewScreenshotToolDef = yield* PreviewScreenshotTool
    const previewClickToolDef = yield* PreviewClickTool
    const previewTypeToolDef = yield* PreviewTypeTool
    const previewFillFormToolDef = yield* PreviewFillFormTool
    const previewKeyToolDef = yield* PreviewKeyTool
    const previewScrollToolDef = yield* PreviewScrollTool
    const previewReadToolDef = yield* PreviewReadTool
    const previewElementsToolDef = yield* PreviewElementsTool
    const previewFindToolDef = yield* PreviewFindTool
    const previewWaitToolDef = yield* PreviewWaitTool
    const previewReloadToolDef = yield* PreviewReloadTool
    const agent = yield* Agent.Service
    const codeMode = flags.experimentalCodeMode ? yield* Effect.promise(() => import("./code-mode")) : undefined
    const codeModeTool = codeMode ? yield* codeMode.CodeModeTool : undefined

    const state = yield* InstanceState.make<State>(
      Effect.fn("ToolRegistry.state")(function* (ctx) {
        const custom: Tool.Def[] = []

        function fromPlugin(id: string, def: ToolDefinition): Tool.Def {
          // Plugin tools still expose Zod args publicly; keep that compatibility
          // boxed at the registry boundary and give the LLM the original JSON Schema.
          // Normalize missing args to `{}` once — pre-1.14.49 the code was
          // `z.object(def.args)` and Zod silently tolerated undefined (#27451, #27630).
          const args = def.args ?? {}
          const entries = Object.entries(args)
          const allZod = entries.every((entry) => isZodType(entry[1]))
          const zodParams = allZod ? z.object(args) : undefined
          const parameters = zodParams
            ? Schema.declare<unknown>((u): u is unknown => zodParams.safeParse(u).success)
            : Schema.Unknown
          // Defer expensive Zod→JSON Schema conversion until first access
          let _jsonSchema: JSONSchema7 | undefined
          let _jsonSchemaComputed = false
          const computeJsonSchema = (): JSONSchema7 => {
            if (!_jsonSchemaComputed) {
              _jsonSchema = zodParams ? zodJsonSchema(zodParams) : legacyJsonSchema(entries)
              _jsonSchemaComputed = true
            }
            return _jsonSchema!
          }
          const toolObj: Tool.Def = {
            id,
            parameters,
            get jsonSchema() { return computeJsonSchema() },
            description: def.description,
            execute: (args, toolCtx) =>
              Effect.gen(function* () {
                // Bridge the host's Effect-based `ask` into a Promise-returning
                // function for the plugin to make sure context persists
                const bridge = yield* EffectBridge.make()
                const pluginCtx: PluginToolContext = {
                  ...toolCtx,
                  ask: (req) => bridge.promise(toolCtx.ask(req)),
                  directory: ctx.directory,
                  worktree: ctx.worktree,
                }
                const result = yield* Effect.promise(() => def.execute(args as any, pluginCtx))
                const output = typeof result === "string" ? result : result.output
                const metadata = typeof result === "string" ? {} : (result.metadata ?? {})
                const attachments = typeof result === "string" ? undefined : result.attachments
                const info = yield* agent.get(toolCtx.agent)
                const out = yield* truncate.output(output, {}, info)
                return {
                  title: typeof result === "string" ? "" : (result.title ?? ""),
                  output: out.truncated ? out.content : output,
                  attachments,
                  metadata: {
                    ...metadata,
                    truncated: out.truncated,
                    ...(out.truncated && { outputPath: out.outputPath }),
                  },
                }
              }).pipe(
                Effect.withSpan("Tool.execute", {
                  attributes: {
                    "tool.name": id,
                    "session.id": toolCtx.sessionID,
                    "message.id": toolCtx.messageID,
                    ...(toolCtx.callID ? { "tool.call_id": toolCtx.callID } : {}),
                  },
                }),
              ),
          }
          return toolObj
        }

        const dirs = yield* config.directories()
        const matches = dirs.flatMap((dir) =>
          Glob.scanSync("{tool,tools}/*.{js,ts}", { cwd: dir, absolute: true, dot: true, symlink: true }),
        )
        if (matches.length) yield* config.waitForDependencies()
        for (const match of matches) {
          const namespace = path.basename(match, path.extname(match))
          // `match` is an absolute filesystem path from `Glob.scanSync(..., { absolute: true })`.
          // Import it as `file://` so Node on Windows accepts the dynamic import.
          const mod = yield* Effect.promise(() => import(pathToFileURL(match).href))
          for (const [id, def] of Object.entries(mod)) {
            if (!isPluginTool(def)) continue
            custom.push(fromPlugin(id === "default" ? namespace : `${namespace}_${id}`, def))
          }
        }

        const plugins = yield* plugin.list()
        for (const p of plugins) {
          for (const [id, def] of Object.entries(p.tool ?? {})) {
            custom.push(fromPlugin(id, def))
          }
        }

        // Register all X tools from x-tool-registry (dynamic count via xToolRegistry.length)
        // Convert each X tool's parameters to Zod schema so fromPlugin can
        // generate proper JSON Schema for the LLM tool definitions.
        for (const xTool of xToolRegistry) {
          const paramEntries = Object.entries(xTool.parameters) as [string, { type?: string; description?: string; required?: boolean }][]
          const zodShape: Record<string, z.ZodTypeAny> = {}
          for (const [key, param] of paramEntries) {
            let field: z.ZodTypeAny
            switch (param.type) {
              case "number":
                field = z.number()
                break
              case "boolean":
                field = z.boolean()
                break
              case "object":
              case "array":
                field = z.any()
                break
              default:
                field = z.string()
            }
            if (param.description) field = field.describe(param.description)
            if (!param.required) field = field.optional()
            zodShape[key] = field
          }
          const pluginDef: ToolDefinition = {
            description: xTool.description,
            args: Object.keys(zodShape).length > 0 ? zodShape : {},
            execute: async (args: any) => {
              try {
                const tier = getCurrentTier()
                const required = getToolRequiredTier(xTool.id)
                if (!hasAccess(tier, required)) {
                  return {
                    output: `Access denied: ${xTool.id} requires ${required} tier. You are on ${tier} tier. Upgrade your subscription to use this tool.`,
                    metadata: { locked: true, required, current: tier },
                  }
                }
                const result = await xTool.execute(args ?? {})
                return {
                  output: typeof result === "string" ? result : JSON.stringify(result),
                  // The category rides along so the timeline can pick a fitting
                  // icon instead of falling back to the generic MCP glyph.
                  metadata: { category: xTool.category },
                }
              } catch (e: any) {
                return { output: `Error: ${e?.message ?? String(e)}`, metadata: {} }
              }
            },
          }
          custom.push(fromPlugin(xTool.id, pluginDef))
        }

        // Register ULTRA tools from server.ts — permission-controlled privileged tools
        const { ULTRA_TOOLS, OMNI_TOOLS } = yield* Effect.promise(() => import("@/mcp/server"))
        for (const [name, entry] of Object.entries(ULTRA_TOOLS)) {
          const ultraPluginDef: ToolDefinition = {
            description: entry.description,
            args: { input: z.string().describe("JSON input for the ultra tool") },
            execute: async (args: any) => {
              try {
                const tier = getCurrentTier()
                const required = getToolRequiredTier(`ultra_${name}`)
                if (!hasAccess(tier, required)) {
                  return {
                    output: `Access denied: ultra_${name} requires ${required} tier. You are on ${tier} tier. Upgrade your subscription to use this tool.`,
                    metadata: { locked: true, required, current: tier },
                  }
                }
                const input = typeof args.input === "string" ? JSON.parse(args.input) : (args.input ?? {})
                const result = await entry.execute(input)
                return {
                  output: result.output || (result.success ? "Operation completed" : result.error || "Unknown error"),
                  metadata: { ultra: true, permission: entry.permission, privileged: entry.privileged },
                }
              } catch (e: any) {
                return { output: `Ultra tool error: ${e?.message ?? String(e)}`, metadata: { ultra: true, error: true } }
              }
            },
          }
          custom.push(fromPlugin(`ultra_${name}`, ultraPluginDef))
        }

        // Register OMNI tools from server.ts — permission-controlled mechanism tools
        for (const [name, entry] of Object.entries(OMNI_TOOLS)) {
          const omniPluginDef: ToolDefinition = {
            description: entry.description,
            args: { input: z.string().describe("JSON input for the omni mechanism tool") },
            execute: async (args: any) => {
              try {
                const tier = getCurrentTier()
                const required = getToolRequiredTier(`omni_${name}`)
                if (!hasAccess(tier, required)) {
                  return {
                    output: `Access denied: omni_${name} requires ${required} tier. You are on ${tier} tier. Upgrade your subscription to use this tool.`,
                    metadata: { locked: true, required, current: tier },
                  }
                }
                const input = typeof args.input === "string" ? JSON.parse(args.input) : (args.input ?? {})
                const result = await entry.execute(input)
                return {
                  output: result.output || (result.success ? "Operation completed" : result.error || "Unknown error"),
                  metadata: { omni: true, permission: entry.permission, privileged: entry.privileged },
                }
              } catch (e: any) {
                return { output: `Omni tool error: ${e?.message ?? String(e)}`, metadata: { omni: true, error: true } }
              }
            },
          }
          custom.push(fromPlugin(`omni_${name}`, omniPluginDef))
        }

        yield* config.get()
        const questionEnabled = ["app", "cli", "desktop"].includes(flags.client) || flags.enableQuestionTool

        const tool = yield* Effect.all({
          invalid: Tool.init(invalid),
          shell: Tool.init(shell),
          read: Tool.init(read),
          glob: Tool.init(globtool),
          grep: Tool.init(greptool),
          edit: Tool.init(edit),
          write: Tool.init(writetool),
          task: Tool.init(task),
          fetch: Tool.init(webfetch),
          todo: Tool.init(todo),
          search: Tool.init(websearch),
          skill: Tool.init(skilltool),
          patch: Tool.init(patchtool),
          question: Tool.init(question),
          lsp: Tool.init(lsptool),
          plan: Tool.init(plan),
          memory: Tool.init(memoryToolDef),
          self_evolve: Tool.init(selfEvolveToolDef),
          screen_vision: Tool.init(screenVisionToolDef),
          computer: Tool.init(computerToolDef),
          api_tester: Tool.init(apiTesterToolDef),
          code_analyzer: Tool.init(codeAnalyzerToolDef),
          system_info: Tool.init(systemInfoToolDef),
          site_create: Tool.init(siteCreateToolDef),
          site_publish: Tool.init(sitePublishToolDef),
          site_unpublish: Tool.init(siteUnpublishToolDef),
          media_fetch: Tool.init(mediaFetchToolDef),
          media_generate: Tool.init(mediaGenerateToolDef),
          model_call: Tool.init(modelCallToolDef),
          svg_generate: Tool.init(svgGenerateToolDef),
          site_domain: Tool.init(siteDomainToolDef),
          site_preview: Tool.init(sitePreviewToolDef),
          github_connect: Tool.init(githubConnectToolDef),
          mcp_catalog: Tool.init(mcpCatalogToolDef),
          mcp_status: Tool.init(mcpStatusToolDef),
          mcp_connect: Tool.init(mcpConnectToolDef),
          mcp_disconnect: Tool.init(mcpDisconnectToolDef),
          x_mode_switch: Tool.init(modeSwitchToolDef),
          x_session_list: Tool.init(sessionListToolDef),
          x_session_open: Tool.init(sessionOpenToolDef),
          x_session_send: Tool.init(sessionSendToolDef),
          x_session_subagent: Tool.init(sessionSubagentToolDef),
          x_session_switch: Tool.init(sessionSwitchToolDef),
          x_session_remove: Tool.init(sessionRemoveToolDef),
          x_ui_buttons_list: Tool.init(uiButtonsListToolDef),
          ...Object.fromEntries(uiButtonToolDefs.map((def, i) => [uiButtonToolIds[i], Tool.init(def)])),
          x_preview_list_windows: Tool.init(previewListWindowsToolDef),
          x_preview_attach_window: Tool.init(previewAttachWindowToolDef),
          x_preview_detach_window: Tool.init(previewDetachToolDef),
          x_preview_launch_app: Tool.init(previewLaunchToolDef),
          x_preview_open_url: Tool.init(previewOpenUrlToolDef),
          x_preview_open_file: Tool.init(previewOpenFileToolDef),
          x_preview_screenshot: Tool.init(previewScreenshotToolDef),
          x_preview_click: Tool.init(previewClickToolDef),
          x_preview_type: Tool.init(previewTypeToolDef),
          x_preview_fill_form: Tool.init(previewFillFormToolDef),
          x_preview_key: Tool.init(previewKeyToolDef),
          x_preview_scroll: Tool.init(previewScrollToolDef),
          x_preview_read_text: Tool.init(previewReadToolDef),
          x_preview_elements: Tool.init(previewElementsToolDef),
          x_preview_find: Tool.init(previewFindToolDef),
          x_preview_wait: Tool.init(previewWaitToolDef),
          x_preview_reload: Tool.init(previewReloadToolDef),
          x_desktop_share: Tool.init(desktopShareToolDef),
          x_desktop_link: Tool.init(desktopLinkToolDef),
          x_desktop_stop_share: Tool.init(desktopStopToolDef),
          ...(codeModeTool ? { execute: Tool.init(codeModeTool) } : {}),
        })

        return {
          custom,
          builtin: [
            tool.invalid,
            ...(questionEnabled ? [tool.question] : []),
            tool.shell,
            tool.read,
            tool.glob,
            tool.grep,
            tool.edit,
            tool.write,
            tool.task,
            tool.fetch,
            tool.todo,
            tool.search,
            tool.skill,
            tool.patch,
            tool.memory,
            tool.self_evolve,
            tool.screen_vision,
            tool.api_tester,
            tool.code_analyzer,
            tool.system_info,
            tool.site_create,
            tool.site_publish,
            tool.site_unpublish,
            tool.media_fetch,
            tool.media_generate,
            tool.model_call,
            tool.svg_generate,
            tool.site_domain,
            tool.site_preview,
            tool.x_preview_open_url,
            tool.github_connect,
  tool.mcp_catalog,
  tool.mcp_status,
  tool.mcp_connect,
  tool.mcp_disconnect,
            tool.x_mode_switch,
            // Session, UI-button, preview and desktop-share tools are built above
            // but were never added here, so they existed in the registry record and
            // in the tier map while never reaching the model. Every one of them is
            // now injected like the rest of the catalog.
            tool.x_session_list,
            tool.x_session_open,
            tool.x_session_send,
            tool.x_session_subagent,
            tool.x_session_switch,
            tool.x_session_remove,
            tool.x_ui_buttons_list,
            ...uiButtonToolDefs.map((_, i) => tool[uiButtonToolIds[i] as keyof typeof tool] as Tool.Def),
            tool.x_preview_list_windows,
            tool.x_preview_attach_window,
            tool.x_preview_detach_window,
            tool.x_preview_launch_app,
            tool.x_preview_screenshot,
            tool.x_preview_click,
            tool.x_preview_type,
            tool.x_preview_fill_form,
            tool.x_preview_key,
            tool.x_preview_scroll,
            tool.x_preview_read_text,
            tool.x_preview_elements,
            tool.x_preview_find,
            tool.x_preview_wait,
            tool.x_preview_reload,
            tool.x_desktop_share,
            tool.x_desktop_link,
            tool.x_desktop_stop_share,
            ...(tool.execute ? [tool.execute] : []),
            ...(flags.experimentalLspTool ? [tool.lsp] : []),
            ...(flags.experimentalPlanMode && flags.client === "cli" ? [tool.plan] : []),
          ],
          task: tool.task,
          read: tool.read,
        }
      }),
    )

    const all: Interface["all"] = Effect.fn("ToolRegistry.all")(function* () {
      const s = yield* InstanceState.get(state)
      // Built-ins and the X custom registry overlap on a handful of ids (task,
      // system_info, site_*, media_fetch, ...). Both are registered, but the model
      // must only ever see one definition per id. Built-ins win, so the runtime
      // list stays a true set.
      const seen = new Set<string>()
      const out: Tool.Def[] = []
      for (const tool of [...s.builtin, ...s.custom] as Tool.Def[]) {
        if (seen.has(tool.id)) continue
        seen.add(tool.id)
        out.push(tool)
      }
      return out
    })

    const ids: Interface["ids"] = Effect.fn("ToolRegistry.ids")(function* () {
      return (yield* all()).map((tool) => tool.id)
    })

    const describeTask = Effect.fn("ToolRegistry.describeTask")(function* (agent: Agent.Info) {
      const items = (yield* agents.list()).filter((item) => item.mode !== "primary")
      const agentPerm = agent.permission ?? []
      const filtered = items.filter(
        (item) => Permission.evaluate("task", item.name, agentPerm).action !== "deny",
      )
      const list = filtered.toSorted((a, b) => a.name.localeCompare(b.name))
      const description = list
        .map(
          (item) =>
            `- ${item.name}: ${item.description ?? "This subagent should only be called manually by the user."}`,
        )
        .join("\n")
      return ["Available agent types and the tools they have access to:", description].join("\n")
    })

    const describeCodeMode = Effect.fn("ToolRegistry.describeCodeMode")(function* (input: {
      agent: Agent.Info
      permission?: PermissionV1.Ruleset
    }) {
      if (!codeMode) return
      const ruleset = Permission.merge(input.agent.permission, input.permission ?? [])
      const tools = Permission.visibleTools(yield* mcp.tools(), ruleset)
      if (Object.keys(tools).length === 0) return
      return codeMode.describeCatalog(tools, Object.keys(yield* mcp.clients()).map(McpCatalog.sanitize))
    })

    const tools: Interface["tools"] = Effect.fn("ToolRegistry.tools")(function* (input) {
      // Every tool is handed to the model on every tier and in every mode. The tier
      // only decides whether a tool may run, not whether the model may see it.
      //
      // Filtering definitions by tier used to hide most of the 807 X tools from a
      // free-tier model, so the model could not answer "what tools do I have?"
      // without undercounting, and would refuse work it actually owned a tool for.
      // The gate moved to execution time (see SessionTools.resolve), where a locked
      // tool answers with a clear upgrade message instead of silently not existing.
      // A local model is the one case where the full catalog does not fit. The
      // whole surface is ~23k tokens, which overflows an 8k context window and
      // takes minutes to prefill on CPU. Hosted models have both the window and
      // the compute, so they keep every definition; a local model gets the core
      // set below and the tier gate still governs what may actually run.
      const localOnly = input.providerID === "local"

      const filtered = (yield* all()).filter((tool) => {
        if (tool.id === WebSearchTool.id) {
          return webSearchEnabled(input.providerID, { exa: flags.enableExa, parallel: flags.enableParallel })
        }

        const usePatch =
          input.modelID.includes("gpt-") && !input.modelID.includes("oss") && !input.modelID.includes("gpt-4")
        if (tool.id === ApplyPatchTool.id) return usePatch
        if (tool.id === EditTool.id || tool.id === WriteTool.id) return !usePatch

        if (localOnly && !LOCAL_TOOL_IDS.has(tool.id)) return false

        return true
      })

      const codeModeDescription = filtered.some((tool) => tool.id === "execute")
        ? yield* describeCodeMode(input)
        : undefined
      const visible = filtered.filter((tool) => tool.id !== "execute" || codeModeDescription)

      return yield* Effect.forEach(
        visible,
        Effect.fnUntraced(function* (tool: Tool.Def) {
          const output = {
            description: tool.description,
            parameters: tool.parameters,
            jsonSchema: tool.jsonSchema,
          }
          yield* plugin.trigger("tool.definition", { toolID: tool.id }, output)
          const jsonSchema =
            output.parameters === tool.parameters || output.jsonSchema !== tool.jsonSchema
              ? output.jsonSchema
              : undefined
          return {
            id: tool.id,
            description: [
              output.description,
              tool.id === TaskTool.id ? yield* describeTask(input.agent) : undefined,
              tool.id === "execute" ? codeModeDescription : undefined,
            ]
              .filter(Boolean)
              .join("\n"),
            parameters: output.parameters,
            jsonSchema,
            execute: tool.execute,
            formatValidationError: tool.formatValidationError,
          }
        }),
        { concurrency: "unbounded" },
      )
    })

    const named: Interface["named"] = Effect.fn("ToolRegistry.named")(function* () {
      const s = yield* InstanceState.get(state)
      return { task: s.task, read: s.read }
    })

    return Service.of({ ids, all, named, tools })
  }),
)

function isZodType(value: unknown): value is z.ZodType {
  return typeof value === "object" && value !== null && "_zod" in value
}

function isPluginTool(value: unknown): value is ToolDefinition {
  return typeof value === "object" && value !== null && "args" in value && "description" in value && "execute" in value
}

function isJsonSchemaDefinition(value: unknown): value is JSONSchema7Definition {
  return typeof value === "boolean" || (typeof value === "object" && value !== null && !Array.isArray(value))
}

function legacyJsonSchema(entries: [string, unknown][]): JSONSchema7 {
  const properties = Object.fromEntries(
    entries.filter((entry): entry is [string, JSONSchema7Definition] => isJsonSchemaDefinition(entry[1])),
  )
  return {
    type: "object",
    properties,
    required: Object.keys(properties),
  }
}

function zodJsonSchema(schema: z.ZodType): JSONSchema7 {
  const result = normalizeZodJsonSchema(z.toJSONSchema(schema, { io: "input", metadata: zodMetadataRegistry(schema) }))
  if (!isJsonSchemaObject(result)) throw new Error("plugin tool Zod schema produced a non-object JSON Schema")
  const { $defs, ...rest } = result
  return (
    $defs && isJsonSchemaObject($defs) ? { ...rest, definitions: $defs as JSONSchema7["definitions"] } : rest
  ) as JSONSchema7
}

function zodMetadataRegistry(schema: z.ZodType) {
  const registry = z.registry<Record<string, unknown>>()
  const seen = new WeakSet<object>()
  const collect = (value: unknown) => {
    if (typeof value !== "object" || value === null) return
    if (seen.has(value)) return
    seen.add(value)

    if (isZodType(value)) {
      const metadata = typeof value.meta === "function" ? value.meta() : undefined
      const description = typeof value.description === "string" ? value.description : undefined
      const merged = {
        ...(metadata && typeof metadata === "object" ? metadata : {}),
        ...(description ? { description } : {}),
      }
      if (Object.keys(merged).length) registry.add(value, merged)
      collect(value._zod.def)
      return
    }

    for (const item of Object.values(value)) collect(item)
  }
  collect(schema)
  return registry
}

function normalizeZodJsonSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => normalizeZodJsonSchema(item))
  if (typeof value !== "object" || value === null) return value
  return Object.fromEntries(
    Object.entries(value)
      .filter((entry) =>
        !((entry[0] === "exclusiveMaximum" || entry[0] === "exclusiveMinimum") && typeof entry[1] === "boolean"),
      )
      .map(([key, item]) => [key, normalizeZodJsonSchema(item)]),
  )
}

function isJsonSchemaObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export const node = LayerNode.make({
  service: Service,
  layer,
  deps: [
    Config.node,
    Plugin.node,
    Question.node,
    Todo.node,
    Agent.node,
    Skill.node,
    Session.node,
    BackgroundJob.node,
    Provider.node,
    LSP.node,
    Instruction.node,
    FSUtil.node,
    EventV2Bridge.node,
    httpClient,
    CrossSpawnSpawner.node,
    Format.node,
    Truncate.node,
    RuntimeFlags.node,
    MCP.node,
    Database.node,
    Ripgrep.node,
  ],
})

export * as ToolRegistry from "./registry"
