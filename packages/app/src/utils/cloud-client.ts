// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * The renderer's path to the ZYRAXON website gateway.
 *
 * `https://zyraxonai.lovable.app/api/oh/v1` is the only contract the desktop
 * app uses: a `zyx_live_…` token minted in the website dashboard, the
 * conversations that account owns, their events, and the message endpoint. It
 * is reached directly because the gateway answers CORS with `*`.
 */

export const CLOUD_BASE = "https://zyraxonai.lovable.app/api/oh/v1"
export const CLOUD_APP_URL = "https://zyraxonai.lovable.app"
export const CLOUD_DASHBOARD_URL = "https://zyraxonai.lovable.app/dashboard"
export const TOKEN_STORAGE_KEY = "zyraxon.cloud.key"

export interface CloudConversation {
  readonly id: string
  readonly title: string
  readonly status: string
  readonly model: string
  readonly createdAt: string
  readonly updatedAt: string
}

export interface CloudEvent {
  readonly id: string
  readonly timestamp: string
  readonly type: string
  readonly role?: string
  readonly text: string
  /** The agent's reasoning for this event, when the cloud sends one. */
  readonly reasoning?: string
  readonly tool?: string
  readonly args?: Record<string, unknown>
  readonly callId?: string
  /** A tool's result, on the observation event that follows the call. */
  readonly output?: string
  readonly status?: string
  readonly code?: string
  readonly detail?: string
}

/** A cloud refusal with the HTTP status kept, so the UI can translate it. */
export class CloudError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
    this.name = "CloudError"
  }
}

const readJson = async (response: Response): Promise<unknown> => {
  try {
    return (await response.json()) as unknown
  } catch {
    return undefined
  }
}

const detail = (body: unknown, status: number) => {
  if (body && typeof body === "object") {
    const error = (body as { error?: unknown }).error
    if (error && typeof error === "object") {
      const message = (error as { message?: unknown }).message
      if (typeof message === "string" && message) return message
    }
    const message = (body as { message?: unknown }).message
    if (typeof message === "string" && message) return message
  }
  return `The cloud answered ${status}.`
}

const request = async (path: string, key: string, init?: RequestInit): Promise<unknown> => {
  if (!key) throw new CloudError("A cloud token is required.", 401)
  const response = await fetch(`${CLOUD_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${key}`,
      Accept: "application/json",
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  }).catch((cause) => {
    throw new CloudError(`The cloud could not be reached: ${cause instanceof Error ? cause.message : String(cause)}`, 0)
  })
  const body = await readJson(response)
  if (!response.ok) throw new CloudError(detail(body, response.status), response.status)
  return body
}

const rows = (data: unknown): Record<string, unknown>[] => {
  const items = (data as { items?: unknown } | undefined)?.items
  return Array.isArray(items) ? items.filter((row): row is Record<string, unknown> => !!row && typeof row === "object") : []
}

const text = (row: Record<string, unknown>, key: string) => (typeof row[key] === "string" ? (row[key] as string) : "")

const conversationFrom = (row: Record<string, unknown>): CloudConversation => ({
  id: text(row, "id"),
  title: text(row, "title"),
  status: text(row, "status"),
  model: text(row, "model"),
  createdAt: text(row, "created_at"),
  updatedAt: text(row, "updated_at"),
})

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {}

/** A `content` field, whether it is a string or a list of typed parts. */
const contentText = (value: unknown): string => {
  if (typeof value === "string") return value
  if (Array.isArray(value)) {
    return value
      .map((part) => {
        if (typeof part === "string") return part
        return text(record(part), "text")
      })
      .join("")
  }
  return text(record(value), "text")
}

const argsFrom = (value: unknown): Record<string, unknown> => {
  const direct = record(value)
  if (Object.keys(direct).length) return direct
  if (typeof value !== "string" || !value.trim()) return {}
  try {
    return record(JSON.parse(value) as unknown)
  } catch {
    return {}
  }
}

/**
 * The gateway answers either the agent server's own event shapes or the
 * simplified rows the conversation list uses. Both are read here so a
 * conversation renders the same whichever surface produced it.
 */
const eventFrom = (row: Record<string, unknown>): CloudEvent => {
  const message = record(row.llm_message)
  const call = record(row.tool_call)
  const kind = text(row, "kind")
  const action = record(row.action)
  const { kind: _kind, ...actionArgs } = action
  // The call's own arguments win; the typed `action` block is what an agent-server
  // event carries when the call text was not kept.
  const args = Object.keys(argsFrom(call.arguments)).length ? argsFrom(call.arguments) : actionArgs
  const output = contentText(row.observation) || text(record(row.observation), "output")
  return {
    id: text(row, "id"),
    timestamp: text(row, "timestamp") || text(row, "created_at") || text(row, "time"),
    type: kind || text(row, "type"),
    role: text(row, "role") || text(message, "role") || undefined,
    text:
      text(row, "text") ||
      contentText(row.content) ||
      contentText(message.content) ||
      contentText(row.thought),
    reasoning:
      text(row, "reasoning_content") ||
      text(row, "reasoning") ||
      text(row, "thinking") ||
      text(message, "reasoning_content") ||
      text(message, "reasoning") ||
      undefined,
    tool: text(row, "tool") || text(row, "tool_name") || text(call, "name") || undefined,
    args: Object.keys(args).length ? args : undefined,
    callId: text(call, "id") || undefined,
    output: text(row, "output") || output || undefined,
    status: text(row, "status") || text(row, "value") || undefined,
    code: text(row, "code") || undefined,
    detail: text(row, "detail") || undefined,
  }
}

const OWNED_KEY = "zyraxon.cloud.owned"

/**
 * Only conversations this install created are shown. An account can hold older
 * cloud conversations, and those were not started from here, so the app keeps
 * its own list of what it owns instead of presenting the whole account.
 */
export function ownedConversations(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(OWNED_KEY) ?? "[]") as unknown
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : []
  } catch {
    return []
  }
}

export function rememberConversation(id: string) {
  if (!id) return
  try {
    const known = ownedConversations()
    if (known.includes(id)) return
    localStorage.setItem(OWNED_KEY, JSON.stringify([...known, id]))
  } catch {
    return
  }
}

export function forgetConversation(id: string) {
  try {
    localStorage.setItem(OWNED_KEY, JSON.stringify(ownedConversations().filter((item) => item !== id)))
  } catch {
    return
  }
}

export const readToken = () => {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY) || ""
  } catch {
    return ""
  }
}

export const writeToken = (key: string) => {
  try {
    if (key) localStorage.setItem(TOKEN_STORAGE_KEY, key)
    else localStorage.removeItem(TOKEN_STORAGE_KEY)
  } catch {
    // A window with storage disabled still works for this turn.
  }
}

export async function listConversations(key: string): Promise<CloudConversation[]> {
  const body = await request("/conversations", key)
  return rows(body)
    .map(conversationFrom)
    .filter((conversation) => conversation.id)
}

export async function getConversation(key: string, id: string): Promise<CloudConversation | undefined> {
  const body = await request(`/conversations/${encodeURIComponent(id)}`, key)
  const row = (body as { conversation?: unknown } | undefined)?.conversation
  if (!row || typeof row !== "object") return undefined
  const conversation = conversationFrom(row as Record<string, unknown>)
  return conversation.id ? conversation : undefined
}

export async function createConversation(
  key: string,
  input?: {
    title?: string
    model?: string
    repository?: string
    branch?: string
    wait_seconds?: number
    system_message_suffix?: string
  },
): Promise<CloudConversation> {
  const body = await request("/conversations", key, {
    method: "POST",
    body: JSON.stringify(input ?? {}),
  })
  const row = (body as { conversation?: unknown } | undefined)?.conversation
  const data = row && typeof row === "object" ? row : body
  if (!data || typeof data !== "object") throw new CloudError("The cloud did not return a conversation.", 500)
  const conversation = conversationFrom(data as Record<string, unknown>)
  if (!conversation.id) throw new CloudError("The cloud did not return a conversation id.", 500)
  return conversation
}

export async function readEvents(
  key: string,
  id: string,
  options?: { after?: string; pageId?: string; limit?: number },
): Promise<{ events: CloudEvent[]; nextPageId: string; asleep: boolean }> {
  const params = new URLSearchParams({ limit: String(options?.limit ?? 100) })
  if (options?.after) params.set("after", options.after)
  if (options?.pageId) params.set("page_id", options.pageId)
  const body = await request(`/conversations/${encodeURIComponent(id)}/events?${params}`, key)
  return {
    // The gateway returns the first page newest-first so the caller sees the
    // latest turn without paging; the conversation view reads oldest-first.
    events: rows(body)
      .map(eventFrom)
      .filter((event) => event.id)
      .sort((a, b) => a.timestamp.localeCompare(b.timestamp)),
    nextPageId: typeof (body as { next_page_id?: unknown })?.next_page_id === "string" ? String((body as { next_page_id: string }).next_page_id) : "",
    asleep: (body as { asleep?: unknown })?.asleep === true,
  }
}

export async function streamEvents(
  key: string,
  id: string,
  options: { after?: string; limit?: number } | undefined,
  onEvent: (event: CloudEvent) => void,
  signal?: AbortSignal,
): Promise<boolean> {
  const params = new URLSearchParams({ limit: String(options?.limit ?? 100), stream: "1" })
  if (options?.after) params.set("after", options.after)
  const response = await fetch(`${CLOUD_BASE}/conversations/${encodeURIComponent(id)}/events?${params}`, {
    headers: { Authorization: `Bearer ${key}`, Accept: "text/event-stream" },
    cache: "no-store",
    signal,
  }).catch(() => undefined)
  if (!response?.ok || !response.body) return false
  if (!(response.headers.get("content-type") ?? "").includes("text/event-stream")) return false
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ""
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const frames = buffer.split("\n\n")
      buffer = frames.pop() ?? ""
      for (const frame of frames) {
        const data = frame
          .split("\n")
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trim())
          .join("\n")
        if (!data || data === "[DONE]") continue
        try {
          const row = JSON.parse(data) as unknown
          if (!row || typeof row !== "object") continue
          const event = eventFrom(
            (row as { event?: Record<string, unknown> }).event ?? (row as Record<string, unknown>),
          )
          if (event.id) onEvent(event)
        } catch {
          // A malformed frame must not tear down the live feed.
        }
      }
    }
  } catch {
    return false
  } finally {
    reader.releaseLock()
  }
  return true
}

export async function sendMessage(
  key: string,
  id: string,
  content: string,
  wait = false,
  mode?: string,
): Promise<void> {
  await request(`/conversations/${encodeURIComponent(id)}/messages`, key, {
    method: "POST",
    body: JSON.stringify({ text: content, wait, ...(mode ? { mode } : {}) }),
  })
}

/** Stops the turn the agent is running. The conversation itself stays open. */
export async function stopTurn(key: string, id: string): Promise<void> {
  await request(`/conversations/${encodeURIComponent(id)}/stop`, key, { method: "POST", body: "{}" })
}

/** Remove the hidden system-context lines and the selected mode's contract block. */
export function stripTurnContext(text: string): string {
  const modeBlock =
    /(?:\[system context — [^\]]*\]\n?)?<<<ZYRAXON-MODE-CONTRACT[\s\S]*?<<<END-ZYRAXON-MODE-CONTRACT>>>\n?(?:\[system context — [^\]]*\]\n?)*/
  return text.replace(modeBlock, "").replace(/^(?:\[system context — [^\]]*\]\n?)+/, "")
}

/**
 * Where a conversation's live socket is, and the key that opens it.
 *
 * The event log only holds settled events, so a turn read from it alone arrives
 * whole. The agent host streams every token on its socket; this reads the host and
 * session key the account API keeps for the conversation.
 */
export async function agentAccess(key: string, id: string): Promise<{ base: string; sessionKey: string } | undefined> {
  const response = await fetch(`${CLOUD_BASE}/app-conversations?ids=${encodeURIComponent(id)}`, {
    headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
    cache: "no-store",
  }).catch(() => undefined)
  if (!response?.ok) return undefined
  const body = await readJson(response)
  const row = Array.isArray(body) ? body[0] : rows(body)[0]
  if (!row || typeof row !== "object") return undefined
  const data = row as Record<string, unknown>
  const url = text(data, "conversation_url")
  const sessionKey = text(data, "session_api_key")
  if (!url || !sessionKey) return undefined
  const base = url.includes("/api/conversations/") ? url.substring(0, url.indexOf("/api/conversations/")) : url
  return { base, sessionKey }
}

/** Opens the live socket. `onClose` fires on any end, so the caller can reconnect. */
export function openLive(
  access: { base: string; sessionKey: string },
  id: string,
  handlers: { onEvent: (event: CloudEvent) => void; onClose: () => void },
): { close(): void } | undefined {
  const base = access.base.replace(/^https:/, "wss:").replace(/^http:/, "ws:")
  const url = `${base}/sockets/events/${encodeURIComponent(id)}?session_api_key=${encodeURIComponent(access.sessionKey)}&resend_all=false`
  let socket: WebSocket
  try {
    socket = new WebSocket(url)
  } catch {
    return undefined
  }
  socket.onmessage = (message) => {
    if (typeof message.data !== "string") return
    try {
      const row = JSON.parse(message.data) as unknown
      if (!row || typeof row !== "object") return
      const data = row as Record<string, unknown>
      let event = eventFrom(data)
      if (data.kind === "ConversationStateUpdateEvent") {
        // Only the execution status matters to the page; the rest is agent bookkeeping.
        if (data.key !== "execution_status") return
        event = { ...event, type: "status", status: String(data.value ?? "") }
      }
      if (!event.timestamp) event = { ...event, timestamp: new Date().toISOString() }
      if (event.id) handlers.onEvent(event)
    } catch {
      // A malformed frame must not tear down the live feed.
    }
  }
  socket.onclose = () => handlers.onClose()
  socket.onerror = () => handlers.onClose()
  return {
    close() {
      try {
        socket.close()
      } catch {
        return
      }
    },
  }
}
