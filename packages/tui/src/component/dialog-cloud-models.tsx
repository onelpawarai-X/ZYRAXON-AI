// Copyright (c) 2026 onelpawarai. All rights reserved.

import { createSignal, onMount, Show } from "solid-js"
import * as CloudClient from "@zyraxon-ai/core/cloud/client"
import { cliContractText } from "../cloud/contract"
import { DialogSelect } from "../ui/dialog-select"
import { DialogPrompt } from "../ui/dialog-prompt"
import { useDialog } from "../ui/dialog"
import { useKV } from "../context/kv"
import { useRoute } from "../context/route"
import { cloudToken } from "../cloud/token"

export function DialogCloudModels() {
  const dialog = useDialog()
  const kv = useKV()
  const route = useRoute()
  const [models, setModels] = createSignal<string[]>([])
  const [loading, setLoading] = createSignal(true)
  const [error, setError] = createSignal<string>()
  const [busy, setBusy] = createSignal<string>()

  const key = () => cloudToken(kv)
  const mode = () => String(kv.get("cloud.mode", "general") ?? "general")

  const load = async () => {
    const token = key()
    if (!token) {
      setLoading(false)
      setError("Set a cloud token first.")
      return
    }
    setLoading(true)
    setError(undefined)
    try {
      const list = await CloudClient.listModels(token)
      setModels(list)
      if (list.length === 0) setError("The cloud returned no models for this token.")
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setLoading(false)
    }
  }

  onMount(() => void load())

  const create = async (model: string) => {
    setBusy(model)
    try {
      const conversation = await CloudClient.createConversation(key(), {
        title: "CLI conversation",
        model,
        systemSuffix: cliContractText({ mode: mode() }),
      })
      route.navigate({ type: "conversation", conversationID: conversation.id })
      dialog.clear()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
      setBusy(undefined)
    }
  }

  const options = () => {
    if (loading()) return [{ title: "Loading cloud models…", category: "Cloud models", value: "loading", disabled: true }]
    if (error()) {
      return [
        { title: "Cloud error", description: error(), category: "Cloud models", value: "error", disabled: true },
        { title: "Retry", category: "Cloud models", value: "retry", onSelect: () => void load() },
      ]
    }
    return models().map((model) => ({
      title: model,
      description: "Cloud model",
      category: "Cloud models",
      value: model,
      onSelect: () => void create(model),
    }))
  }

  return (
    <Show when={!busy()} fallback={<DialogPrompt title="Creating cloud conversation" busy busyText={`Starting ${busy()}…`} />}>
      <DialogSelect
        title="Cloud model"
        placeholder="Search cloud models"
        options={options()}
        footer={<text>Mode: {mode()} · model is fixed when the conversation is created</text>}
      />
    </Show>
  )
}
