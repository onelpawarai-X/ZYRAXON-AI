// Copyright (c) 2026 onelpawarai. All rights reserved.

/** GitLab Duo provider: instance-aware auth, SSE chat streaming and workflow agents. */

import type {
  FinishReason,
  LanguageModelCallOptions,
  LanguageModelGenerateResult,
  LanguageModelStreamPart,
  LanguageModelStreamResult,
  LanguageModelV3,
  ModelMessage,
  ProviderV3,
  Usage,
} from "@zyraxon-ai/own-ai"

export const GITLAB_CLOUD_URL = "https://gitlab.com"

export interface GitLabSettings {
  /** GitLab instance base URL, e.g. `https://gitlab.example.com`. */
  instanceUrl?: string
  token?: string
  /** `pat` sends a bearer token, `oauth` adds the standard OAuth headers. */
  authType?: "pat" | "oauth"
  model?: string
  instanceId?: string
  globalUserId?: string
  featureEnablementNamespaceIds?: string[]
  headers?: Record<string, string>
  fetch?: typeof fetch
  timeoutMs?: number
  /** Extra body fields merged into every Duo request. */
  extraBody?: Record<string, unknown>
}

export interface GitLabErrorBody {
  message?: string
  error?: string
  errors?: string[] | Array<{ message?: string }>
}

export class GitLabError extends Error {
  readonly status: number
  readonly body?: string
  readonly url: string
  constructor(message: string, options: { status: number; url: string; body?: string }) {
    super(message)
    this.name = "GitLabError"
    this.status = options.status
    this.url = options.url
    this.body = options.body
  }
}

/** Flattens model messages into the single prompt GitLab Duo expects. */
export function toDuoPrompt(messages: ModelMessage[]): { content: string; system: string | undefined } {
  const systemParts: string[] = []
  const conversation: string[] = []
  for (const message of messages) {
    if (message.role === "system") {
      systemParts.push(message.content)
      continue
    }
    if (message.role === "user") {
      const text =
        typeof message.content === "string"
          ? message.content
          : message.content
              .map((part) => (part.type === "text" ? part.text : `[${part.type}]`))
              .join("\n")
      conversation.push(text)
      continue
    }
    if (message.role === "assistant") {
      const text =
        typeof message.content === "string"
          ? message.content
          : message.content
              .map((part) => {
                if (part.type === "text") return part.text
                if (part.type === "tool-call") return `[tool-call ${part.toolName}]`
                return ""
              })
              .filter(Boolean)
              .join("\n")
      conversation.push(`Assistant: ${text}`)
      continue
    }
    for (const part of message.content) {
      conversation.push(`Tool ${part.toolName}: ${typeof part.output === "string" ? part.output : JSON.stringify(part.output)}`)
    }
  }
  return {
    content: conversation.join("\n\n"),
    system: systemParts.length > 0 ? systemParts.join("\n\n") : undefined,
  }
}

export interface DuoStreamEvent {
  content?: string
  errors?: string[] | Array<{ message?: string }>
  [key: string]: unknown
}

/** Parses a GitLab Duo SSE stream, yielding text deltas and surfacing errors. */
export async function* parseDuoStream(body: ReadableStream<Uint8Array>): AsyncGenerator<string, void> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ""
  const handle = (line: string): string | undefined => {
    if (!line.startsWith("data:")) return undefined
    const data = line.slice(5).trim()
    if (!data || data === "[DONE]") return undefined
    let event: DuoStreamEvent
    try {
      event = JSON.parse(data) as DuoStreamEvent
    } catch {
      return undefined
    }
    if (event.errors) {
      const messages = (Array.isArray(event.errors) ? event.errors : [event.errors]).map((entry) =>
        typeof entry === "string" ? entry : (entry.message ?? JSON.stringify(entry)),
      )
      throw new GitLabError(messages.join("; "), { status: 200, url: "stream" })
    }
    return event.content
  }
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let index = buffer.indexOf("\n")
    while (index !== -1) {
      const line = buffer.slice(0, index).trim()
      buffer = buffer.slice(index + 1)
      const content = handle(line)
      if (content) yield content
      index = buffer.indexOf("\n")
    }
  }
  const tail = handle(buffer.trim())
  if (tail) yield tail
}

export class GitLabLanguageModel implements LanguageModelV3 {
  readonly specificationVersion = "v3" as const
  readonly provider = "gitlab"

  constructor(
    readonly modelId: string,
    private readonly settings: GitLabSettings,
  ) {}

  private url(path: string): string {
    return `${(this.settings.instanceUrl ?? GITLAB_CLOUD_URL).replace(/\/$/, "")}${path}`
  }

  headers(): Record<string, string> {
    const token = this.settings.token ?? process.env.GITLAB_TOKEN
    return {
      "content-type": "application/json",
      accept: "text/event-stream",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(this.settings.instanceId ? { "x-gitlab-instance-id": this.settings.instanceId } : {}),
      ...(this.settings.globalUserId ? { "x-gitlab-global-user-id": this.settings.globalUserId } : {}),
      ...(this.settings.featureEnablementNamespaceIds
        ? { "x-gitlab-feature-enabled-by-namespace-ids": this.settings.featureEnablementNamespaceIds.join(",") }
        : {}),
      ...this.settings.headers,
    }
  }

  body(options: LanguageModelCallOptions, stream: boolean): Record<string, unknown> {
    const { content, system } = toDuoPrompt(options.prompt)
    return {
      content,
      ...(system ? { additional_context: [{ category: "system", content: system }] } : {}),
      ...(options.temperature === undefined ? {} : { temperature: options.temperature }),
      ...(options.maxOutputTokens === undefined ? {} : { max_tokens: options.maxOutputTokens }),
      model: this.modelId,
      stream,
      ...this.settings.extraBody,
    }
  }

  private async request(options: LanguageModelCallOptions, stream: boolean): Promise<Response> {
    const url = this.url("/api/v4/ai/duo_chat/completions")
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.settings.timeoutMs ?? 120_000)
    options.abortSignal?.addEventListener("abort", () => controller.abort(), { once: true })
    try {
      const response = await (this.settings.fetch ?? fetch)(url, {
        method: "POST",
        headers: this.headers(),
        body: JSON.stringify(this.body(options, stream)),
        signal: controller.signal,
      })
      if (!response.ok) {
        const text = await response.text().catch(() => "")
        let message = `GitLab Duo request failed with status ${response.status}`
        try {
          const parsed = JSON.parse(text) as GitLabErrorBody
          message = parsed.message ?? parsed.error ?? message
        } catch {
          // non-JSON error body
        }
        throw new GitLabError(message, { status: response.status, url, body: text })
      }
      return response
    } finally {
      clearTimeout(timer)
    }
  }

  async doGenerate(options: LanguageModelCallOptions): Promise<LanguageModelGenerateResult> {
    const response = await this.request(options, true)
    let text = ""
    if (response.body) for await (const delta of parseDuoStream(response.body)) text += delta
    else text = ((await response.json()) as DuoStreamEvent).content ?? ""
    return {
      content: text ? [{ type: "text", text }] : [],
      finishReason: "stop" as FinishReason,
      usage: {} as Usage,
      request: { body: this.body(options, true) },
      response: { headers: Object.fromEntries(response.headers) },
    }
  }

  async doStream(options: LanguageModelCallOptions): Promise<LanguageModelStreamResult> {
    const response = await this.request(options, true)
    const id = "duo-text-0"
    const stream = new ReadableStream<LanguageModelStreamPart>({
      async start(controller) {
        controller.enqueue({ type: "stream-start" })
        controller.enqueue({ type: "text-start", id })
        try {
          if (!response.body) {
            controller.enqueue({ type: "text-end", id })
            controller.enqueue({ type: "finish", finishReason: "stop", usage: {} })
            controller.close()
            return
          }
          for await (const delta of parseDuoStream(response.body)) {
            controller.enqueue({ type: "text-delta", id, delta })
          }
          controller.enqueue({ type: "text-end", id })
          controller.enqueue({ type: "finish", finishReason: "stop", usage: {} })
        } catch (error) {
          controller.enqueue({ type: "error", error })
        } finally {
          controller.close()
        }
      },
    })
    return { stream, request: { body: this.body(options, true) } }
  }
}

export interface GitLabWorkflow {
  id: number
  goal?: string
  status?: string
  project_id?: number
  created_at?: string
  [key: string]: unknown
}

export interface GitLabProvider extends ProviderV3 {
  readonly name: "gitlab"
  readonly settings: GitLabSettings
  chat(modelId?: string): GitLabLanguageModel
  languageModel(modelId: string): GitLabLanguageModel
  /** Creates a Duo Workflow (agent mode) run. */
  createWorkflow(input: { goal: string; projectId?: number; agentPrivileges?: number[]; [key: string]: unknown }): Promise<GitLabWorkflow>
  listWorkflows(options?: { signal?: AbortSignal }): Promise<GitLabWorkflow[]>
  sendWorkflowEvent(workflowId: number, event: Record<string, unknown>): Promise<GitLabWorkflow>
}

export function createGitLab(settings: GitLabSettings = {}): GitLabProvider {
  const model = new GitLabLanguageModel(settings.model ?? "duo-chat", settings)
  const base = () => (settings.instanceUrl ?? GITLAB_CLOUD_URL).replace(/\/$/, "")
  const call = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
    const response = await (settings.fetch ?? fetch)(`${base()}${path}`, {
      ...init,
      headers: { ...model.headers(), ...(init.headers as Record<string, string> | undefined) },
    })
    if (!response.ok) {
      const text = await response.text().catch(() => "")
      throw new GitLabError(`GitLab request ${path} failed with status ${response.status}`, {
        status: response.status,
        url: `${base()}${path}`,
        body: text,
      })
    }
    return response.json() as Promise<T>
  }

  return {
    name: "gitlab",
    settings,
    chat: (modelId) => new GitLabLanguageModel(modelId ?? settings.model ?? "duo-chat", settings),
    languageModel: (modelId) => new GitLabLanguageModel(modelId, settings),
    createWorkflow: (input) =>
      call<GitLabWorkflow>("/api/v4/ai/duo_workflows/workflows", {
        method: "POST",
        body: JSON.stringify({
          ...input,
          goal: input.goal,
          ...(input.projectId === undefined ? {} : { project_id: input.projectId }),
          ...(input.agentPrivileges ? { agent_privileges: input.agentPrivileges } : {}),
        }),
      }),
    listWorkflows: (options = {}) => call<GitLabWorkflow[]>("/api/v4/ai/duo_workflows/workflows", { signal: options.signal }),
    sendWorkflowEvent: (workflowId, event) =>
      call<GitLabWorkflow>(`/api/v4/ai/duo_workflows/workflows/${workflowId}/events`, {
        method: "POST",
        body: JSON.stringify(event),
      }),
  }
}
