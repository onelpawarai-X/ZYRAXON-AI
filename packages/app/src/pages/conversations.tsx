// Copyright (c) 2026 onelpawarai. All rights reserved.

import { For, Show, createSignal, onCleanup, onMount } from "solid-js"
import { useNavigate, useParams } from "@solidjs/router"
import {
  type CloudConversation,
  type CloudEvent,
  createConversation,
  listConversations,
  listModels,
  readEvents,
  readToken,
  sendMessage,
  writeToken,
} from "@/utils/cloud-client"

/**
 * The conversation-based side of ZYRAXON: every turn lives on the cloud, so a
 * conversation survives a closed window and can be picked up from any device.
 * The session-based side stays on this machine and is what `/new-session` opens.
 */
export default function ConversationsPage() {
  const params = useParams<{ id?: string }>()
  const navigate = useNavigate()

  const [token, setToken] = createSignal(readToken())
  const [tokenDraft, setTokenDraft] = createSignal("")
  const [conversations, setConversations] = createSignal<CloudConversation[]>([])
  const [models, setModels] = createSignal<string[]>([])
  const [model, setModel] = createSignal("")
  const [active, setActive] = createSignal<CloudConversation | undefined>(undefined)
  const [events, setEvents] = createSignal<CloudEvent[]>([])
  const [draft, setDraft] = createSignal("")
  const [status, setStatus] = createSignal("")
  const [error, setError] = createSignal("")
  const [busy, setBusy] = createSignal(false)
  const [asleep, setAsleep] = createSignal(false)
  const [loaded, setLoaded] = createSignal(false)

  const connect = async (key: string) => {
    setError("")
    setBusy(true)
    setStatus("সংযোগ করা হচ্ছে…")
    try {
      const [listed, available] = await Promise.all([listConversations(key), listModels(key)])
      writeToken(key)
      setToken(key)
      setConversations(listed)
      setModels(available)
      setModel(available[0] ?? "")
      setStatus(`${listed.length}টি কথোপকথন পাওয়া গেছে`)
      const wanted = params.id ? listed.find((conversation) => conversation.id === params.id) : listed[0]
      if (wanted) await open(wanted)
    } catch (cause) {
      setError((cause as Error)?.message ?? "সংযোগ হয়নি")
      setStatus("")
    } finally {
      setBusy(false)
    }
  }

  const open = async (conversation: CloudConversation) => {
    setActive(conversation)
    setEvents([])
    setLoaded(false)
    navigate(`/conversations/${conversation.id}`, { replace: true })
    const page = await readEvents(token(), conversation).catch(() => undefined)
    if (page) {
      setEvents(page.events.filter((event) => event.text))
      setAsleep(page.asleep)
    }
    setLoaded(true)
  }

  const refresh = async () => {
    const conversation = active()
    if (!conversation) return
    const page = await readEvents(token(), conversation).catch(() => undefined)
    if (!page) return
    setAsleep(page.asleep)
    const fresh = page.events.filter((event) => event.text)
    if (fresh.length) setEvents(fresh)
  }

  const start = async () => {
    setError("")
    setBusy(true)
    setStatus("নতুন কথোপকথন তৈরি হচ্ছে…")
    try {
      const conversation = await createConversation(token(), "নতুন কথোপকথন", model() || undefined)
      setConversations((current) => [conversation, ...current])
      await open(conversation)
      setStatus("কথোপকথন তৈরি হয়েছে")
    } catch (cause) {
      setError((cause as Error)?.message ?? "তৈরি হয়নি")
    } finally {
      setBusy(false)
    }
  }

  const submit = async () => {
    const conversation = active()
    const content = draft().trim()
    if (!conversation || !content) return
    setDraft("")
    setError("")
    setEvents((current) => [...current, { kind: "user", id: `local-${Date.now()}`, text: content }])
    try {
      await sendMessage(token(), conversation, content)
      setStatus("বার্তা পাঠানো হয়েছে")
      setTimeout(() => void refresh(), 1500)
    } catch (cause) {
      setError((cause as Error)?.message ?? "বার্তা যায়নি")
    }
  }

  onMount(() => {
    if (token()) void connect(token())
    const timer = setInterval(() => void refresh(), 5000)
    onCleanup(() => clearInterval(timer))
  })

  onCleanup(() => setStatus(""))

  return (
    <div class="flex h-full w-full min-h-0 bg-v2-background-bg-base text-v2-text-text-base">
      <div class="w-72 shrink-0 border-r border-v2-border-border-weak flex flex-col min-h-0">
        <div class="flex items-center justify-between px-3 py-3">
          <span class="text-sm font-medium">কথোপকথন</span>
          <button
            type="button"
            class="rounded-md border border-v2-border-border-weak px-2 py-1 text-xs disabled:opacity-40"
            disabled={!token() || busy()}
            onClick={() => void start()}
          >
            নতুন
          </button>
        </div>
        <Show when={token()} fallback={<p class="px-3 text-xs opacity-60">টোকেন দিলে তালিকা আসবে</p>}>
          <div class="flex-1 overflow-y-auto px-2">
            <For each={conversations()}>
              {(conversation) => (
                <button
                  type="button"
                  classList={{
                    "w-full text-left rounded-md px-2 py-2 text-xs truncate": true,
                    "bg-v2-background-bg-layer-02": active()?.id === conversation.id,
                  }}
                  onClick={() => void open(conversation)}
                >
                  {conversation.title || conversation.id}
                </button>
              )}
            </For>
          </div>
        </Show>
        <div class="px-3 py-3 text-xs opacity-60">
          <a href="/" class="underline">
            সেশন ভিত্তিক ব্যবহারে ফিরুন
          </a>
        </div>
      </div>

      <div class="flex-1 min-w-0 flex flex-col min-h-0">
        <Show
          when={token()}
          fallback={
            <div class="flex h-full items-center justify-center p-6">
              <div class="w-full max-w-md rounded-xl border border-v2-border-border-weak p-5">
                <h1 class="text-base font-medium">কথোপকথন ভিত্তিক ব্যবহার</h1>
                <p class="mt-1 text-xs opacity-70">
                  আপনার ZYRAXON ক্লাউড টোকেন দিন। টোকেন এই যন্ত্রেই সুরক্ষিত থাকে, কেবল ক্লাউডে যায়।
                </p>
                <input
                  class="mt-3 w-full rounded-md border border-v2-border-border-weak bg-transparent px-3 py-2 text-sm outline-none"
                  placeholder="zyx_live_…"
                  value={tokenDraft()}
                  onInput={(event) => setTokenDraft(event.currentTarget.value)}
                />
                <button
                  type="button"
                  class="mt-3 w-full rounded-md bg-v2-background-bg-inverse px-3 py-2 text-sm text-v2-text-text-inverse disabled:opacity-40"
                  disabled={busy() || !tokenDraft().trim()}
                  onClick={() => void connect(tokenDraft().trim())}
                >
                  সংযোগ করুন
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
          <div class="flex-1 overflow-y-auto p-4">
            <Show when={active()} fallback={<p class="text-sm opacity-60">বাঁ দিক থেকে একটি কথোপকথন বেছে নিন।</p>}>
              <Show when={loaded() && events().length === 0}>
                <p class="mb-3 rounded-lg border border-dashed border-v2-border-border-weak px-3 py-2 text-xs opacity-70">
                  {asleep()
                    ? "এই কথোপকথন এখন ঘুমিয়ে আছে। প্রথম বার্তা পাঠালেই জেগে উঠবে, তারপর উত্তর এখানে দেখা যাবে।"
                    : "এই কথোপকথনে এখনো কোনো বার্তা নেই। নিচে লিখে পাঠান।"}
                </p>
              </Show>
              <For each={events()}>
                {(event) => (
                  <div class="mb-3 rounded-lg border border-v2-border-border-weak px-3 py-2">
                    <div class="text-[10px] uppercase opacity-50">{event.kind}</div>
                    <div class="whitespace-pre-wrap text-sm">{event.text}</div>
                  </div>
                )}
              </For>
            </Show>
          </div>
          <div class="border-t border-v2-border-border-weak p-3">
            <Show when={models().length > 0}>
              <select
                class="mb-2 rounded-md border border-v2-border-border-weak bg-transparent px-2 py-1 text-xs"
                value={model()}
                onChange={(event) => setModel(event.currentTarget.value)}
              >
                <For each={models()}>{(id) => <option value={id}>{id}</option>}</For>
              </select>
            </Show>
            <textarea
              class="w-full resize-none rounded-md border border-v2-border-border-weak bg-transparent px-3 py-2 text-sm outline-none"
              rows={3}
              placeholder="কিছু লিখুন…"
              value={draft()}
              onInput={(event) => setDraft(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault()
                  void submit()
                }
              }}
            />
            <div class="mt-2 flex items-center justify-between">
              <span class="text-xs opacity-60">{status()}</span>
              <button
                type="button"
                class="rounded-md bg-v2-background-bg-inverse px-3 py-1.5 text-xs text-v2-text-text-inverse disabled:opacity-40"
                disabled={!active() || !draft().trim()}
                onClick={() => void submit()}
              >
                পাঠান
              </button>
            </div>
            <Show when={error()}>
              <p class="mt-2 text-xs text-red-500">{error()}</p>
            </Show>
          </div>
        </Show>
      </div>
    </div>
  )
}
