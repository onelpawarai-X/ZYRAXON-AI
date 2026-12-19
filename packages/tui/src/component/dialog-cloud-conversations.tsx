// Copyright (c) 2026 onelpawarai. All rights reserved.

import { createSignal, onMount, Show } from "solid-js"
import * as CloudClient from "@zyraxon-ai/core/cloud/client"
import { DialogSelect } from "../ui/dialog-select"
import { DialogPrompt } from "../ui/dialog-prompt"
import { useDialog } from "../ui/dialog"
import { useKV } from "../context/kv"
import { useRoute } from "../context/route"
import { useTheme } from "../context/theme"
import { DialogCloudModels } from "./dialog-cloud-models"
import { cloudToken } from "../cloud/token"

export function DialogCloudConversations() {
  const dialog = useDialog()
  const kv = useKV()
  const route = useRoute()
  const { theme } = useTheme()
  const [items, setItems] = createSignal<CloudClient.CloudConversation[]>([])
  const [loading, setLoading] = createSignal(true)
  const [error, setError] = createSignal<string>()

  const load = async () => {
    const key = cloudToken(kv)
    if (!key) {
      setLoading(false)
      setError("Paste a zyx_live_ token from the ZYRAXON dashboard to list conversations.")
      return
    }
    setLoading(true)
    setError(undefined)
    try {
      setItems(await CloudClient.listConversations(key))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setLoading(false)
    }
  }

  onMount(() => void load())

  const setToken = async () => {
    const value = await DialogPrompt.show(dialog, "Cloud token", {
      placeholder: "zyx_live_…",
      description: () => <text>Stored only in this machine's TUI state. Create one in the ZYRAXON dashboard.</text>,
    })
    if (!value?.trim()) return
    kv.set("cloud.key", value.trim())
    dialog.clear()
    dialog.replace(() => <DialogCloudConversations />)
  }

  const options = () => {
    const result: Parameters<typeof DialogSelect<string>>[0]["options"] = [
      {
        title: "New cloud conversation",
        description: "Pick a model, then start",
        category: "Cloud",
        value: "new",
        onSelect: () => dialog.replace(() => <DialogCloudModels />),
      },
      {
        title: cloudToken(kv) ? "Change cloud token" : "Set cloud token",
        description: "A zyx_live_ key from the ZYRAXON dashboard",
        category: "Cloud",
        value: "token",
        onSelect: () => void setToken(),
      },
    ]
    if (loading()) {
      result.push({ title: "Loading conversations…", category: "Conversations", value: "loading", disabled: true })
    }
    if (error()) {
      result.push({
        title: "Cloud error",
        description: error(),
        category: "Conversations",
        value: "error",
        disabled: true,
      })
      result.push({
        title: "Retry",
        category: "Conversations",
        value: "retry",
        onSelect: () => void load(),
      })
    }
    for (const conversation of items()) {
      result.push({
        title: conversation.title || conversation.id,
        description: conversation.llmModel || "cloud model",
        category: "Conversations",
        value: conversation.id,
        onSelect: () => {
          route.navigate({ type: "conversation", conversationID: conversation.id })
          dialog.clear()
        },
      })
    }
    return result
  }

  return (
    <DialogSelect
      title="Cloud conversations"
      placeholder="Search conversations"
      options={options()}
      footer={
        <Show
          when={error()}
          fallback={
            <Show when={cloudToken(kv)}>
              <text>Token saved · {items().length} conversations</text>
            </Show>
          }
        >
          <text fg={theme.error}>{error()}</text>
        </Show>
      }
      actions={[
        {
          command: "conversation.new",
          title: "New conversation",
          onTrigger: () => dialog.replace(() => <DialogCloudModels />),
        },
        {
          command: "conversation.token",
          title: "Set token",
          onTrigger: () => void setToken(),
        },
      ]}
    />
  )
}
