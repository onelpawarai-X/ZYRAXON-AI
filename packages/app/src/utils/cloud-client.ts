// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * The renderer's own path to the ZYRAXON cloud.
 *
 * The main process has `@zyraxon-ai/core/cloud/client`; the window cannot import
 * core, so the same contract is repeated here over plain `fetch`. The gateway
 * answers CORS with `*`, so no proxy is involved.
 */

export const CLOUD_BASE = "https://zyraxonai.lovable.app/api/oh/v1"

export const TOKEN_STORAGE_KEY = "zyraxon.cloud.key"

export interface CloudConversation {
  readonly id: string
  readonly title: string
  readonly agentBase: string
  readonly sessionKey: string
  readonly llmModel: string
  readonly sandboxId: string
}

export interface CloudEvent {
  readonly kind: string
  readonly id: string
  readonly text: string
}

const text = (row: Record<string, unknown>, key: string) => {
  const value = row[key]
  return typeof value === "string" ? value : ""
}

const rowsOf = (data: unknown): Record<string, unknown>[] => {
  const rows = Array.isArray(data)
    ? data
    : ((data as { items?: unknown } | undefined)?.items as unknown[] | undefined) ?? []
  return rows.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === "object")
}

const readJson = async (response: Response) => {
  try {
    return (await response.json()) as unknown
  } catch {
    return undefined
  }
}

const accountHeaders = (key: string) => ({
  "Content-Type": "application/json",
  Authorization: `Bearer ${key}`,
  Accept: "application/json",
})

const agentHeaders = (conversation: CloudConversation, key: string) => ({
  ...accountHeaders(key),
  "X-Session-API-Key": conversation.sessionKey,
})

const conversationFrom = (row: Record<string, unknown>): CloudConversation => ({
  id: text(row, "id"),
  title: text(row, "title") || text(row, "name"),
  agentBase: text(row, "agent_base") || text(row, "conversation_url") || text(row, "base_url"),
  sessionKey: text(row, "session_api_key"),
  llmModel: text(row, "llm_model"),
  sandboxId: text(row, "sandbox_id"),
})

const failure = async (response: Response) => {
  const body = (await readJson(response)) as Record<string, unknown> | undefined
  const detail = body ? text(body, "detail") || text(body, "error") || text(body, "message") : ""
  if (response.status === 401 || response.status === 403)
    return detail || "টোকেনটি গ্রহণ করা হয়নি। টোকেনটি আবার দেখুন।"
  if (response.status === 429) return detail || "ক্লাউড এই টোকেনে অনুরোধের সীমা বসিয়েছে। একটু পরে চেষ্টা করুন।"
  return detail || `ক্লাউড উত্তর দেয়নি (${response.status})।`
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

export async function listModels(key: string): Promise<string[]> {
  const response = await fetch(`${CLOUD_BASE}/config/models/search?limit=100`, { headers: accountHeaders(key) })
  if (!response.ok) return []
  return rowsOf(await readJson(response))
    .map((row) => text(row, "id") || text(row, "name"))
    .filter((id) => id.length > 0)
}

export async function getConversation(key: string, id: string): Promise<CloudConversation | undefined> {
  const response = await fetch(`${CLOUD_BASE}/app-conversations?ids=${encodeURIComponent(id)}`, {
    headers: accountHeaders(key),
  }).catch(() => undefined)
  if (!response?.ok) return undefined
  const row = rowsOf(await readJson(response))[0]
  if (!row) return undefined
  const conversation = conversationFrom(row)
  return conversation.id ? conversation : undefined
}

export async function listConversations(key: string): Promise<CloudConversation[]> {
  const response = await fetch(`${CLOUD_BASE}/conversations`, { headers: accountHeaders(key) })
  if (!response.ok) throw new Error(await failure(response))
  const listed = rowsOf(await readJson(response))
    .map((row) => conversationFrom(row))
    .filter((conversation) => conversation.id)
  const hydrated = await Promise.all(
    listed.map((conversation) => getConversation(key, conversation.id).catch(() => undefined)),
  )
  return hydrated.map((conversation, index) => conversation ?? listed[index]!)
}

export async function createConversation(key: string, title: string, model?: string): Promise<CloudConversation> {
  if (!key) throw new Error("কোনো টোকেন দেওয়া হয়নি।")
  const created = await fetch(`${CLOUD_BASE}/app-conversations`, {
    method: "POST",
    headers: accountHeaders(key),
    body: JSON.stringify(model ? { title, llm_model: model } : { title }),
  }).catch((error) => {
    throw new Error(`ক্লাউডের সঙ্গে সংযোগ হয়নি: ${(error as Error)?.message ?? "নেটওয়ার্ক ত্রুটি"}`)
  })
  const task = (await readJson(created)) as Record<string, unknown> | undefined
  if (!created.ok) throw new Error(await failure(created))
  const taskId = task ? text(task, "id") : ""
  if (!taskId) throw new Error("ক্লাউড কোনো শুরু-কাজ ফেরত দেয়নি।")

  const started = Date.now()
  while (Date.now() - started < 180_000) {
    const polled = await fetch(`${CLOUD_BASE}/app-conversations/start-tasks?ids=${encodeURIComponent(taskId)}`, {
      headers: accountHeaders(key),
    })
      .then((response) => readJson(response))
      .catch(() => undefined)
    const first = rowsOf(polled)[0]
    if (first) {
      const id = text(first, "app_conversation_id")
      if (id && id !== "null") {
        const conversation = await getConversation(key, id)
        return conversation ?? { id, title, agentBase: "", sessionKey: "", llmModel: model ?? "", sandboxId: "" }
      }
      const status = text(first, "status")
      if (status === "ERROR" || status === "FAILED") throw new Error(text(first, "detail") || "কথোপকথন শুরু হয়নি।")
    }
    await new Promise((resolve) => setTimeout(resolve, 2000))
  }
  throw new Error("সময়ের মধ্যে কথোপকথন শুরু হয়নি।")
}

export async function readEvents(
  key: string,
  conversation: CloudConversation,
  after?: string,
): Promise<{ events: CloudEvent[]; cursor: string; asleep: boolean }> {
  const params = new URLSearchParams({ limit: "100" })
  if (after) params.set("after", after)
  const response = await fetch(
    `${CLOUD_BASE}/conversations/${encodeURIComponent(conversation.id)}/events?${params}`,
    { headers: accountHeaders(key) },
  ).catch(() => undefined)
  if (!response?.ok) return { events: [], cursor: after ?? "", asleep: false }
  const body = (await readJson(response)) as Record<string, unknown> | undefined
  const items = rowsOf(body)
  let cursor = after ?? ""
  const events = items.map((row) => {
    const stamp = text(row, "timestamp") || text(row, "created_at")
    if (stamp) cursor = stamp
    const payload = (row["payload"] ?? row["data"] ?? row) as Record<string, unknown>
    const content =
      typeof payload["text"] === "string"
        ? payload["text"]
        : typeof payload["content"] === "string"
          ? payload["content"]
          : typeof payload["message"] === "string"
            ? payload["message"]
            : ""
    return { kind: text(row, "kind") || text(row, "type") || text(row, "role"), id: text(row, "id"), text: content }
  })
  return {
    events: events.filter((event) => event.id),
    cursor,
    asleep: body?.["asleep"] === true,
  }
}

export async function sendMessage(key: string, conversation: CloudConversation, content: string): Promise<void> {
  const send = () =>
    fetch(`${CLOUD_BASE}/app-conversations/${encodeURIComponent(conversation.id)}/send-message`, {
      method: "POST",
      headers: accountHeaders(key),
      body: JSON.stringify({ role: "user", content: [{ type: "text", text: content }], run: true }),
    })
  const response = await send().catch((error) => {
    throw new Error(`বার্তা পৌঁছায়নি: ${(error as Error)?.message ?? "নেটওয়ার্ক ত্রুটি"}`)
  })
  if (response.status !== 409) {
    if (!response.ok) throw new Error(await failure(response))
    return
  }
  const fresh = await getConversation(key, conversation.id)
  if (!fresh?.sandboxId) throw new Error(await failure(response))
  await fetch(`${CLOUD_BASE}/sandboxes/${encodeURIComponent(fresh.sandboxId)}/resume`, {
    method: "POST",
    headers: accountHeaders(key),
    body: "{}",
  }).catch(() => undefined)
  const started = Date.now()
  while (Date.now() - started < 180_000) {
    await new Promise((resolve) => setTimeout(resolve, 1500))
    const current = await getConversation(key, conversation.id).catch(() => undefined)
    if (current?.sandboxId) break
  }
  const retried = await send()
  if (!retried.ok) throw new Error(await failure(retried))
}
