// Copyright (c) 2026 onelpawarai. All rights reserved.

import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show } from "solid-js"
import { useNavigate, useParams } from "@solidjs/router"
import { Message } from "@zyraxon-ai/session-ui/message-part"
import { DataProvider } from "@zyraxon-ai/session-ui/context/data"
import type { AssistantMessage, Part, ToolPart, UserMessage } from "@zyraxon-ai/sdk/v2"
import { useLanguage } from "@/context/language"
import { useCloudConversations } from "@/context/cloud-conversations"
import { DialogCloudConnect } from "@/components/cloud-connect-dialog"
import { useDialog } from "@zyraxon-ai/ui/context/dialog"
import {
  CloudError,
  createConversation,
  readEvents,
  sendMessage,
  streamEvents,
  stripTurnContext,
  type CloudConversation,
  type CloudEvent,
} from "@/utils/cloud-client"

/**
 * A cloud conversation, drawn with the session UI's own parts.
 *
 * The message list is the same `Message` component the session timeline uses,
 * so thinking blocks, tool cards and text look identical. Only the source of
 * the turn differs: it is read from the cloud instead of the local server.
 */

const SESSION_ID = "cloud-conversation"

const MODES = [
  { id: "general", name: "General" },
  { id: "build", name: "Build" },
  { id: "plan", name: "Plan" },
  { id: "explore", name: "Explore" },
  { id: "vision", name: "Vision" },
  { id: "pro", name: "Pro" },
  { id: "pro-builder", name: "Pro Builder" },
  { id: "beast", name: "Beast" },
  { id: "auto", name: "Auto" },
  { id: "apex", name: "Apex" },
  { id: "dark-emperor", name: "Dark Emperor" },
] as const

const emptyData = {
  session: [],
  session_status: {},
  session_diff: {},
  message: {},
  part: {},
}

type Turn = {
  user?: { message: UserMessage; parts: Part[] }
  assistant: { message: AssistantMessage; parts: Part[] }
}

function userMessage(id: string, at: number): UserMessage {
  return {
    id,
    sessionID: SESSION_ID,
    role: "user",
    time: { created: at },
    agent: "cloud",
    model: { providerID: "zyraxon-cloud", modelID: "cloud" },
  }
}

function assistantMessage(id: string, at: number): AssistantMessage {
  return {
    id,
    sessionID: SESSION_ID,
    role: "assistant",
    time: { created: at },
    parentID: "",
    modelID: "cloud",
    providerID: "zyraxon-cloud",
    mode: "general",
    agent: "cloud",
    path: { cwd: "", root: "" },
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  }
}

function textPart(id: string, messageID: string, value: string, at: number): Part {
  return { id, sessionID: SESSION_ID, messageID, type: "text", text: value, time: { start: at } }
}

function reasoningPart(id: string, messageID: string, value: string, at: number): Part {
  return { id, sessionID: SESSION_ID, messageID, type: "reasoning", text: value, time: { start: at } }
}

function toolPart(id: string, messageID: string, event: CloudEvent, at: number): ToolPart {
  const input = event.args ?? {}
  const tool = event.tool ?? "tool"
  const base = { id, sessionID: SESSION_ID, messageID, type: "tool" as const, callID: event.callId ?? id, tool }
  if (event.output !== undefined)
    return {
      ...base,
      state: {
        status: "completed",
        input,
        output: event.output,
        title: tool,
        metadata: {},
        time: { start: at, end: at },
      },
    }
  if (event.status && /error|fail/i.test(event.status))
    return {
      ...base,
      state: { status: "error", input, error: event.status, time: { start: at, end: at } },
    }
  return { ...base, state: { status: "running", input, time: { start: at } } }
}

/** A tool's result lands on the card its call already opened. */
function settleTool(parts: Part[], event: CloudEvent, at: number) {
  const tool = event.tool
  const last = parts.at(-1)
  if (last && last.type === "tool" && (!tool || last.tool === tool)) {
    parts[parts.length - 1] = toolPart(last.id, last.messageID, event, at)
    return
  }
  parts.push(toolPart(`p-${event.id}`, parts.at(-1)?.messageID ?? "", event, at))
}

function buildTurns(events: readonly CloudEvent[]): Turn[] {
  const turns: Turn[] = []
  for (const event of events) {
    const at = Date.parse(event.timestamp) || Date.now()
    const body = stripTurnContext(event.text)
    if (event.role === "user" && body) {
      const id = `u-${event.id}`
      turns.push({
        user: { message: userMessage(id, at), parts: [textPart(`${id}-text`, id, body, at)] },
        assistant: { message: assistantMessage(`a-${event.id}`, at), parts: [] },
      })
      continue
    }
    const current = turns.at(-1)
    if (!current) continue
    const messageID = current.assistant.message.id
    if (event.reasoning) current.assistant.parts.push(reasoningPart(`r-${event.id}`, messageID, event.reasoning, at))
    if (event.output !== undefined) settleTool(current.assistant.parts, event, at)
    else if (event.tool) current.assistant.parts.push(toolPart(`p-${event.id}`, messageID, event, at))
    if (body) current.assistant.parts.push(textPart(`t-${event.id}`, messageID, body, at))
  }
  return turns.filter((turn) => turn.assistant.parts.length > 0 || turn.user)
}

export default function CloudSessionPage() {
  const params = useParams<{ id?: string }>()
  const navigate = useNavigate()
  const language = useLanguage()
  const cloud = useCloudConversations()
  const dialog = useDialog()

  const [events, setEvents] = createSignal<CloudEvent[]>([])
  const [draft, setDraft] = createSignal("")
  const [mode, setMode] = createSignal("general")
  const [error, setError] = createSignal("")
  const [status, setStatus] = createSignal("")
  const [loaded, setLoaded] = createSignal(false)
  const [asleep, setAsleep] = createSignal(false)
  const [sending, setSending] = createSignal(false)

  let cursor = ""
  let generation = 0
  let controller: AbortController | undefined
  let fails = 0

  const conversationID = () => (params.id && params.id !== "new" ? params.id : "")

  const active = createMemo<CloudConversation | undefined>(() => {
    const id = conversationID()
    if (!id) return undefined
    return (
      cloud.conversations().find((item) => item.id === id) ?? {
        id,
        title: "",
        status: "",
        model: "",
        createdAt: "",
        updatedAt: "",
      }
    )
  })

  const turns = createMemo(() => buildTurns(events()))

  const reason = (cause: unknown) => {
    if (cause instanceof CloudError) {
      if (cause.status === 401 || cause.status === 403) return language.t("cloud.token.invalid")
      if (cause.status === 429) return language.t("cloud.token.rate")
      if (cause.status === 0) return language.t("cloud.token.network")
    }
    return cause instanceof Error ? cause.message : language.t("cloud.failed")
  }

  const append = (incoming: readonly CloudEvent[]) => {
    if (!incoming.length) return
    setEvents((current) => {
      const seen = new Set(current.map((event) => event.id))
      const next = incoming.filter((event) => !seen.has(event.id))
      if (!next.length) return current
      const cleaned = current.filter(
        (event) =>
          !event.id.startsWith("local-") ||
          !next.some((candidate) => candidate.role === "user" && candidate.text === event.text),
      )
      return [...cleaned, ...next]
    })
  }

  const load = async (id: string) => {
    const key = cloud.token()
    if (!key) return
    const run = ++generation
    setLoaded(false)
    setEvents([])
    cursor = ""
    try {
      const page = await readEvents(key, id, { limit: 100 })
      if (run !== generation) return
      setEvents(page.events)
      setAsleep(page.asleep)
      cursor = page.events.at(-1)?.timestamp ?? ""
      setError("")
      fails = 0
    } catch (cause) {
      if (run !== generation) return
      fails += 1
      setError(reason(cause))
    } finally {
      if (run === generation) setLoaded(true)
    }
  }

  const refresh = async () => {
    const id = conversationID()
    const key = cloud.token()
    if (!id || !key) return
    try {
      const page = await readEvents(key, id, { after: cursor || undefined, limit: 100 })
      setAsleep(page.asleep)
      append(page.events)
      cursor = page.events.at(-1)?.timestamp ?? cursor
      fails = 0
    } catch {
      fails += 1
    }
  }

  const follow = async (id: string) => {
    const key = cloud.token()
    if (!key) return
    controller?.abort()
    const next = new AbortController()
    controller = next
    let wait = 1000
    while (!next.signal.aborted && conversationID() === id) {
      const ok = await streamEvents(
        key,
        id,
        { after: cursor || undefined, limit: 100 },
        (event) => {
          append([event])
          cursor = event.timestamp || cursor
        },
        next.signal,
      )
      if (!ok) return
      if (wait >= 15_000) return
      await new Promise((resolve) => setTimeout(resolve, wait))
      wait *= 2
    }
  }

  const submit = async () => {
    const key = cloud.token()
    const content = draft().trim()
    if (!key || !content || sending()) return
    setDraft("")
    setError("")
    setStatus(language.t("cloud.sending"))
    setSending(true)
    setEvents((current) => [
      ...current,
      {
        id: `local-${Date.now()}`,
        timestamp: new Date().toISOString(),
        type: "message",
        role: "user",
        text: content,
      },
    ])
    try {
      let id = conversationID()
      if (!id) {
        const created = await createConversation(key, { title: content.slice(0, 60), wait_seconds: 180 })
        id = created.id
        navigate(`/cloud/${encodeURIComponent(id)}`, { replace: true })
      }
      await sendMessage(key, id, content, false, mode())
      setStatus("")
      void refresh()
    } catch (cause) {
      setError(reason(cause))
      setStatus("")
    } finally {
      setSending(false)
    }
  }

  createEffect(
    on(
      () => [conversationID(), cloud.connected()] as const,
      ([id, connected]) => {
        controller?.abort()
        if (!connected || !id) {
          generation += 1
          setEvents([])
          setLoaded(true)
          return
        }
        void (async () => {
          await load(id)
          if (conversationID() === id && cloud.connected()) void follow(id)
        })()
      },
    ),
  )

  onMount(() => {
    if (cloud.connected()) void cloud.refresh()
    // The page follows the conversation over its event stream, so the timer is
    // only a safety net: it runs slowly and gives up after repeated failures
    // instead of hammering an unreachable gateway.
    const timer = setInterval(() => {
      if (typeof document === "object" && document.visibilityState !== "visible") return
      if (fails >= 3) return
      void refresh()
    }, 5000)
    onCleanup(() => {
      clearInterval(timer)
      controller?.abort()
    })
  })

  const title = () => active()?.title || language.t("cloud.title.new")

  return (
    <div class="relative flex size-full min-h-0 flex-col overflow-hidden bg-v2-background-bg-base text-v2-text-text-base">
      <div class="flex shrink-0 items-center gap-3 border-b border-v2-border-border-weak px-4 py-2.5">
        <div class="min-w-0 flex-1">
          <div class="truncate text-sm font-medium">{title()}</div>
          <div class="mt-0.5 flex min-w-0 gap-2 truncate text-[11px] text-v2-text-text-faint">
            <Show when={active()?.model}>
              <span>{active()?.model}</span>
            </Show>
            <Show when={asleep()}>
              <span>{language.t("cloud.asleep")}</span>
            </Show>
            <Show when={!cloud.connected()}>
              <span>{language.t("cloud.not.connected")}</span>
            </Show>
          </div>
        </div>
        <Show when={cloud.connected()}>
          <button
            type="button"
            class="rounded-md px-2 py-1 text-xs text-v2-text-text-faint hover:bg-v2-background-bg-layer-02"
            onClick={() => {
              fails = 0
              void cloud.refresh()
              const id = conversationID()
              if (id) void load(id)
            }}
          >
            {language.t("cloud.refresh")}
          </button>
        </Show>
      </div>

      <Show
        when={cloud.connected()}
        fallback={
          <div class="flex min-h-0 flex-1 items-center justify-center p-6">
            <div class="w-full max-w-md rounded-xl border border-v2-border-border-weak p-5 text-center">
              <h2 class="text-[15px] font-medium">{language.t("cloud.connect.title")}</h2>
              <p class="mt-1 text-xs opacity-70">{language.t("cloud.connect.description")}</p>
              <button
                type="button"
                class="mt-4 rounded-md bg-v2-background-bg-inverse px-3 py-2 text-sm text-v2-text-text-inverse"
                onClick={() => dialog.show(() => <DialogCloudConnect />)}
              >
                {language.t("cloud.connect.action")}
              </button>
            </div>
          </div>
        }
      >
        <div class="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          <div class="mx-auto flex w-full max-w-3xl flex-col gap-6">
            <Show when={loaded() && turns().length === 0}>
              <p class="rounded-lg border border-dashed border-v2-border-border-weak px-3 py-2 text-xs opacity-70">
                {asleep() ? language.t("cloud.asleep") : language.t("cloud.empty")}
              </p>
            </Show>
            <DataProvider data={emptyData} directory="">
              <For each={turns()}>
                {(turn) => (
                  <>
                    <Show when={turn.user}>
                      {(user) => <Message message={user().message} parts={user().parts} />}
                    </Show>
                    <Show when={turn.assistant.parts.length > 0}>
                      <Message message={turn.assistant.message} parts={turn.assistant.parts} />
                    </Show>
                  </>
                )}
              </For>
            </DataProvider>
          </div>
        </div>

        <div class="shrink-0 px-3 pb-3">
          <div class="mx-auto w-full max-w-3xl">
            <div class="rounded-xl border border-v2-border-border-weak bg-v2-background-bg-base p-2 focus-within:border-v2-border-border-strong">
              <textarea
                class="w-full resize-none bg-transparent px-2 py-1 text-sm outline-none"
                rows={3}
                placeholder={language.t("cloud.placeholder")}
                value={draft()}
                onInput={(event) => setDraft(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault()
                    void submit()
                  }
                }}
              />
              <div class="mt-1 flex items-center justify-between gap-2">
                <select
                  class="rounded-md border border-v2-border-border-weak bg-transparent px-2 py-1 text-xs outline-none"
                  value={mode()}
                  onChange={(event) => setMode(event.currentTarget.value)}
                >
                  <For each={MODES}>{(item) => <option value={item.id}>{item.name}</option>}</For>
                </select>
                <div class="flex items-center gap-2">
                  <span class="truncate text-xs text-v2-text-text-faint">{status() || error()}</span>
                  <button
                    type="button"
                    class="flex items-center gap-1 rounded-md bg-v2-background-bg-inverse px-3 py-1.5 text-xs text-v2-text-text-inverse disabled:opacity-40"
                    disabled={!draft().trim() || sending()}
                    onClick={() => void submit()}
                  >
                    {sending() ? language.t("cloud.sending") : language.t("cloud.send")}
                  </button>
                </div>
              </div>
            </div>
            <Show when={error()}>
              <p class="mt-1 text-xs text-red-500">{error()}</p>
            </Show>
          </div>
        </div>
      </Show>
    </div>
  )
}
