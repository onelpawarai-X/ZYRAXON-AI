// Copyright (c) 2026 onelpawarai. All rights reserved.

import { createEffect, createSignal, For, on, onCleanup, onMount, Show } from "solid-js"
import { TextAttributes } from "@opentui/core"
import * as CloudClient from "@zyraxon-ai/core/cloud/client"
import * as CloudContract from "@zyraxon-ai/core/cloud/contract"
import type { CloudEvent } from "@zyraxon-ai/core/cloud/events"
import { useRouteData, useRoute } from "../context/route"
import { useKV } from "../context/kv"
import { useDialog } from "../ui/dialog"
import { DialogPrompt } from "../ui/dialog-prompt"
import { useTheme } from "../context/theme"
import { useToast } from "../ui/toast"
import { DialogCloudConversations } from "../component/dialog-cloud-conversations"
import { cloudToken } from "../cloud/token"
import { DialogCloudMode } from "../component/dialog-cloud-mode"
import { DialogCloudModels } from "../component/dialog-cloud-models"

function eventLabel(event: CloudEvent) {
  switch (event.kind) {
    case "message":
      return event.role === "user" ? "you" : event.role || "assistant"
    case "delta":
      return "assistant"
    case "action":
      return event.name || "tool"
    case "observation":
      return event.name || "tool result"
    case "status":
      return "status"
    case "error":
      return "error"
    default:
      return "event"
  }
}

function eventText(event: CloudEvent) {
  switch (event.kind) {
    case "message":
      return CloudContract.stripTurnContext(event.text)
    case "delta":
      return CloudContract.stripTurnContext(event.text)
    case "action":
      return event.say || event.thinking || event.name
    case "observation":
      return event.text
    case "status":
      return event.value
    case "error":
      return [event.code, event.detail].filter(Boolean).join(": ")
    default:
      return "raw" in event ? event.raw : ""
  }
}

let activeSend: (() => void) | undefined

/** The command palette's "Send cloud message" reaches the open conversation here. */
export function sendActiveConversation() {
  activeSend?.()
}

export function Conversation() {
  const route = useRouteData("conversation")
  const navigate = useRoute()
  const dialog = useDialog()
  const kv = useKV()
  const { theme } = useTheme()
  const toast = useToast()
  const [conversation, setConversation] = createSignal<CloudClient.CloudConversation>()
  const [events, setEvents] = createSignal<CloudEvent[]>([])
  const [error, setError] = createSignal<string>()
  const [loading, setLoading] = createSignal(true)
  let cursor = ""
  let disposed = false
  let timer: ReturnType<typeof setInterval> | undefined

  const token = () => cloudToken(kv)
  const mode = () => String(kv.get("cloud.mode", "general") ?? "general")

  const load = async () => {
    const id = route.conversationID
    const key = token()
    if (!id || !key) {
      setLoading(false)
      if (!id) dialog.replace(() => <DialogCloudConversations />)
      else setError("Set a cloud token to open this conversation.")
      return
    }
    setLoading(true)
    setError(undefined)
    try {
      const current = await CloudClient.getConversation(key, id)
      if (!current) {
        setError("That conversation no longer exists.")
        return
      }
      setConversation(current)
      const page = await CloudClient.readEvents(key, current, { limit: 100 })
      cursor = page.cursor
      setEvents(page.events)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setLoading(false)
    }
  }

  const refresh = async () => {
    const current = conversation()
    if (!current || disposed) return
    try {
      const page = await CloudClient.readEvents(token(), current, { after: cursor, limit: 60 })
      if (page.events.length === 0) return
      cursor = page.cursor
      setEvents((previous) => {
        const seen = new Set(previous.map((event) => event.id))
        return [...previous, ...page.events.filter((event) => !seen.has(event.id))]
      })
    } catch {
      // A polling failure is not worth a toast; the next tick retries.
    }
  }

  const send = async () => {
    const current = conversation()
    if (!current) return
    const value = await DialogPrompt.show(dialog, "Cloud message", {
      placeholder: "Write a message…",
      description: () => (
        <text>
          Mode: {mode()} · Model: {current.llmModel || "cloud"}
        </text>
      ),
    })
    dialog.clear()
    if (!value?.trim()) return
    try {
      await CloudClient.sendMessage(token(), current, value.trim(), mode())
      await refresh()
    } catch (cause) {
      toast.show({
        variant: "error",
        title: "Cloud send failed",
        message: cause instanceof Error ? cause.message : String(cause),
      })
    }
  }

  onMount(() => {
    activeSend = () => void send()
    void load()
    timer = setInterval(() => void refresh(), 2500)
  })

  createEffect(
    on(
      () => route.conversationID,
      () => void load(),
    ),
  )

  onCleanup(() => {
    disposed = true
    activeSend = undefined
    if (timer) clearInterval(timer)
  })

  return (
    <box flexDirection="column" flexGrow={1} minHeight={0} paddingLeft={2} paddingRight={2} paddingTop={1}>
      <box flexDirection="row" justifyContent="space-between" flexShrink={0}>
        <text attributes={TextAttributes.BOLD} fg={theme.text}>
          {conversation()?.title || "Cloud conversation"}
        </text>
        <text fg={theme.textMuted} onMouseUp={() => dialog.replace(() => <DialogCloudConversations />)}>
          conversations
        </text>
      </box>

      <box flexDirection="row" gap={2} flexShrink={0} paddingTop={1}>
        <text fg={theme.textMuted}>Model</text>
        <text fg={theme.text}>{conversation()?.llmModel || "—"}</text>
        <text fg={theme.textMuted}>·</text>
        <text fg={theme.textMuted}>Mode</text>
        <text fg={theme.text}>{mode()}</text>
        <Show when={conversation()?.sandboxId}>
          <text fg={theme.textMuted}>·</text>
          <text fg={theme.textMuted}>ready</text>
        </Show>
      </box>

      <Show when={error()}>
        <text fg={theme.error} paddingTop={1}>
          {error()}
        </text>
      </Show>

      <scrollbox flexGrow={1} minHeight={0} paddingTop={1} paddingBottom={1}>
        <Show when={!loading() && events().length === 0}>
          <text fg={theme.textMuted}>No messages yet. Send the first one below.</text>
        </Show>
        <For each={events()}>
          {(event) => (
            <box flexDirection="column" paddingBottom={1}>
              <text fg={event.kind === "message" && event.role === "user" ? theme.text : theme.textMuted}>
                {eventLabel(event)}
              </text>
              <Show when={eventText(event)}>
                <text fg={event.kind === "error" ? theme.error : theme.text}>{eventText(event)}</text>
              </Show>
            </box>
          )}
        </For>
      </scrollbox>

      <box flexDirection="row" gap={2} flexShrink={0} paddingBottom={1}>
        <text fg={theme.text} onMouseUp={() => void send()}>
          message
        </text>
        <text fg={theme.textMuted}>·</text>
        <text fg={theme.textMuted} onMouseUp={() => dialog.replace(() => <DialogCloudMode />)}>
          mode
        </text>
        <text fg={theme.textMuted}>·</text>
        <text fg={theme.textMuted} onMouseUp={() => dialog.replace(() => <DialogCloudModels />)}>
          new conversation
        </text>
        <text fg={theme.textMuted}>·</text>
        <text fg={theme.textMuted} onMouseUp={() => navigate.navigate({ type: "home" })}>
          session
        </text>
      </box>
    </box>
  )
}
