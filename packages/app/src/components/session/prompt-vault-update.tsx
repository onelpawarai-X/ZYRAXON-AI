// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * The prompt update pill.
 *
 * The prompts live on the website, not in this binary. The running server
 * re-downloads a copy ten minutes after it took it, so a session that stays open
 * for days still ends up with the current text. This pill is the same refresh on
 * demand: it appears when the vault holds something newer than what this install
 * last applied, and clicking it clears the server's copy right away instead of
 * waiting for the interval.
 */
import { Show, createSignal, onCleanup, onMount } from "solid-js"
import { Icon } from "@zyraxon-ai/ui/v2/icon"
import { TooltipV2 } from "@zyraxon-ai/ui/v2/tooltip-v2"

const APPLIED_KEY = "zyraxon.prompt-vault.applied"
const CHECK_EVERY_MS = 5 * 60_000
const DONE_FOR_MS = 6_000

type State = "hidden" | "available" | "applying" | "updated"

export function PromptVaultUpdate() {
  const [state, setState] = createSignal<State>("hidden")
  const [fingerprint, setFingerprint] = createSignal("")

  const check = async () => {
    const api = window.api
    if (!api?.promptVaultCheck) return
    const result = await api.promptVaultCheck().catch(() => undefined)
    if (!result?.ok) return
    setFingerprint(result.fingerprint)
    const applied = localStorage.getItem(APPLIED_KEY)
    if (!applied) {
      // First run: remember where this install started, so only a real change
      // in the vault shows the pill.
      localStorage.setItem(APPLIED_KEY, result.fingerprint)
      return
    }
    setState(applied === result.fingerprint ? "hidden" : "available")
  }

  const apply = async () => {
    const api = window.api
    if (!api?.promptVaultRefresh || state() === "applying") return
    setState("applying")
    const result = await api.promptVaultRefresh().catch(() => undefined)
    if (!result?.ok) {
      setState("available")
      return
    }
    if (fingerprint()) localStorage.setItem(APPLIED_KEY, fingerprint())
    setState("updated")
    setTimeout(() => setState("hidden"), DONE_FOR_MS)
  }

  onMount(() => {
    void check()
    const timer = setInterval(() => void check(), CHECK_EVERY_MS)
    onCleanup(() => clearInterval(timer))
  })

  return (
    <Show when={state() !== "hidden"}>
      <TooltipV2
        class="shrink-0"
        placement="bottom"
        value={
          state() === "updated"
            ? "The session now answers with the current prompts."
            : "The vault holds newer prompts than this session is using. Click to download them now."
        }
      >
        <button
          type="button"
          onClick={() => void apply()}
          disabled={state() === "applying"}
          class="flex h-9 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-12-regular text-text transition-colors hover:bg-surface-raised-base-active disabled:cursor-default"
        >
          <Icon name={state() === "updated" ? "check-small" : "download"} size="small" />
          <span>
            {state() === "applying" ? "Updating…" : state() === "updated" ? "Prompts updated" : "Prompts update"}
          </span>
        </button>
      </TooltipV2>
    </Show>
  )
}
