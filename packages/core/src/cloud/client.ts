// Copyright (c) 2027 onelpawarai. All rights reserved.

export * as CloudClient from "./client"

import { eventFrom, parseCloudEvent, type CloudEvent } from "./events.js"
import { siteRead, siteWrite } from "../site-origins.js"

/**
 * Every call the desktop makes to the ZYRAXON cloud, and nothing else.
 *
 * The cloud is two services behind one gateway:
 *   account API   `/api/oh/v1/app-conversations` — create, send, interrupt
 *   agent server  `<conversation_url>` — the live event log and the socket
 *
 * The conversation owns its own agent host and a session key that rotates on
 * every resume, so both are read from the conversation row and never cached.
 */

/** The upstream gateway. Overridable for a local or staging run. */
export const CLOUD_BASE = process.env["ZYRAXON_CLOUD_BASE"] || "https://zyraxonaix.lovable.app/api/oh/v1"

/** How long a conversation may take to start (a cold sandbox boot). */
const START_TIMEOUT_MS = 180_000
/** How long one send may keep trying while a sandbox wakes. */
const SEND_TIMEOUT_MS = 180_000

export interface CloudConversation {
  readonly id: string
  readonly title: string
  readonly agentBase: string
  readonly sessionKey: string
  readonly llmModel: string
  readonly sandboxId: string
}

export interface CreateConversationInput {
  readonly title: string
  readonly model?: string
  /** Fixed once, when the conversation is created: the whole system contract. */
  readonly systemSuffix?: string
  /** The device tools the cloud agent may call. Fixed at creation. */
  readonly clientTools?: ReadonlyArray<{ name: string; description: string; parameters: Record<string, unknown> }>
  readonly tags?: Record<string, string>
}

export class CloudError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = "CloudError"
    this.status = status
  }
}

function rowsOf(data: unknown): Record<string, unknown>[] {
  const rows = Array.isArray(data)
    ? (data as unknown[])
    : ((data as { items?: unknown })?.items as unknown[] | undefined) ?? []
  return rows.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === "object")
}

function text(o: Record<string, unknown>, key: string, fallback = "") {
  const value = o[key]
  if (value === null || value === undefined) return fallback
  const result = String(value)
  return result === "null" ? fallback : result
}

function accountHeaders(key: string) {
  return { "Content-Type": "application/json", Authorization: `Bearer ${key}`, Accept: "application/json" }
}

function agentHeaders(conversation: CloudConversation, key: string) {
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${key}`,
    Accept: "application/json",
    "X-Session-API-Key": conversation.sessionKey,
  }
}

async function readJson(response: Response): Promise<unknown> {
  const body = await response.text()
  if (!body.trim()) return undefined
  try {
    return JSON.parse(body) as unknown
  } catch {
    return undefined
  }
}

function conversationFrom(row: Record<string, unknown>): CloudConversation {
  const url = text(row, "conversation_url")
  const agentBase = url.includes("/api/conversations/")
    ? url.substring(0, url.indexOf("/api/conversations/"))
    : url
  return {
    id: text(row, "id"),
    title: text(row, "title"),
    agentBase,
    sessionKey: text(row, "session_api_key"),
    llmModel: text(row, "llm_model"),
    sandboxId: text(row, "sandbox_id"),
  }
}

/** The gateway's answer as a cause a person can act on. */
function failure(status: number, body: unknown): CloudError {
  const row = (body ?? {}) as Record<string, unknown>
  const detail = text(row, "detail") || text(row, "error") || text(row, "message")
  if (status === 401 || status === 403)
    return new CloudError(status, detail || "The ZYRAXON cloud key was refused. Check it in Settings, then send again.")
  if (status === 409) return new CloudError(status, detail || "The conversation's workspace is asleep. It wakes on its own.")
  if (status === 429) return new CloudError(status, detail || "The cloud is rate limiting this key. Wait a moment.")
  return new CloudError(status, detail || `The ZYRAXON cloud refused the call (${status}).`)
}

/** Create one conversation and wait until the cloud names it. */
export async function createConversation(
  key: string,
  input: CreateConversationInput,
  signal?: AbortSignal,
): Promise<CloudConversation> {
  if (!key) throw new CloudError(401, "No ZYRAXON cloud key is set. Add it in Settings → ZYRAXON Cloud.")
  const payload: Record<string, unknown> = { title: input.title || "New conversation" }
  if (input.model) payload.llm_model = input.model
  if (input.systemSuffix) payload.system_message_suffix = input.systemSuffix
  if (input.clientTools?.length) payload.client_tools = input.clientTools
  if (input.tags) payload.tags = input.tags

  const created = await siteWrite(`${CLOUD_BASE}/app-conversations`, {
    method: "POST",
    headers: accountHeaders(key),
    body: JSON.stringify(payload),
    signal,
  }).catch((error) => {
    throw new CloudError(0, `The cloud did not answer: ${(error as Error)?.message ?? "network error"}`)
  })
  const task = (await readJson(created)) as Record<string, unknown> | undefined
  if (!created.ok) throw failure(created.status, task)
  const taskId = text(task ?? {}, "id")
  if (!taskId) throw new CloudError(502, "The cloud returned no start task for the conversation.")

  const started = Date.now()
  while (Date.now() - started < START_TIMEOUT_MS) {
    if (signal?.aborted) throw new CloudError(499, "The conversation was cancelled.")
    const polled = await siteRead(`${CLOUD_BASE}/app-conversations/start-tasks?ids=${encodeURIComponent(taskId)}`, {
      headers: accountHeaders(key),
      signal,
    })
      .then((response) => readJson(response))
      .catch(() => undefined)
    const first = rowsOf(polled)[0]
    if (first) {
      const conversationId = text(first, "app_conversation_id")
      if (conversationId && conversationId !== "null") {
        const conversation = await getConversation(key, conversationId, signal)
        if (conversation) return conversation
        return { id: conversationId, title: input.title, agentBase: "", sessionKey: "", llmModel: "", sandboxId: "" }
      }
      const status = text(first, "status")
      if (status === "ERROR" || status === "FAILED")
        throw new CloudError(502, text(first, "detail") || "The conversation failed to start.")
    }
    await new Promise((resolve) => setTimeout(resolve, 2000))
  }
  throw new CloudError(504, "The conversation did not start in time.")
}

/** Read one conversation's row, with the agent host and session key it carries. */
export async function getConversation(
  key: string,
  id: string,
  signal?: AbortSignal,
): Promise<CloudConversation | undefined> {
  const response = await siteRead(`${CLOUD_BASE}/app-conversations?ids=${encodeURIComponent(id)}`, {
    headers: accountHeaders(key),
    signal,
  }).catch(() => undefined)
  if (!response?.ok) return undefined
  const row = rowsOf(await readJson(response))[0]
  if (!row) return undefined
  const conversation = conversationFrom(row)
  return conversation.id ? conversation : undefined
}

/** List the account's conversations, newest first.
 *
 *  The listing route is `/conversations`: `/app-conversations` answers 422 unless
 *  it is given the ids to read, so it cannot list. Its rows carry no agent host
 *  or session key, and a send needs both, so each row is hydrated with
 *  `getConversation` and the bare listing row is kept only when that read fails.
 */
export async function listConversations(key: string, signal?: AbortSignal): Promise<CloudConversation[]> {
  const response = await siteRead(`${CLOUD_BASE}/conversations`, { headers: accountHeaders(key), signal })
  if (!response.ok) throw failure(response.status, await readJson(response))
  const listed = rowsOf(await readJson(response))
    .map((row) => {
      const conversation = conversationFrom(row)
      return conversation.llmModel ? conversation : { ...conversation, llmModel: text(row, "model") }
    })
    .filter((conversation) => conversation.id)
  const hydrated = await Promise.all(
    listed.map((conversation) => getConversation(key, conversation.id, signal).catch(() => undefined)),
  )
  return hydrated.map((conversation, index) => conversation ?? listed[index]!)
}

/** Queue one user message. A paused sandbox answers 409; wake it and retry once. */
export async function sendMessage(
  key: string,
  conversation: CloudConversation,
  content: string,
  mode?: string,
  signal?: AbortSignal,
): Promise<void> {
  const send = () =>
    siteWrite(`${CLOUD_BASE}/app-conversations/${encodeURIComponent(conversation.id)}/send-message`, {
      method: "POST",
      headers: accountHeaders(key),
      body: JSON.stringify({
        role: "user",
        content: [{ type: "text", text: content }],
        run: true,
        ...(mode ? { mode } : {}),
      }),
      signal,
    })
  let response = await send().catch((error) => {
    throw new CloudError(0, `The message did not reach the cloud: ${(error as Error)?.message ?? "network error"}`)
  })
  if (response.status !== 409) {
    if (!response.ok) throw failure(response.status, await readJson(response))
    return
  }
  const fresh = await getConversation(key, conversation.id, signal)
  if (!fresh?.sandboxId) throw failure(response.status, await readJson(response))
  await siteWrite(`${CLOUD_BASE}/sandboxes/${encodeURIComponent(fresh.sandboxId)}/resume`, {
    method: "POST",
    headers: accountHeaders(key),
    body: "{}",
    signal,
  }).catch(() => undefined)
  const started = Date.now()
  while (Date.now() - started < SEND_TIMEOUT_MS) {
    await new Promise((resolve) => setTimeout(resolve, 1500))
    const current = await getConversation(key, conversation.id, signal).catch(() => undefined)
    if (current?.sandboxId) break
  }
  response = await send()
  if (!response.ok) throw failure(response.status, await readJson(response))
}

/** Stop the agent's current turn. */
export async function interrupt(key: string, conversation: CloudConversation): Promise<void> {
  await fetch(`${conversation.agentBase}/api/conversations/${encodeURIComponent(conversation.id)}/interrupt`, {
    method: "POST",
    headers: agentHeaders(conversation, key),
    body: "{}",
  }).catch(() => undefined)
}

/** One page of the conversation's event log, oldest first from `after`. */
export async function readEvents(
  key: string,
  conversation: CloudConversation,
  options: { after?: string; limit?: number; signal?: AbortSignal } = {},
): Promise<{ events: CloudEvent[]; cursor: string }> {
  if (!conversation.agentBase) return { events: [], cursor: options.after ?? "" }
  const params = new URLSearchParams({
    limit: String(Math.min(options.limit ?? 60, 100)),
    sort_order: "TIMESTAMP",
  })
  if (options.after) params.set("timestamp__gte", options.after)
  const response = await fetch(
    `${conversation.agentBase}/api/conversations/${encodeURIComponent(conversation.id)}/events/search?${params}`,
    { headers: agentHeaders(conversation, key), signal: options.signal },
  ).catch(() => undefined)
  if (!response?.ok) return { events: [], cursor: options.after ?? "" }
  const rows = rowsOf(await readJson(response))
  let cursor = options.after ?? ""
  const events: CloudEvent[] = []
  for (const row of rows) {
    const stamp = text(row, "timestamp")
    if (stamp) cursor = stamp
    events.push(eventFrom(row))
  }
  return { events, cursor }
}

/** Where a turn starts: the newest timestamp in the log, and the ids written at it. */
export interface Baseline {
  readonly at: string
  readonly ids: ReadonlySet<string>
}

/**
 * The log as it stands before a message is sent.
 *
 * A turn follows the log from here. Without it the first read returned the whole
 * history — including the previous turn's `finish` and an idle status written
 * when the conversation was created — and the turn ended before the agent had
 * read the message: the session showed the person's words and then nothing.
 */
export async function baseline(
  key: string,
  conversation: CloudConversation,
  signal?: AbortSignal,
): Promise<Baseline> {
  if (!conversation.agentBase) return { at: "", ids: new Set() }
  const params = new URLSearchParams({ limit: "20", sort_order: "TIMESTAMP_DESC" })
  const response = await fetch(
    `${conversation.agentBase}/api/conversations/${encodeURIComponent(conversation.id)}/events/search?${params}`,
    { headers: agentHeaders(conversation, key), signal },
  ).catch(() => undefined)
  if (!response?.ok) return { at: "", ids: new Set() }
  const rows = rowsOf(await readJson(response))
  let at = ""
  const ids = new Set<string>()
  for (const row of rows) {
    const stamp = text(row, "timestamp")
    if (stamp > at) at = stamp
    const id = text(row, "id")
    if (id) ids.add(id)
  }
  return { at, ids }
}

export interface CloudSocket {
  close(): void
}

/**
 * The conversation's live socket: every token as the model writes it.
 *
 * The event log only holds settled events, so a turn read from the log alone
 * arrives whole, after the model has finished. The agent host streams the
 * deltas on its socket; this opens it, with the session key in the handshake
 * headers (and, for a host that ignores headers, in the query), and hands over
 * each raw frame. A host that cannot open a socket returns undefined and the
 * caller reads the log instead.
 */
export function openSocket(
  key: string,
  conversation: CloudConversation,
  handlers: { onOpen?: () => void; onEvent: (event: CloudEvent) => void; onClose?: () => void },
): CloudSocket | undefined {
  if (!conversation.agentBase || !conversation.sessionKey) return undefined
  const base = conversation.agentBase.replace(/^https:/, "wss:").replace(/^http:/, "ws:")
  const url = `${base}/sockets/events/${encodeURIComponent(conversation.id)}?session_api_key=${encodeURIComponent(conversation.sessionKey)}&resend_all=false`
  const Socket = (globalThis as { WebSocket?: new (url: string, options?: unknown) => any }).WebSocket
  if (!Socket) return undefined
  let socket: any
  try {
    socket = new Socket(url, { headers: { "X-Session-API-Key": conversation.sessionKey, Authorization: `Bearer ${key}` } })
  } catch {
    return undefined
  }
  socket.onopen = () => handlers.onOpen?.()
  socket.onmessage = (message: { data?: unknown }) => {
    const raw = typeof message.data === "string" ? message.data : message.data instanceof ArrayBuffer ? new TextDecoder().decode(message.data) : ""
    if (!raw) return
    const event = parseCloudEvent(raw)
    if (event) handlers.onEvent(event)
  }
  socket.onclose = () => handlers.onClose?.()
  socket.onerror = () => handlers.onClose?.()
  return {
    close() {
      try {
        socket.close()
      } catch {
        /* already closed */
      }
    },
  }
}

/** The models the account's cloud offers, for the model picker. */
export async function listModels(key: string, signal?: AbortSignal): Promise<string[]> {
  const response = await siteRead(`${CLOUD_BASE}/config/models/search?limit=100`, {
    headers: accountHeaders(key),
    signal,
  }).catch(() => undefined)
  if (!response?.ok) return []
  return rowsOf(await readJson(response))
    .map((row) => text(row, "id") || text(row, "name"))
    .filter((id) => id.length > 0)
}

/** The marker a tool result is sent back as, so no view draws it as the person's words. */
export const TOOL_RESULT_MARK = "[tool result — "

export function markToolResult(name: string, note: string) {
  return `${TOOL_RESULT_MARK}${name}]\n${note}`
}
