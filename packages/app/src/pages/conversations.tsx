// Copyright (c) 2026 onelpawarai. All rights reserved.

import { For, Show, createEffect, createMemo, createSignal, on, onCleanup, onMount } from "solid-js"
import { useNavigate, useParams } from "@solidjs/router"
import { useDialog } from "@zyraxon-ai/ui/context/dialog"
import { useLanguage } from "@/context/language"
import { useCloudConversations } from "@/context/cloud-conversations"
import { useLocal } from "@/context/local"
import { usePrompt } from "@/context/prompt"
import { useServerSync } from "@/context/server-sync"
import { DialogCloudConnect } from "@/components/cloud-connect-dialog"
import { NewSessionDesignView } from "@/components/session"
import { PromptInputV2Composer, usePromptInputV2Controller } from "@/components/prompt-input-v2"
import { createPromptInputController } from "@/pages/session/composer"
import { createPromptModelSelection } from "@/pages/session/composer/prompt-model-selection"
import { NEW_SESSION_CONTENT_WIDTH } from "@/pages/session/new-session-layout"
import { useSessionKey } from "@/pages/session/session-layout"
import { useComposerCommands } from "@/pages/session/use-composer-commands"
import {
  CloudError,
  type CloudEvent,
  createConversation,
  readEvents,
  sendMessage,
  streamEvents,
  stripTurnContext,
} from "@/utils/cloud-client"

/**
 * Cloud conversations are the same session surface as a local session. The
 * composer, the empty state and the panel are the ones used by `/new-session`;
 * only the turn storage changes.
 */
export default function ConversationsPage() {
  const params = useParams<{ id?: string }>()
  const navigate = useNavigate()
  const language = useLanguage()
  const cloud = useCloudConversations()
  const dialog = useDialog()
  const prompt = usePrompt()
  const local = useLocal()
  const route = useSessionKey()
  const serverSync = useServerSync()

  const [error, setError] = createSignal("")
  const [events, setEvents] = createSignal<CloudEvent[]>([])
  const [status, setStatus] = createSignal("")
  const [loaded, setLoaded] = createSignal(false)
  const [asleep, setAsleep] = createSignal(false)
  const [sending, setSending] = createSignal(false)
  const [live, setLive] = createSignal(false)

  let cursor = ""
  let generation = 0
  let streamController: AbortController | undefined

  const conversationID = () => (params.id && params.id !== "new" ? params.id : "")

  const model = createPromptModelSelection({ agent: local.agent.current })
  useComposerCommands({ model })
  const inputController = createPromptInputController({
    sessionKey: route.sessionKey,
    sessionID: () => undefined,
    queryOptions: serverSync().queryOptions,
    model,
  })

  const reason = (cause: unknown) => {
    if (cause instanceof CloudError) {
      if (cause.status === 401 || cause.status === 403) return language.t("cloud.token.invalid")
      if (cause.status === 429) return language.t("cloud.token.rate")
      if (cause.status === 0) return language.t("cloud.token.network")
    }
    return cause instanceof Error ? cause.message : language.t("cloud.failed")
  }

  const openConnect = () => {
    dialog.show(() => <DialogCloudConnect />)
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

  async function submit() {
    const key = cloud.token()
    if (!key) {
      openConnect()
      return
    }
    const content = prompt
      .current()
      .map((part) => ("content" in part ? part.content : ""))
      .join("")
      .trim()
    if (!content || sending()) return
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
        navigate(`/conversations/${encodeURIComponent(id)}`, { replace: true })
        void cloud.refresh()
      }
      await sendMessage(key, id, content, false, local.agent.current()?.name ?? "general")
      prompt.reset()
      setStatus(language.t("cloud.streaming"))
      void refresh()
    } catch (cause) {
      setError(reason(cause))
      setStatus("")
    } finally {
      setSending(false)
    }
  }

  const promptInputController = usePromptInputV2Controller({
    get controls() {
      return inputController()
    },
    submission: {
      handleSubmit: () => void submit(),
      abort: () => {},
    },
  })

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
    else openConnect()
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

  const composer = () => <PromptInputV2Composer controller={promptInputController} />

  return (
    <Show
      when={cloud.connected()}
      fallback={
        <div class="relative size-full overflow-hidden flex flex-col">
          <div class="flex-1 min-h-0 flex flex-col gap-2 p-2">
            <div class="@container relative flex flex-col min-h-0 h-full flex-1">
              <div class="flex-1 min-h-0 overflow-hidden rounded-[10px]">
                <NewSessionDesignView>
                  <div class={NEW_SESSION_CONTENT_WIDTH}>
                    <div class="rounded-xl border border-v2-border-border-weak p-5 text-center">
                      <h2 class="text-[15px] font-medium">{language.t("cloud.connect.title")}</h2>
                      <p class="mt-1 text-xs opacity-70">{language.t("cloud.connect.description")}</p>
                      <button
                        type="button"
                        class="mt-4 rounded-md bg-v2-background-bg-inverse px-3 py-2 text-sm text-v2-text-text-inverse"
                        onClick={openConnect}
                      >
                        {language.t("cloud.connect.action")}
                      </button>
                    </div>
                  </div>
                </NewSessionDesignView>
              </div>
            </div>
          </div>
        </div>
      }
    >
      <Show
        when={conversationID()}
        fallback={
          <div class="relative size-full overflow-hidden flex flex-col">
            <div class="flex-1 min-h-0 flex flex-col gap-2 p-2">
              <div class="@container relative flex flex-col min-h-0 h-full flex-1">
                <div class="flex-1 min-h-0 overflow-hidden rounded-[10px]">
                  <NewSessionDesignView>
                    <div class={NEW_SESSION_CONTENT_WIDTH}>
                      <div class="flex flex-col gap-3">
                        {composer()}
                        <Show when={error()}>
                          <p class="text-xs text-red-500">{error()}</p>
                        </Show>
                        <Show when={status()}>
                          <p class="text-xs opacity-60">{status()}</p>
                        </Show>
                      </div>
                    </div>
                  </NewSessionDesignView>
                </div>
              </div>
            </div>
          </div>
        }
      >
        <div class="relative size-full overflow-hidden flex flex-col p-2">
          <div class="flex-1 min-h-0 flex flex-col overflow-hidden rounded-[10px] bg-v2-background-bg-base text-v2-text-text-base shadow-[var(--v2-elevation-raised)]">
            <div class="min-h-0 flex-1 overflow-y-auto px-4 py-4">
              <div class="mx-auto flex w-full max-w-[720px] flex-col gap-4">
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

            <div class="shrink-0 px-4 pb-4">
              <div class="mx-auto w-full max-w-[720px]">
                {composer()}
                <Show when={error()}>
                  <p class="mt-2 text-xs text-red-500">{error()}</p>
                </Show>
                <Show when={status()}>
                  <p class="mt-2 text-xs opacity-60">{status()}</p>
                </Show>
              </div>
            </div>
          </div>
        </div>
      </Show>
    </Show>
  )
}
