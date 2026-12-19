// Copyright (c) 2026 onelpawarai. All rights reserved.

import { createSignal, onCleanup, onMount } from "solid-js"
import { createSimpleContext } from "@zyraxon-ai/ui/context"
import {
  type CloudConversation,
  listConversations,
  readToken,
  writeToken,
} from "@/utils/cloud-client"

/**
 * One owner for the cloud account's conversation list.
 *
 * The sidebar and the conversation page both need the same rows, and the page
 * used to fetch them itself. Keeping them here means a connect, a refresh or a
 * disconnect updates every surface at once, and the list is fetched once per
 * interval instead of once per component.
 */
export const { use: useCloudConversations, provider: CloudConversationsProvider } = createSimpleContext({
  name: "CloudConversations",
  gate: false,
  init: () => {
    const [token, setToken] = createSignal(readToken())
    const [conversations, setConversations] = createSignal<CloudConversation[]>([])
    const [loading, setLoading] = createSignal(false)
    const [error, setError] = createSignal("")

    let alive = true
    let timer: ReturnType<typeof setInterval> | undefined

    const refresh = async () => {
      const key = token()
      if (!key) return
      setLoading(true)
      try {
        const rows = await listConversations(key)
        if (!alive) return
        setConversations(rows)
        setError("")
      } catch (cause) {
        if (!alive) return
        setError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        if (alive) setLoading(false)
      }
    }

    const connect = async (key: string) => {
      const rows = await listConversations(key)
      writeToken(key)
      setToken(key)
      setConversations(rows)
      setError("")
      return rows
    }

    const disconnect = () => {
      writeToken("")
      setToken("")
      setConversations([])
      setError("")
    }

    onMount(() => {
      if (token()) void refresh()
      // The sidebar is visible for the whole session, so a slow poll keeps it
      // current without competing with the app's own work. A hidden window does
      // not poll at all.
      timer = setInterval(() => {
        if (typeof document === "object" && document.visibilityState !== "visible") return
        void refresh()
      }, 20_000)
    })

    onCleanup(() => {
      alive = false
      if (timer) clearInterval(timer)
    })

    return {
      token,
      conversations,
      loading,
      error,
      connected: () => token().length > 0,
      refresh,
      connect,
      disconnect,
    }
  },
})
