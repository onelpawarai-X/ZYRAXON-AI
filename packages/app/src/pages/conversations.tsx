// Copyright (c) 2026 onelpawarai. All rights reserved.

import { For, Show, createEffect, createMemo, createSignal, on, onCleanup, onMount } from "solid-js"
import { useNavigate, useParams } from "@solidjs/router"
import { IconButtonV2 } from "@zyraxon-ai/ui/v2/icon-button-v2"
import { Icon as IconV2 } from "@zyraxon-ai/ui/v2/icon"
import { useDialog } from "@zyraxon-ai/ui/context/dialog"
import { useLanguage } from "@/context/language"
import { useCloudConversations } from "@/context/cloud-conversations"
import { DialogCloudConnect } from "@/components/cloud-connect-dialog"
import {
  CloudError,
  type CloudConversation,
  type CloudEvent,
  createConversation,
  readEvents,
  sendMessage,
  streamEvents,
  stripTurnContext,
} from "@/utils/cloud-client"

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
 * Cloud conversations use the same session shell and chat surface as local
 * sessions. The only difference is where the turn is stored.
 */
export default function ConversationsPage() {
  const params = useParams<{ id?: string }>()
  const navigate = useNavigate()
  const language = useLanguage()
  const cloud = useCloudConversations()
  const dialog = useDialog()

  const [error, setError] = createSignal("")
  const [events, setEvents] = createSignal<CloudEvent[]>([])
  const [draft, setDraft] = createSignal("")
  const [mode, setMode] = createSignal("general")
  const [status, setStatus] = createSignal("")
  const [loaded, setLoaded] = createSignal(false)
  const [asleep, setAsleep] = createSignal(false)
  const [sending, setSending] = createSignal(false)
  const [live, setLive] = createSignal(false)

  let cursor = ""
  let generation = 0
  let streamController: AbortController | undefined

  const conversationID = () => (params.id && params.id !== "new" ? params.id : "")

  const active = createMemo<CloudConversation | undefined>(() => {
    const id = conversationID()
    if (!id) return undefined
    return (
      cloud.conversations().find((conversation) => conversation.id === id) ?? {
        id,
        title: "",
        status: "",
        model: "",
        createdAt: "",
        updatedAt: "",
      }
    )
  })

  const reason = (cause: unknown) => {
    if (cause instanceof CloudError) {
      if (cause.status === 401 || cause.status === 403) return language.t("cloud.token.invalid")
      if (cause.status === 429) return language.t("cloud.token.rate")
      if (cause.status === 0) return language.t("cloud.token.network")
    }
    return cause instanceof Error ? cause.message : language.t("cloud.failed")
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
    } catch (cause) {
      if (run === generation) setError(reason(cause))
    } finally {
      if (run === generation) setLoaded(true)
    }
  }

  const append = (incoming: CloudEvent[]) => {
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

  const refresh = async () => {
    const id = conversationID()
    const key = cloud.token()
    if (!id || !key) return
    try {
      const page = await readEvents(key, id, { after: cursor || undefined, limit: 100 })
      setAsleep(page.asleep)
      append(page.events)
      cursor = page.events.at(-1)?.timestamp ?? cursor
    } catch {
      // Keep the last good view; the next poll can recover.
    }
  }

  const stream = async (id: string) => {
    const key = cloud.token()
    if (!key) return
    streamController?.abort()
    const controller = new AbortController()
    streamController = controller
    while (!controller.signal.aborted && conversationID() === id && cloud.connected()) {
      const ok = await streamEvents(
        key,
        id,
        { after: cursor || undefined, limit: 100 },
        (event) => {
          append([event])
          cursor = event.timestamp || cursor
        },
        controller.signal,
      )
      if (!ok) {
        setLive(false)
        return
      }
      setLive(true)
      await new Promise((resolve) => setTimeout(resolve, 400))
    }
  }

  const submit = async () => {
    const key = cloud.token()
    const content = draft().trim()
    if (!key || !content || sending()) return
    setDraft("")
    setError("")
    setStatus("Sending…")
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
        navigate(`/conversations/${encodeURIComponent(id)}`, { replace: true })
      }
      await sendMessage(key, id, content, false, mode())
      setStatus("Streaming…")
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
        streamController?.abort()
        setLive(false)
        if (!connected || !id) {
          generation += 1
          setEvents([])
          setLoaded(true)
          return
        }
        void (async () => {
          await load(id)
          if (conversationID() === id && cloud.connected()) void stream(id)
        })()
      },
    ),
  )

  onMount(() => {
    if (cloud.connected()) void cloud.refresh()
    const timer = setInterval(() => {
      if (typeof document === "object" && document.visibilityState !== "visible") return
      if (live()) return
      void refresh()
    }, 300)
    onCleanup(() => {
      clearInterval(timer)
      streamController?.abort()
    })
  })

  const visibleEvents = createMemo(() =>
    events()
      .map((event) => ({ ...event, text: stripTurnContext(event.text) }))
      .filter((event) => event.text || event.tool),
  )

  return (
    <div class="relative size-full overflow-hidden flex flex-col p-2">
      <div class="flex-1 min-h-0 flex flex-col overflow-hidden rounded-[10px] bg-v2-background-bg-base text-v2-text-text-base shadow-[var(--v2-elevation-raised)]">
      <div class="flex shrink-0 items-center gap-3 border-b border-v2-border-border-weak px-4 py-3">
        <div class="min-w-0 flex-1">
          <div class="truncate text-sm font-medium">
            {active()?.title || (conversationID() ? "Conversation" : "New conversation")}
          </div>
          <div class="mt-0.5 flex min-w-0 gap-2 truncate text-[11px] opacity-60">
            <Show when={active()?.model}>
              <span>Model: {active()?.model}</span>
            </Show>
            <Show when={active()?.status}>
              <span>Status: {active()?.status}</span>
            </Show>
            <Show when={!cloud.connected()}>
              <span>Cloud not connected</span>
            </Show>
          </div>
        </div>
        <IconButtonV2
          type="button"
          variant="ghost-muted"
          size="small"
          icon={<IconV2 name="close" size="small" />}
          aria-label="Close conversation"
          onClick={() => navigate("/")}
        />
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
          <div class="mx-auto flex w-full max-w-3xl flex-col gap-4">
            <Show when={loaded() && visibleEvents().length === 0}>
              <p class="rounded-lg border border-dashed border-v2-border-border-weak px-3 py-2 text-xs opacity-70">
                {asleep() ? language.t("cloud.asleep") : language.t("cloud.empty")}
              </p>
            </Show>
            <For each={visibleEvents()}>
              {(event) => (
                <div class="flex" classList={{ "justify-end": event.role === "user" }}>
                  <div
                    classList={{
                      "max-w-[85%] rounded-2xl px-3 py-2 text-sm": true,
                      "bg-v2-background-bg-layer-02": event.role === "user",
                      "text-v2-text-text-base": true,
                    }}
                  >
                    <Show when={event.role !== "user"}>
                      <div class="mb-1 text-[10px] uppercase tracking-wide opacity-50">
                        {event.role || event.type}
                      </div>
                    </Show>
                    <div class="whitespace-pre-wrap break-words">{event.text || event.tool}</div>
                  </div>
                </div>
              )}
            </For>
          </div>
        </div>

        <div class="shrink-0 border-t border-v2-border-border-weak px-4 py-3">
          <div class="mx-auto flex w-full max-w-3xl flex-col gap-2">
            <div class="flex items-center gap-2">
              <select
                class="rounded-md border border-v2-border-border-weak bg-transparent px-2 py-1 text-xs outline-none"
                value={mode()}
                onChange={(event) => setMode(event.currentTarget.value)}
              >
                <For each={MODES}>{(item) => <option value={item.id}>{item.name}</option>}</For>
              </select>
              <span class="min-w-0 flex-1 truncate text-xs opacity-60">{status() || error()}</span>
            </div>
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
              <div class="mt-1 flex items-center justify-end">
                <button
                  type="button"
                  class="rounded-md bg-v2-background-bg-inverse px-3 py-1.5 text-xs text-v2-text-text-inverse disabled:opacity-40"
                  disabled={!draft().trim() || sending()}
                  onClick={() => void submit()}
                >
                  {sending() ? "Sending…" : language.t("cloud.send")}
                </button>
              </div>
            </div>
            <Show when={error()}>
              <p class="text-xs text-red-500">{error()}</p>
            </Show>
          </div>
        </div>
      </Show>
      </div>
    </div>
  )
}
