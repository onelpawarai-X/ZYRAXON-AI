// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * The sidebar's update shelf.
 *
 * Two things change without a new build of this app: the application itself and
 * the prompts the agent answers with, which live on the vault. Both used to be a
 * pill in the titlebar and the session header, so neither was visible from the
 * home screen and a prompt change could sit unnoticed for days. They live here,
 * above the language row, in the same place every time.
 */
import { For, Show, createMemo, onCleanup, onMount } from "solid-js"
import { createStore } from "solid-js/store"
import { Icon } from "@zyraxon-ai/ui/icon"
import { useLanguage } from "@/context/language"
import { usePlatform } from "@/context/platform"

const APPLIED_KEY = "zyraxon.prompt-vault.applied"
const CHECK_EVERY_MS = 5 * 60_000
const DONE_FOR_MS = 6_000

type PromptState = "idle" | "current" | "available" | "applying" | "updated" | "error"

type Row = {
  label: string
  detail?: string
  busy: boolean
  tone: "quiet" | "accent" | "warning"
  run?: () => void
}

export function SidebarUpdates() {
  const platform = usePlatform()
  const language = useLanguage()
  const [prompts, setPrompts] = createStore({ state: "idle" as PromptState, fingerprint: "", reason: "" })

  const checkPrompts = async () => {
    const api = window.api
    if (!api?.promptVaultCheck) return
    const result = await api.promptVaultCheck().catch(() => undefined)
    if (!result?.ok) {
      setPrompts({ state: "error", reason: result?.error ?? "" })
      return
    }
    setPrompts("fingerprint", result.fingerprint)
    const applied = localStorage.getItem(APPLIED_KEY)
    if (!applied) {
      // First run: remember where this install started, so only a real change in
      // the vault asks for anything.
      localStorage.setItem(APPLIED_KEY, result.fingerprint)
      setPrompts("state", "current")
      return
    }
    setPrompts("state", applied === result.fingerprint ? "current" : "available")
  }

  const applyPrompts = async () => {
    const api = window.api
    if (!api?.promptVaultRefresh || prompts.state === "applying") return
    setPrompts("state", "applying")
    const result = await api.promptVaultRefresh().catch(() => undefined)
    if (!result?.ok) {
      setPrompts({ state: "error", reason: result?.error ?? "" })
      return
    }
    if (prompts.fingerprint) localStorage.setItem(APPLIED_KEY, prompts.fingerprint)
    setPrompts("state", "updated")
    setTimeout(() => setPrompts("state", "current"), DONE_FOR_MS)
  }

  const runPrompts = () => (prompts.state === "available" ? void applyPrompts() : void checkPrompts())

  onMount(() => {
    void checkPrompts()
    const timer = setInterval(() => void checkPrompts(), CHECK_EVERY_MS)
    // Coming back to the window is when a person looks for an update, so it is
    // also when the vault is asked whether one exists.
    const onFocus = () => void checkPrompts()
    window.addEventListener("focus", onFocus)
    onCleanup(() => {
      clearInterval(timer)
      window.removeEventListener("focus", onFocus)
    })
  })

  const release = createMemo<Row | undefined>(() => {
    const current = platform.updater?.state()
    if (!current || current.status === "disabled") return
    if (current.status === "checking")
      return { label: language.t("sidebar.updates.release.checking"), busy: true, tone: "quiet" as const }
    if (current.status === "downloading") {
      const percent = current.percent === undefined ? "" : `${Math.round(current.percent)}%`
      return {
        label: language.t("sidebar.updates.release.downloading", { version: current.version }),
        detail: percent,
        busy: true,
        tone: "quiet" as const,
      }
    }
    if (current.status === "ready")
      return {
        label: language.t("sidebar.updates.release.ready", { version: current.version }),
        busy: false,
        tone: "accent" as const,
        run: () => void platform.updater?.install(),
      }
    if (current.status === "installing")
      return {
        label: language.t("sidebar.updates.release.installing", { version: current.version }),
        busy: true,
        tone: "quiet" as const,
      }
    if (current.status === "error")
      return {
        label: language.t("sidebar.updates.release.failed"),
        detail: current.message,
        busy: false,
        tone: "warning" as const,
        run: () => void platform.updater?.check(),
      }
    if (current.status === "up-to-date")
      return {
        label: language.t("sidebar.updates.release.upToDate"),
        detail: platform.version ?? "",
        busy: false,
        tone: "quiet" as const,
        run: () => void platform.updater?.check(),
      }
    return {
      label: language.t("sidebar.updates.release.check"),
      detail: platform.version ?? "",
      busy: false,
      tone: "quiet" as const,
      run: () => void platform.updater?.check(),
    }
  })

  const promptRow = createMemo<Row>(() => {
    if (prompts.state === "applying")
      return { label: language.t("sidebar.updates.prompts.applying"), busy: true, tone: "quiet" as const }
    if (prompts.state === "updated")
      return { label: language.t("sidebar.updates.prompts.updated"), busy: false, tone: "accent" as const }
    if (prompts.state === "available")
      return { label: language.t("sidebar.updates.prompts.available"), busy: false, tone: "accent" as const }
    if (prompts.state === "error")
      return {
        label: language.t("sidebar.updates.prompts.failed"),
        detail: prompts.reason,
        busy: false,
        tone: "warning" as const,
      }
    if (prompts.state === "current")
      return { label: language.t("sidebar.updates.prompts.current"), busy: false, tone: "quiet" as const }
    return { label: language.t("sidebar.updates.prompts.check"), busy: true, tone: "quiet" as const }
  })

  const vaultReady = () => typeof window !== "undefined" && !!window.api?.promptVaultCheck

  return (
    <div class="sidebar-updates" data-component="sidebar-updates">
      <div class="sidebar-updates-header">
        <Icon name="status" size="small" class="sidebar-updates-icon" />
        <span class="sidebar-updates-title">{language.t("sidebar.updates.title")}</span>
      </div>

      <Show when={release()}>
        {(row) => (
          <button
            type="button"
            class="sidebar-update-row"
            data-tone={row().tone}
            data-busy={row().busy ? "" : undefined}
            disabled={row().busy}
            title={row().detail}
            onClick={() => row().run?.()}
          >
            <Icon name="download" size="small" class="sidebar-update-row-icon" />
            <span class="sidebar-update-row-text">{row().label}</span>
            <Show when={row().detail}>
              <span class="sidebar-update-row-detail">{row().detail}</span>
            </Show>
          </button>
        )}
      </Show>

      <Show when={vaultReady()}>
        <button
          type="button"
          class="sidebar-update-row"
          data-tone={promptRow().tone}
          data-busy={promptRow().busy ? "" : undefined}
          disabled={promptRow().busy}
          title={promptRow().detail}
          onClick={runPrompts}
        >
          <Icon name="prompt" size="small" class="sidebar-update-row-icon" />
          <span class="sidebar-update-row-text">{promptRow().label}</span>
        </button>
      </Show>

      <label class="sidebar-language-row">
        <Icon name="globe" size="small" class="sidebar-update-row-icon" />
        <span class="sidebar-update-row-text">{language.t("sidebar.language")}</span>
        <select
          class="sidebar-language-select"
          aria-label={language.t("sidebar.language")}
          onChange={(event) => language.setLocale(event.currentTarget.value)}
        >
          <For each={language.languages}>
            {(entry) => (
              <option value={entry.code} selected={entry.code === language.locale()}>
                {entry.native}
              </option>
            )}
          </For>
        </select>
      </label>
    </div>
  )
}
