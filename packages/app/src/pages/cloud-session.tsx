// Copyright (c) 2026 onelpawarai. All rights reserved.

import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show } from "solid-js"
import { createStore } from "solid-js/store"
import { useNavigate, useParams } from "@solidjs/router"
import { Portal } from "solid-js/web"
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
  CLOUD_APP_URL,
  CloudError,
  createConversation,
  rememberConversation,
  agentAccess,
  openLive,
  readEvents,
  sendMessage,
  stopTurn,
  streamEvents,
  stripTurnContext,
  type CloudConversation,
  type CloudEvent,
} from "@/utils/cloud-client"
import { CloudContract } from "@zyraxon-ai/core/cloud/contract"
import { useSettings } from "@/context/settings"
import { useLayout } from "@/context/layout"
import { SessionHeaderV2Actions } from "@/components/session/session-header"
import { useTitlebarRightMount } from "@/components/titlebar"
import { AIEyesBackdrop } from "@/components/ai-eyes-overlay"
import { SitePreview } from "@/pages/session/site-preview"
import { BrowserPanel } from "@/pages/session/browser-panel"
import { getPreviewActive } from "@/pages/session/preview-state"
import { getBrowserActive } from "@/pages/session/browser-state"
import { TerminalPanelV2 } from "@/pages/session/terminal-panel-v2"
import { useSessionLayout } from "@/pages/session/session-layout"
import { TextShimmer } from "@zyraxon-ai/ui/text-shimmer"
import { Icon as IconV2 } from "@zyraxon-ai/ui/v2/icon"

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

/**
 * The one model every conversation runs on. A conversation created without a model
 * is answered as "auto", which the cloud cannot route, so the id is always sent.
 */
const CLOUD_MODEL = "zyraxon/deepseek-v4.1-flash"

/** "zyraxon/deepseek-v4.1-flash" reads as "deepseek-v4.1-flash". */
function modelLabel(value: string) {
  return value.replace(/^zyraxon\//, "")
}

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

const SHELL_TOOLS = new Set(["terminal", "bash", "shell", "execute_bash", "execute_terminal", "run_command", "run_terminal_cmd"])

/**
 * The cloud and the device name the same tool differently ("terminal", "cloud_bash").
 * A session draws one card per tool, so the names and arguments are mapped onto the
 * ones the session's cards read; the command and its output then show as they do there.
 */
function normalizeTool(name: string | undefined, args: Record<string, unknown> | undefined) {
  const local = (name ?? "tool").replace(/^cloud_/, "")
  const input = args ?? {}
  if (!SHELL_TOOLS.has(local)) return { tool: local, input }
  const pick = (...keys: string[]) => {
    for (const key of keys) {
      const value = input[key]
      if (typeof value === "string" && value) return value
    }
    return ""
  }
  return { tool: "bash", input: { ...input, command: pick("command", "cmd", "code", "input", "script") } }
}

function toolPart(id: string, messageID: string, event: CloudEvent, at: number): ToolPart {
  const { tool, input } = normalizeTool(event.tool, event.args)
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
  if (last && last.type === "tool" && (!tool || last.tool === normalizeTool(tool, undefined).tool)) {
    const settled = toolPart(last.id, last.messageID, event, at)
    // The result carries no arguments of its own; the card keeps the command its call opened.
    const input = Object.keys(settled.state.input ?? {}).length ? settled.state.input : last.state.input
    parts[parts.length - 1] = { ...settled, state: { ...settled.state, input } } as ToolPart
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

/** A settled event repeats the thinking its deltas already wrote. */
function alreadyThought(parts: Part[], text: string) {
  for (let i = parts.length - 1; i >= 0; i--) {
    const part = parts[i]
    if (part.type === "reasoning") return part.text.includes(text.trim())
    if (part.type === "tool") return false
  }
  return false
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
    // A device tool's result travels as a user message so the cloud can read it. It is
    // data for the agent, never something the person said, so it has no bubble.
    if (event.role === "user" && /^\s*\[tool result\b/i.test(body)) continue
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
      if (thinking && !alreadyThought(current.assistant.parts, thinking))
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
    if (event.reasoning && !alreadyThought(current.assistant.parts, event.reasoning))
      appendText(current.assistant.parts, messageID, "reasoning", event.reasoning, at, `r-${event.id}`)
    if (body && !alreadySpoken(current.assistant.parts, body))
      appendText(current.assistant.parts, messageID, "text", body, at, `t-${event.id}`)
  }
  return turns.filter((turn) => turn.assistant.parts.length > 0 || turn.user)
}

/** One quiet line: "Thinking", and a click opens what the agent thought and did. */
function ThinkingLine(props: { live?: boolean; count?: number; open?: boolean; onToggle?: () => void }) {
  const language = useLanguage()
  const expandable = () => !!props.onToggle
  return (
    <button
      type="button"
      class="inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-left text-[12px] text-v2-text-text-faint outline-none transition-colors hover:text-v2-text-text-muted focus-visible:ring-2 focus-visible:ring-v2-border-border-focus disabled:cursor-default"
      onClick={() => props.onToggle?.()}
      disabled={!expandable()}
      aria-expanded={expandable() ? !!props.open : undefined}
    >
      <TextShimmer text={language.t("cloud.thinking")} active={props.live} />
      <Show when={expandable()}>
        <IconV2
          name="outline-chevron-down"
          class={`size-3 transition-transform duration-200 ${props.open ? "rotate-180" : ""}`}
        />
      </Show>
    </button>
  )
}

type Segment = { kind: "text" | "work"; parts: Part[] }

/**
 * A turn the way the session draws it: the agent's words in the open, and
 * everything it thought and did between them folded behind one "Thinking" line.
 * With thinking switched off in Settings, only the words and the commands it ran remain.
 */
function segmentsOf(parts: Part[], showThinking: boolean): Segment[] {
  const out: Segment[] = []
  for (const part of parts) {
    if (part.type === "text") {
      out.push({ kind: "text", parts: [part] })
      continue
    }
    if (!showThinking) {
      if (part.type === "tool" && part.tool === "bash") out.push({ kind: "text", parts: [part] })
      continue
    }
    const last = out.at(-1)
    if (last?.kind === "work") last.parts.push(part)
    else out.push({ kind: "work", parts: [part] })
  }
  return out
}

function TurnView(props: { turn: Turn; showThinking: boolean; live: boolean }) {
  const segments = createMemo(() => segmentsOf(props.turn.assistant.parts, props.showThinking))
  const [open, setOpen] = createStore<Record<number, boolean>>({})
  return (
    <For each={segments()}>
      {(segment, index) => (
        <Show
          when={segment.kind === "work"}
          fallback={<Message message={props.turn.assistant.message} parts={segment.parts} showReasoningSummaries={false} />}
        >
          <div class="flex flex-col gap-2">
            <ThinkingLine
              live={props.live && index() === segments().length - 1}
              open={!!open[index()]}
              onToggle={() => setOpen(index(), !open[index()])}
            />
            <Show when={open[index()]}>
              <div class="ml-2 border-l border-v2-border-border-weak pl-3">
                <Message message={props.turn.assistant.message} parts={segment.parts} showReasoningSummaries />
              </div>
            </Show>
          </div>
        </Show>
      )}
    </For>
  )
}

const CACHE_PREFIX = "zyraxon.cloud.events."
const PAGE_SIZE = 50
const IDLE_STATUS = new Set(["finished", "idle", "waiting_for_user_input", "stuck", "error", "paused", "stopped"])
/** A turn that has been silent this long is over, whatever its last status said. */
const SILENT_MS = 180_000
/** The newest history a conversation opens with: at least this many of the person's messages. */
const RECENT_USER_TURNS = 5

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
    localStorage.setItem(
      CACHE_PREFIX + id,
      JSON.stringify(events.filter((event) => event.type !== "StreamingDeltaEvent" && event.type !== "delta").slice(-120)),
    )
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
  const settings = useSettings()
  const layout = useLayout()
  const { view } = useSessionLayout()
  const terminalOpen = () => view().terminal.opened()

  const [events, setEvents] = createSignal<CloudEvent[]>([])
  const [mode, setMode] = createSignal("general")
  const [error, setError] = createSignal("")
  const [status, setStatus] = createSignal("")
  const [loaded, setLoaded] = createSignal(false)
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

  let lastActivity = Date.now()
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
  // The same title a session shows at its top: the cloud's own, or what was first asked.
  const heading = createMemo(() => {
    const named = active()?.title?.trim()
    if (named) return named
    const first = turns().find((turn) => turn.user)?.user?.parts[0]
    const text = first && first.type === "text" ? first.text.trim() : ""
    return text.length > 80 ? text.slice(0, 80) + "…" : text
  })

  const reason = (cause: unknown) => {
    if (cause instanceof CloudError) {
      if (cause.status === 401 || cause.status === 403) return language.t("cloud.token.invalid")
      if (cause.status === 429) return language.t("cloud.token.rate")
      if (cause.status === 0) return language.t("cloud.token.network")
    }
    return cause instanceof Error ? cause.message : language.t("cloud.failed")
  }

  const noteStatus = (incoming: readonly CloudEvent[]) => {
    // How recent the conversation is comes from its newest event of any kind: a long
    // tool call writes no status for minutes, but its events keep the turn alive.
    const newest = incoming.reduce((latest, event) => Math.max(latest, Date.parse(event.timestamp) || 0), 0)
    const age = Date.now() - newest
    for (const event of incoming) {
      const kind = kindOf(event)
      if ((kind === "delta" || kind === "action" || kind === "observation") && age < 30_000) setRunning(true)
      if (event.type !== "status" || !event.status) continue
      // The conversation's own state wins over the last status in the log: a stopped
      // or sleeping conversation is not working, whatever its history ended on.
      const parked = /stop|paus|sleep|archiv/i.test(active()?.status ?? "")
      setRunning(!IDLE_STATUS.has(event.status.toLowerCase()) && !parked && age < SILENT_MS)
    }
  }

  const append = (incoming: readonly CloudEvent[]) => {
    if (!incoming.length) return
    lastActivity = Date.now()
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
      // A conversation that was already running when it was opened has more history
      // than one page, and the newest-first first page can arrive without the turns
      // that came before it. Asking again with a wider page is what fills the view
      // instead of leaving an empty screen on a conversation that clearly has history.
      const head = await readEvents(key, id, { limit: PAGE_SIZE })
      const page = head.events.length === 0 ? await readEvents(key, id, { limit: 500 }) : head
      if (run !== generation) return
      let all = page.events
      let next = page.nextPageId
      // Open on the last few things the person said, with the answers, thinking and tool
      // work that followed, even when the newest page is mostly tool chatter.
      for (let i = 0; i < 6 && next; i++) {
        if (buildTurns(all).filter((turn) => turn.user).length >= RECENT_USER_TURNS) break
        const older = await readEvents(key, id, { pageId: next, limit: PAGE_SIZE })
        if (run !== generation) return
        const known = new Set(all.map((event) => event.id))
        all = [...older.events.filter((event) => !known.has(event.id)), ...all]
        next = older.nextPageId
      }
      setEvents(all)
      setOlderPage(next)
      noteStatus(page.events)
      writeCache(id, all)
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
      const before = scroller?.scrollHeight ?? 0
      stick = false
      setEvents(merged)
      writeCache(id, merged)
      requestAnimationFrame(() => {
        if (scroller) scroller.scrollTop += scroller.scrollHeight - before
      })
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
      append(page.events)
      cursor = page.events.at(-1)?.timestamp ?? cursor
      fails = 0
    } catch {
      fails += 1
    }
  }

  // Every token as the model writes it. The log read below carries what settles; this
  // carries the words in between. It never moves the log's cursor, because its events
  // are stamped now and the settled ones they precede are not.
  const live = async (key: string, id: string, signal: AbortSignal) => {
    let wait = 1500
    while (!signal.aborted && conversationID() === id) {
      const access = await agentAccess(key, id)
      if (signal.aborted) return
      if (!access) {
        await new Promise((resolve) => setTimeout(resolve, wait))
        wait = Math.min(wait * 2, 15000)
        continue
      }
      await new Promise<void>((resolve) => {
        const socket = openLive(access, id, {
          onEvent: (event) => append([event]),
          onClose: () => resolve(),
        })
        if (!socket) return resolve()
        signal.addEventListener("abort", () => (socket.close(), resolve()), { once: true })
      })
      await new Promise((resolve) => setTimeout(resolve, wait))
    }
  }

  const follow = async (id: string) => {
    const key = cloud.token()
    if (!key) return
    controller?.abort()
    const next = new AbortController()
    controller = next
    let wait = 800
    void live(key, id, next.signal)
    while (!next.signal.aborted && conversationID() === id) {
      const streamed = await streamEvents(
        key,
        id,
        { after: cursor || undefined, limit: 100 },
        (event) => {
          append([event])
          cursor = event.timestamp || cursor
        },
        next.signal,
      )
      if (next.signal.aborted || conversationID() !== id) return
      // A gateway that does not answer with `text/event-stream`, or a stream that
      // dropped, is read the same way every other path reads it: the events
      // endpoint from the cursor. This loop used to leave on the first `false`, so a
      // gateway without server-sent events left the page frozen on whatever it had
      // and the reply only appeared after a reload.
      if (!streamed) {
        await refresh()
        wait = Math.min(wait * 2, 5000)
      } else {
        wait = 800
      }
      await new Promise((resolve) => setTimeout(resolve, wait))
    }
  }

  const submit = async () => {
    const key = cloud.token()
    const content = draftText()
    if (!key || !content || running()) return
    draft.reset()
    setError("")
    setStatus("")
    setRunning(true)
    lastActivity = Date.now()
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
        const created = await createConversation(key, {
          title: content.slice(0, 60),
          wait_seconds: 180,
          system_message_suffix: CloudContract.pageSuffix({
            cloudOrigin: CLOUD_APP_URL,
            language: language.locale(),
            mode: mode(),
          }),
          model: CLOUD_MODEL,
        })
        rememberConversation(created.id)
        id = created.id
        navigate(`/cloud/${encodeURIComponent(id)}`, { replace: true })
      }
      // The suffix was set when the conversation was created; only the per-turn
      // facts ride the message, as one hidden line.
      const hidden =
        CloudContract.turnContextPrefix({
          now: Date.now(),
          mode: mode(),
          agent: mode(),
          model: active()?.model || undefined,
        })
      await sendMessage(key, id, hidden + content, false, mode())
      setStatus("")
      void follow(id)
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
      // The model belongs to the conversation: a new one picks from the cloud's models,
      // and once it exists it shows the one model it was created with and nothing else.
      model: {
        options: () => {
          const fixed = active()?.model
          const id = fixed && fixed !== "auto" ? fixed : CLOUD_MODEL
          return [{ id, label: modelLabel(id), locked: true }]
        },
        current: () => {
          const fixed = active()?.model
          return fixed && fixed !== "auto" ? fixed : CLOUD_MODEL
        },
        onSelect: () => {},
      },
      submit: {
        stopping: () => running(),
        working: running,
        onSubmit: () => void submit(),
        onStop: () => {
          const key = cloud.token()
          const id = conversationID()
          setRunning(false)
          // The turn runs in the cloud, so closing the local feed would only hide it.
          if (key && id) void stopTurn(key, id).catch((cause) => setError(reason(cause)))
        },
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

  createEffect(
    on(
      () => active()?.status ?? "",
      (value) => {
        if (!/^(running|working|active)/i.test(value)) return
        lastActivity = Date.now()
        setRunning(true)
      },
    ),
  )

  // The page stays on the newest words while the person has not scrolled away, and
  // older history is added above without moving what is being read.
  let scroller: HTMLDivElement | undefined
  let stick = true
  const toBottom = () =>
    requestAnimationFrame(() => {
      if (scroller) scroller.scrollTop = scroller.scrollHeight
    })
  createEffect(
    on(
      () => [events().length, events().at(-1)?.text.length ?? 0] as const,
      () => {
        if (stick) toBottom()
      },
    ),
  )
  createEffect(
    on(
      () => [conversationID(), loaded()] as const,
      ([, ready]) => {
        if (!ready) return
        stick = true
        toBottom()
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
      if (running() && Date.now() - lastActivity > SILENT_MS) setRunning(false)
      if (fails >= 3) return
      void refresh()
    }, 5000)
    const poll = setInterval(() => {
      if (typeof document === "object" && document.visibilityState !== "visible") return
      if (cloud.connected()) void cloud.refresh()
    }, 8000)
    onCleanup(() => {
      clearInterval(timer)
      clearInterval(poll)
      controller?.abort()
    })
  })

  const onScroll = (event: Event & { currentTarget: HTMLDivElement }) => {
    const el = event.currentTarget
    stick = el.scrollHeight - el.scrollTop - el.clientHeight < 120
    if (el.scrollTop > 40) return
    void loadOlder()
  }

  const titlebarRight = useTitlebarRightMount()
  const previewOn = () => getPreviewActive()()
  const browserOn = () => getBrowserActive()()
  const toggleTerminal = () => view().terminal.toggle()
  const [changesOpen, setChangesOpen] = createSignal(false)
  // The files the agent wrote or edited, read from its tool calls.
  const changes = createMemo(() => {
    const seen = new Map<string, number>()
    for (const event of events()) {
      if (!event.tool || !event.args) continue
      if (!/edit|write|create|replace|patch|insert/i.test(event.tool)) continue
      const file = ["path", "file_path", "filePath", "file", "filename"]
        .map((key) => event.args?.[key])
        .find((value): value is string => typeof value === "string" && !!value)
      if (file) seen.set(file, (seen.get(file) ?? 0) + 1)
    }
    return [...seen.entries()]
  })


  return (
    <div class="relative flex size-full min-h-0 gap-2 overflow-hidden bg-v2-background-bg-base p-2 text-v2-text-text-base">
     <div class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl bg-v2-background-bg-base">
      <AIEyesBackdrop active={running()} />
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
        <div class="flex h-12 w-full shrink-0 items-center gap-2 px-4">
          <h1 class="min-w-0 flex-1 truncate rounded-[6px] px-2 py-1 text-[13px] font-[530] leading-4 tracking-[-0.04px] text-v2-text-text-base">
            {heading()}
          </h1>
        </div>
        <Show when={titlebarRight()}>
          {(mount) => (
            <Portal mount={mount()}>
              <SessionHeaderV2Actions
                state={{
                  previewLabel: language.t("command.preview.toggle"),
                  previewVisible: true,
                  previewOpened: previewOn(),
                  onPreviewToggle: () => view().previewPanel.toggle(),
                  browserVisible: true,
                  browserOpened: browserOn(),
                  onBrowserToggle: () => view().browserPanel.toggle(),
                  onOpenSubscription: () => {},
                  statusVisible: true,
                  serverStatus: true,
                  reviewHidden: false,
                  terminalOpened: terminalOpen(),
                  onTerminalToggle: toggleTerminal,
                  reviewOpened: changesOpen(),
                  onReviewToggle: () => setChangesOpen(!changesOpen()),
                }}
              />
            </Portal>
          )}
        </Show>
        <div ref={scroller} class="min-h-0 flex-1 overflow-y-auto px-4 pb-32" onScroll={onScroll}>
          <div class="mx-auto flex w-full max-w-3xl flex-col gap-6">
            <Show when={pulling()}>
              <p class="text-center text-[11px] text-v2-text-text-faint">{language.t("cloud.loading.older")}</p>
            </Show>
            <DataProvider data={emptyData} directory="">
              <For each={turns()}>
                {(turn, index) => (
                  <>
                    <Show when={turn.user}>
                      {(user) => <Message message={user().message} parts={user().parts} />}
                    </Show>
                    <TurnView
                      turn={turn}
                      showThinking={settings.general.showReasoningSummaries()}
                      live={running() && index() === turns().length - 1}
                    />
                  </>
                )}
              </For>
            </DataProvider>
            <Show when={running() && settings.general.showReasoningSummaries() && (turns().at(-1)?.assistant.parts.length ?? 0) === 0}>
              <ThinkingLine live />
            </Show>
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
      <Show when={changesOpen()}>
        <div class="flex h-full min-w-[260px] max-w-[30%] flex-col overflow-hidden rounded-xl bg-v2-background-bg-base" style={{ width: "300px" }}>
          <h2 class="px-4 py-3 text-[13px] font-medium">{language.t("command.review.toggle")}</h2>
          <div class="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
            <Show
              when={changes().length > 0}
              fallback={<p class="px-2 text-xs text-v2-text-text-faint">{language.t("cloud.changes.empty")}</p>}
            >
              <For each={changes()}>
                {([file, count]) => (
                  <div class="flex items-center gap-2 rounded-md px-2 py-1.5 text-[12px] hover:bg-v2-overlay-simple-overlay-hover">
                    <span class="min-w-0 flex-1 truncate" title={file}>{file}</span>
                    <span class="shrink-0 text-v2-text-text-faint">{count}</span>
                  </div>
                )}
              </For>
            </Show>
          </div>
        </div>
      </Show>
      <Show when={previewOn() || browserOn()}>
        <div class="h-full min-w-[320px] flex-1 overflow-hidden rounded-xl bg-v2-background-bg-base" style={{ "max-width": "46%" }}>
          <Show when={previewOn()}>
            <SitePreview />
          </Show>
          <Show when={browserOn()}>
            <BrowserPanel />
          </Show>
        </div>
      </Show>
      <Show when={terminalOpen()}>
        <div
          class="h-full min-w-[280px] flex flex-[0_1_auto]"
          style={{ width: `${layout.terminal.width()}px`, "max-width": previewOn() || browserOn() ? "36%" : "50%" }}
        >
          <TerminalPanelV2 />
        </div>
      </Show>
    </div>
  )
}
