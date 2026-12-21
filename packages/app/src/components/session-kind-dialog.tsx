// Copyright (c) 2026 onelpawarai. All rights reserved.

import { Dialog, DialogBody, DialogHeader, DialogTitle } from "@zyraxon-ai/ui/v2/dialog-v2"
import { useDialog } from "@zyraxon-ai/ui/context/dialog"
import { useLanguage } from "@/context/language"

/**
 * The first question ZYRAXON asks before anything is started: does this work stay
 * on this machine, or does it live in the cloud? Both choices open the same
 * session UI; only the data source changes.
 */
export function SessionKindDialog(props: { onSession: () => void; onConversation: () => void }) {
  const dialog = useDialog()
  const language = useLanguage()

  const choose = (next: () => void) => {
    dialog.close()
    next()
  }

  return (
    <Dialog>
      <DialogHeader>
        <DialogTitle>{language.t("session.kind.title")}</DialogTitle>
      </DialogHeader>
      <DialogBody class="px-4 pb-4">
        <p class="text-xs opacity-70">{language.t("session.kind.subtitle")}</p>
        <div class="mt-4 grid gap-2">
          <button
            type="button"
            data-action="start-session-mode"
            class="w-full rounded-lg border border-v2-border-border-weak px-3 py-3 text-left hover:bg-v2-background-bg-layer-02"
            onClick={() => choose(props.onSession)}
          >
            <div class="text-sm font-medium">{language.t("session.kind.session")}</div>
            <div class="text-xs opacity-70">{language.t("session.kind.session.description")}</div>
          </button>
          <button
            type="button"
            data-action="start-conversation-mode"
            class="w-full rounded-lg border border-v2-border-border-weak px-3 py-3 text-left hover:bg-v2-background-bg-layer-02"
            onClick={() => choose(props.onConversation)}
          >
            <div class="text-sm font-medium">{language.t("session.kind.conversation")}</div>
            <div class="text-xs opacity-70">{language.t("session.kind.conversation.description")}</div>
          </button>
        </div>
      </DialogBody>
    </Dialog>
  )
}
