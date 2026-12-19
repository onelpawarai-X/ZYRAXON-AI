// Copyright (c) 2026 onelpawarai. All rights reserved.

import type { JSX } from "solid-js"
import { useLanguage } from "@/context/language"

/**
 * The first question ZYRAXON asks before anything is started: does this work stay
 * on this machine, or does it live in the cloud? A session runs locally and shows
 * up in the session list; a conversation runs on the cloud and is reached with a
 * token from any device.
 */
export function SessionKindDialog(props: {
  onSession: () => void
  onConversation: () => void
  onClose: () => void
}): JSX.Element {
  const language = useLanguage()

  return (
    <div
      class="w-full max-w-md rounded-xl border border-v2-border-border-weak bg-v2-background-bg-base p-5 text-v2-text-text-base"
      style={{ "pointer-events": "auto" }}
    >
      <h2 class="text-[15px] font-medium text-v2-text-text-base">{language.t("session.kind.title")}</h2>
      <p class="mt-1 text-xs opacity-70">{language.t("session.kind.subtitle")}</p>
      <div class="mt-4 grid gap-2">
        <button
          type="button"
          data-action="start-session-mode"
          class="w-full rounded-lg border border-v2-border-border-weak px-3 py-3 text-left hover:bg-v2-background-bg-layer-02"
          onClick={props.onSession}
        >
          <div class="text-sm font-medium">{language.t("session.kind.session")}</div>
          <div class="text-xs opacity-70">{language.t("session.kind.session.description")}</div>
        </button>
        <button
          type="button"
          data-action="start-conversation-mode"
          class="w-full rounded-lg border border-v2-border-border-weak px-3 py-3 text-left hover:bg-v2-background-bg-layer-02"
          onClick={props.onConversation}
        >
          <div class="text-sm font-medium">{language.t("session.kind.conversation")}</div>
          <div class="text-xs opacity-70">{language.t("session.kind.conversation.description")}</div>
        </button>
      </div>
      <button type="button" class="mt-4 w-full rounded-md px-3 py-2 text-xs opacity-60" onClick={props.onClose}>
        {language.t("session.kind.cancel")}
      </button>
    </div>
  )
}
