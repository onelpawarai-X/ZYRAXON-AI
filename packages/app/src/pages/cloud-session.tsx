// Copyright (c) 2026 onelpawarai. All rights reserved.

import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show } from "solid-js"
import { createStore } from "solid-js/store"
import { useNavigate, useParams } from "@solidjs/router"
import { Message } from "@zyraxon-ai/session-ui/message-part"
import { PromptInputV2 } from "@zyraxon-ai/session-ui/v2/prompt-input"
import { createPromptInputV2Controller } from "@zyraxon-ai/session-ui/v2/prompt-input/interaction"
import { createPromptInputV2Store } from "@zyraxon-ai/session-ui/v2/prompt-input/store"
import type { PromptInputV2PersistedState } from "@zyraxon-ai/session-ui/v2/prompt-input/types"
import { DataProvider } from "@zyraxon-ai/session-ui/context/data"
import type { AssistantMessage, Part, ToolPart, UserMessage } from "@zyraxon-ai/sdk/v2"
import { useLanguage } from "@/context/language"
import { useCloudConversations } from "@/context/cloud-conversations"
import { DialogCloudConnect } from "@/components/cloud-connect-dialog"
import { useDialog } from "@zyraxon-ai/ui/context/dialog"
import {
  CloudError,
  createConversation,
  rememberConversation,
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

/** The kind a cloud event carries, whether the gateway simplified it or not. */
function kindOf(event: CloudEvent) {
  if (event.type === "StreamingDeltaEvent") return "delta"
  if (event.type === "ActionEvent") return "action"
  if (event.type === "ObservationEvent") return "observation"
  if (event.type === "MessageEvent") return "message"
  return event.type
}

/**
 * Streamed text grows the part it already opened, so a turn reads as one
 * thought box and one answer, not as a stack of one-token boxes.
 */
function appendText(
  parts: Part[],
  messageID: string,
  kind: "text" | "reasoning",
  value: string,
  at: number,
  id: string,
) {
  const last = parts.at(-1)
  if (kind === "text" && last?.type === "text" && last.messageID === messageID) {
    parts[parts.length - 1] = { ...last, text: last.text + value }
    return
  }
  if (kind === "reasoning" && last?.type === "reasoning" && last.messageID === messageID) {
    parts[parts.length - 1] = { ...last, text: last.text + value }
    return
  }
  parts.push(kind === "text" ? textPart(id, messageID, value, at) : reasoningPart(id, messageID, value, at))
}

/** A settled message repeats what its deltas already wrote. */
function alreadySpoken(parts: Part[], text: string) {
  const last = parts.at(-1)
  return !!last && last.type === "text" && (last.text === text || last.text.endsWith(text))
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
    const kind = kindOf(event)
    if (kind === "delta") {
      if (event.reasoning)
        appendText(current.assistant.parts, messageID, "reasoning", event.reasoning, at, `r-${event.id}`)
      if (body) appendText(current.assistant.parts, messageID, "text", body, at, `t-${event.id}`)
      continue
    }
    if (kind === "action" || kind === "tool") {
      const thinking = event.reasoning ?? event.text
      if (thinking)
        appendText(current.assistant.parts, messageID, "reasoning", thinking, at, `r-${event.id}`)
      current.assistant.parts.push(toolPart(`p-${event.id}`, messageID, event, at))
      continue
    }
    if (event.output !== undefined || kind === "observation") {
      settleTool(current.assistant.parts, event, at)
      continue
    }
    // A settled message repeats the thinking its deltas already wrote; adding it
    // again would push the thought box below the answer.
    if (event.reasoning && !current.assistant.parts.some((part) => part.type === "reasoning"))
      appendText(current.assistant.parts, messageID, "reasoning", event.reasoning, at, `r-${event.id}`)
    if (body && !alreadySpoken(current.assistant.parts, body))
      appendText(current.assistant.parts, messageID, "text", body, at, `t-${event.id}`)
  }
  return turns.filter((turn) => turn.assistant.parts.length > 0 || turn.user)
}

const CACHE_PREFIX = "zyraxon.cloud.events."
const PAGE_SIZE = 50
const IDLE_STATUS = new Set(["finished", "idle", "waiting_for_user_input", "stuck", "error"])

/** The last page of a conversation lives on disk so opening it paints at once. */
function readCache(id: string): CloudEvent[] {
  try {
    const value = JSON.parse(localStorage.getItem(CACHE_PREFIX + id) ?? "[]") as unknown
    if (!Array.isArray(value)) return []
    return value.filter(
      (item): item is CloudEvent => !!item && typeof item === "object" && typeof (item as CloudEvent).id === "string",
    )
  } catch {
    return []
  }
}

function writeCache(id: string, events: readonly CloudEvent[]) {
  try {
    localStorage.setItem(CACHE_PREFIX + id, JSON.stringify(events.slice(-120)))
  } catch {
    return
  }
}

function mergeEvents(current: readonly CloudEvent[], incoming: readonly CloudEvent[]) {
  const seen = new Set(current.map((event) => event.id))
  const next = incoming.filter((event) => !seen.has(event.id))
  if (!next.length) return
  const cleaned = current.filter(
    (event) =>
      !event.id.startsWith("local-") ||
      !next.some((candidate) => candidate.role === "user" && candidate.text === event.text),
  )
  return [...cleaned, ...next]
}

export default function CloudSessionPage() {
  const params = useParams<{ id?: string }>()
  const navigate = useNavigate()
  const language = useLanguage()
  const cloud = useCloudConversations()
  const dialog = useDialog()

  const [events, setEvents] = createSignal<CloudEvent[]>([])
  const [mode, setMode] = createSignal("general")
  const [error, setError] = createSignal("")
  const [status, setStatus] = createSignal("")
  const [loaded, setLoaded] = createSignal(false)
  const [asleep, setAsleep] = createSignal(false)
  const [running, setRunning] = createSignal(false)
  const [olderPage, setOlderPage] = createSignal("")
  const [pulling, setPulling] = createSignal(false)

  const prompt = createStore<PromptInputV2PersistedState>({
    prompt: [{ type: "text", content: "", start: 0, end: 0 }],
    cursor: 0,
    context: { items: [] },
  })
  const draft = createPromptInputV2Store(prompt)
  const draftText = () =>
    prompt[0].prompt
      .filter((part) => part.type === "text")
      .map((part) => part.content)
      .join("")
      .trim()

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

  const noteStatus = (incoming: readonly CloudEvent[]) => {
    for (const event of incoming) {
      if (event.type !== "status" || !event.status) continue
      setRunning(!IDLE_STATUS.has(event.status))
    }
  }

  const append = (incoming: readonly CloudEvent[]) => {
    if (!incoming.length) return
    const merged = mergeEvents(events(), incoming)
    noteStatus(incoming)
    if (!merged) return
    setEvents(merged)
    const id = conversationID()
    if (id) writeCache(id, merged)
  }

  const load = async (id: string) => {
    const key = cloud.token()
    if (!key) return
    const run = ++generation
    const cached = readCache(id)
    // A cached page paints immediately; the network call then replaces it, so a
    // reopened conversation never shows a blank screen while it is fetched.
    setLoaded(cached.length > 0)
    setEvents(cached)
    cursor = cached.at(-1)?.timestamp ?? ""
    setOlderPage("")
    try {
      const page = await readEvents(key, id, { limit: PAGE_SIZE })
      if (run !== generation) return
      setEvents(page.events)
      setAsleep(page.asleep)
      setOlderPage(page.nextPageId)
      noteStatus(page.events)
      writeCache(id, page.events)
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

  const loadOlder = async () => {
    const id = conversationID()
    const key = cloud.token()
    const page = olderPage()
    if (!id || !key || !page || pulling()) return
    setPulling(true)
    const run = generation
    try {
      const older = await readEvents(key, id, { pageId: page, limit: PAGE_SIZE })
      if (run !== generation) return
      setOlderPage(older.nextPageId)
      const known = new Set(events().map((event) => event.id))
      const merged = [...older.events.filter((event) => !known.has(event.id)), ...events()]
      setEvents(merged)
      writeCache(id, merged)
    } catch {
      setOlderPage("")
    } finally {
      setPulling(false)
    }
  }

  const refresh = async () => {
    const id = conversationID()
    const key = cloud.token()
    if (!id || !key) return
    try {
      const page = await readEvents(key, id, { after: cursor || undefined, limit: PAGE_SIZE })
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
    const content = draftText()
    if (!key || !content || running()) return
    draft.reset()
    setError("")
    setStatus(language.t("cloud.sending"))
    setRunning(true)
    append([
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
        rememberConversation(created.id)
        id = created.id
        navigate(`/cloud/${encodeURIComponent(id)}`, { replace: true })
      }
      await sendMessage(key, id, content, false, mode())
      setStatus("")
      void refresh()
    } catch (cause) {
      setError(reason(cause))
      setStatus("")
      setRunning(false)
    }
  }

  const composer = createPromptInputV2Controller({
    store: prompt,
    commands: () => [],
    context: () => [],
    searchContextFiles: () => [],
    view: {
      placeholder: () => language.t("cloud.placeholder"),
      agent: {
        options: () => MODES.map((item) => ({ id: item.id, label: item.name })),
        current: () => mode(),
        onSelect: (id) => setMode(id),
      },
      submit: {
        stopping: () => false,
        working: running,
        onSubmit: () => void submit(),
        onStop: () => setRunning(false),
      },
    },
  })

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

  const onScroll = (event: Event & { currentTarget: HTMLDivElement }) => {
    if (event.currentTarget.scrollTop > 40) return
    void loadOlder()
  }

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
        <Show when={running() || status()}>
          <span class="flex shrink-0 items-center gap-1.5 rounded-md border border-v2-border-border-weak px-2 py-1 text-[11px] text-v2-text-text-muted">
            <span class="size-1.5 rounded-full bg-v2-icon-icon-info-base animate-pulse" />
            {status() || language.t("cloud.sending")}
          </span>
        </Show>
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
        <div class="min-h-0 flex-1 overflow-y-auto px-4 py-4" onScroll={onScroll}>
          <div class="mx-auto flex w-full max-w-3xl flex-col gap-6">
            <Show when={pulling()}>
              <p class="text-center text-[11px] text-v2-text-text-faint">{language.t("cloud.loading.older")}</p>
            </Show>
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
            <DataProvider data={emptyData} directory="">
              <PromptInputV2 controller={composer} />
            </DataProvider>
            <Show when={error()}>
              <p class="mt-1 text-xs text-red-500">{error()}</p>
            </Show>
          </div>
        </div>
      </Show>
    </div>
  )
}
