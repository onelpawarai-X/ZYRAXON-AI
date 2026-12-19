// Copyright (c) 2026 onelpawarai. All rights reserved.

import { createSignal, Show } from "solid-js"
import { useDialog } from "@zyraxon-ai/ui/context/dialog"
import { ButtonV2 } from "@zyraxon-ai/ui/v2/button-v2"
import { useLanguage } from "@/context/language"
import { useCloudConversations } from "@/context/cloud-conversations"
import { CLOUD_DASHBOARD_URL, CloudError } from "@/utils/cloud-client"

/** Ask for the cloud token and keep it only after the cloud accepts it. */
export function DialogCloudConnect(props: { onConnected?: () => void }) {
  const dialog = useDialog()
  const language = useLanguage()
  const cloud = useCloudConversations()
  const [token, setToken] = createSignal("")
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal("")

  const reason = (cause: unknown) => {
    if (cause instanceof CloudError) {
      if (cause.status === 401 || cause.status === 403) return language.t("cloud.token.invalid")
      if (cause.status === 429) return language.t("cloud.token.rate")
      if (cause.status === 0) return language.t("cloud.token.network")
    }
    return cause instanceof Error ? cause.message : language.t("cloud.token.invalid")
  }

  const submit = async () => {
    const key = token().trim()
    if (!key) {
      setError(language.t("cloud.token.missing"))
      return
    }
    setBusy(true)
    setError("")
    try {
      await cloud.connect(key)
      props.onConnected?.()
      dialog.close()
    } catch (cause) {
      setError(reason(cause))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      class="w-full max-w-md rounded-xl border border-v2-border-border-weak bg-v2-background-bg-base p-5 text-v2-text-text-base"
      style={{ "pointer-events": "auto" }}
    >
      <h2 class="text-[15px] font-medium text-v2-text-text-base">{language.t("cloud.connect.title")}</h2>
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
        value={token()}
        autofocus
        onInput={(event) => setToken(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") void submit()
        }}
      />
      <Show when={error()}>
        <p class="mt-2 text-xs text-red-500">{error()}</p>
      </Show>
      <div class="mt-4 flex items-center justify-end gap-2">
        <ButtonV2 size="small" variant="ghost" onClick={() => dialog.close()}>
          {language.t("session.kind.cancel")}
        </ButtonV2>
        <ButtonV2 size="small" variant="neutral" disabled={busy()} onClick={() => void submit()}>
          {busy() ? language.t("cloud.connect.busy") : language.t("cloud.connect.action")}
        </ButtonV2>
      </div>
    </div>
  )
}
