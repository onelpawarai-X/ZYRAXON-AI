// Copyright (c) 2026 onelpawarai. All rights reserved.

import { For, Show, createEffect, createMemo, createSignal, on, onCleanup, onMount } from "solid-js"
import { useNavigate, useParams } from "@solidjs/router"
import { useLanguage } from "@/context/language"
import { useSettings } from "@/context/settings"
import { useCloudConversations } from "@/context/cloud-conversations"
import {
  CLOUD_APP_URL,
  CLOUD_DASHBOARD_URL,
  CloudError,
  type CloudConversation,
  type CloudEvent,
  readEvents,
  sendMessage,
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
 * The conversation-based side of ZYRAXON: every turn lives on the cloud, so a
 * conversation survives a closed window and can be picked up from any device.
 * The session-based side stays on this machine and is what `/new-session` opens.
 */
export default function ConversationsPage() {
  const params = useParams<{ id?: string }>()
  const navigate = useNavigate()
  const language = useLanguage()
  const settings = useSettings()
  const cloud = useCloudConversations()

  const [tokenDraft, setTokenDraft] = createSignal("")
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal("")
  const [events, setEvents] = createSignal<CloudEvent[]>([])
  const [draft, setDraft] = createSignal("")
  const [mode, setMode] = createSignal("general")
  const [status, setStatus] = createSignal("")
  const [loaded, setLoaded] = createSignal(false)
  const [asleep, setAsleep] = createSignal(false)

  let cursor = ""
  let generation = 0

  const active = createMemo<CloudConversation | undefined>(() => {
    const id = params.id
    if (!id) return undefined
    return (
      cloud.conversations().find((conversation) => conversation.id === id) ?? {
        id,
        title: id,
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

  const refresh = async () => {
    const id = params.id
    const key = cloud.token()
    if (!id || !key) return
    try {
      const page = await readEvents(key, id, { after: cursor || undefined, limit: 100 })
      setAsleep(page.asleep)
      if (!page.events.length) return
      setEvents((current) => {
        const seen = new Set(current.map((event) => event.id))
        return [...current, ...page.events.filter((event) => !seen.has(event.id))]
      })
      cursor = page.events.at(-1)?.timestamp ?? cursor
    } catch {
      // Keep the last good view; the next poll can recover.
    }
  }

  const connect = async () => {
    const key = tokenDraft().trim()
    if (!key) {
      setError(language.t("cloud.token.missing"))
      return
    }
    setBusy(true)
    setError("")
    try {
      const rows = await cloud.connect(key)
      setStatus(language.t("cloud.connect.connected", { count: rows.length }))
      const first = rows[0]
      if (!params.id && first) navigate(`/conversations/${encodeURIComponent(first.id)}`, { replace: true })
    } catch (cause) {
      setError(reason(cause))
    } finally {
      setBusy(false)
    }
  }

  const submit = async () => {
    const id = params.id
    const key = cloud.token()
    const content = draft().trim()
    if (!id || !key || !content) return
    setDraft("")
    setError("")
    setStatus(language.t("cloud.sending"))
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
      await sendMessage(key, id, content, false, mode())
      setStatus(language.t("cloud.sent"))
      setTimeout(() => void refresh(), 1200)
    } catch (cause) {
      setError(reason(cause))
      setStatus("")
    }
  }

  createEffect(
    on(
      () => [params.id, cloud.connected()] as const,
      ([id, connected]) => {
        if (!connected || !id) {
          generation += 1
          setEvents([])
          setLoaded(true)
          return
        }
        void load(id)
      },
    ),
  )

  createEffect(() => {
    if (!cloud.connected() || params.id) return
    const first = cloud.conversations()[0]
    if (first) navigate(`/conversations/${encodeURIComponent(first.id)}`, { replace: true })
  })

  onMount(() => {
    if (cloud.connected()) void cloud.refresh()
    const timer = setInterval(() => {
      if (typeof document === "object" && document.visibilityState !== "visible") return
      void refresh()
    }, 3000)
    onCleanup(() => clearInterval(timer))
  })

  const visibleEvents = createMemo(() =>
    events()
      .map((event) => ({ ...event, text: stripTurnContext(event.text) }))
      .filter((event) => event.text || event.tool),
  )

  return (
    <div class="flex h-full w-full min-h-0 bg-v2-background-bg-base text-v2-text-text-base">
      <Show when={cloud.connected() && !settings.general.newLayoutDesigns()}>
        <div class="flex w-64 shrink-0 flex-col border-r border-v2-border-border-weak">
          <div class="px-3 py-3 text-sm font-medium">{language.t("cloud.title")}</div>
          <div class="min-h-0 flex-1 overflow-y-auto px-2">
            <For each={cloud.conversations()}>
              {(conversation) => (
                <button
                  type="button"
                  classList={{
                    "w-full truncate rounded-md px-2 py-2 text-left text-xs": true,
                    "bg-v2-background-bg-layer-02": active()?.id === conversation.id,
                  }}
                  onClick={() => navigate(`/conversations/${encodeURIComponent(conversation.id)}`)}
                >
                  {conversation.title || conversation.id}
                </button>
              )}
            </For>
          </div>
        </div>
      </Show>

      <div class="flex min-h-0 min-w-0 flex-1 flex-col">
        <Show
          when={cloud.connected()}
          fallback={
            <div class="flex h-full items-center justify-center p-6">
              <div class="w-full max-w-md rounded-xl border border-v2-border-border-weak p-5">
                <h1 class="text-[15px] font-medium text-v2-text-text-base">{language.t("cloud.connect.title")}</h1>
                <p class="mt-1 text-xs opacity-70">{language.t("cloud.connect.description")}</p>
                <a
                  class="mt-2 inline-block text-xs underline opacity-70"
                  href={CLOUD_DASHBOARD_URL}
                  target="_blank"
                  rel="noreferrer"
                >
                  {language.t("cloud.connect.dashboard")}
                </a>
                <input
                  class="mt-3 w-full rounded-md border border-v2-border-border-weak bg-transparent px-3 py-2 text-sm outline-none"
                  placeholder={language.t("cloud.connect.placeholder")}
                  value={tokenDraft()}
                  onInput={(event) => setTokenDraft(event.currentTarget.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void connect()
                  }}
                />
                <button
                  type="button"
                  class="mt-3 w-full rounded-md bg-v2-background-bg-inverse px-3 py-2 text-sm text-v2-text-text-inverse disabled:opacity-40"
                  disabled={busy() || !tokenDraft().trim()}
                  onClick={() => void connect()}
                >
                  {busy() ? language.t("cloud.connect.busy") : language.t("cloud.connect.action")}
                </button>
                <Show when={error()}>
                  <p class="mt-2 text-xs text-red-500">{error()}</p>
                </Show>
                <Show when={status()}>
                  <p class="mt-2 text-xs opacity-70">{status()}</p>
                </Show>
              </div>
            </div>
          }
        >
          <div class="flex shrink-0 items-center gap-3 border-b border-v2-border-border-weak px-4 py-3">
            <div class="min-w-0 flex-1">
              <div class="truncate text-sm font-medium">{active()?.title || language.t("cloud.title")}</div>
              <div class="truncate text-[11px] opacity-60">
                <Show when={active()?.model}>
                  <span>{language.t("cloud.model")}: {active()?.model}</span>
                </Show>
                <Show when={active()?.status}>
                  <span class="ml-2">{language.t("cloud.status")}: {active()?.status}</span>
                </Show>
              </div>
            </div>
            <a
              class="rounded-md border border-v2-border-border-weak px-2 py-1 text-xs hover:bg-v2-background-bg-layer-02"
              href={CLOUD_APP_URL}
              target="_blank"
              rel="noreferrer"
            >
              {language.t("cloud.openApp")}
            </a>
            <button
              type="button"
              class="rounded-md border border-v2-border-border-weak px-2 py-1 text-xs hover:bg-v2-background-bg-layer-02"
              onClick={() => cloud.disconnect()}
            >
              {language.t("cloud.disconnect")}
            </button>
          </div>

          <div class="min-h-0 flex-1 overflow-y-auto p-4">
            <Show when={params.id} fallback={<p class="text-sm opacity-60">{language.t("cloud.noConversation")}</p>}>
              <Show when={loaded() && visibleEvents().length === 0}>
                <p class="mb-3 rounded-lg border border-dashed border-v2-border-border-weak px-3 py-2 text-xs opacity-70">
                  {asleep() ? language.t("cloud.asleep") : language.t("cloud.empty")}
                </p>
              </Show>
              <For each={visibleEvents()}>
                {(event) => (
                  <div
                    class="mb-3 rounded-lg border border-v2-border-border-weak px-3 py-2"
                    classList={{ "bg-v2-background-bg-layer-02": event.role === "user" }}
                  >
                    <div class="text-[10px] uppercase opacity-50">{event.role || event.type}</div>
                    <div class="whitespace-pre-wrap text-sm">{event.text || event.tool}</div>
                  </div>
                )}
              </For>
            </Show>
          </div>

          <div class="border-t border-v2-border-border-weak p-3">
            <select
              class="mb-2 w-full rounded-md border border-v2-border-border-weak bg-transparent px-2 py-1.5 text-xs outline-none"
              value={mode()}
              onChange={(event) => setMode(event.currentTarget.value)}
            >
              <For each={MODES}>{(item) => <option value={item.id}>{item.name}</option>}</For>
            </select>
            <textarea
              class="w-full resize-none rounded-md border border-v2-border-border-weak bg-transparent px-3 py-2 text-sm outline-none"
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
            <div class="mt-2 flex items-center justify-between gap-3">
              <span class="min-w-0 truncate text-xs opacity-60">{status() || error()}</span>
              <button
                type="button"
                class="rounded-md bg-v2-background-bg-inverse px-3 py-1.5 text-xs text-v2-text-text-inverse disabled:opacity-40"
                disabled={!params.id || !draft().trim()}
                onClick={() => void submit()}
              >
                {language.t("cloud.send")}
              </button>
            </div>
            <Show when={error()}>
              <p class="mt-2 text-xs text-red-500">{error()}</p>
            </Show>
            <p class="mt-2 text-[11px] opacity-50">{language.t("cloud.new.hint")}</p>
          </div>
        </Show>
      </div>
    </div>
  )
}
