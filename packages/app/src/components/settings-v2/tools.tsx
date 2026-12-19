// Copyright (c) 2026 onelpawarai. All rights reserved.

import { ButtonV2 } from "@zyraxon-ai/ui/v2/button-v2"
import { For, Show, type Component, createMemo, createSignal, onCleanup, onMount } from "solid-js"
import { createStore, reconcile } from "solid-js/store"
import { useLanguage } from "@/context/language"
import { usePlatform } from "@/context/platform"
import type { ToolPackGroup, ToolPackView, ToolStatus } from "@zyraxon-ai/app/tools"
import "./settings-v2.css"

const GROUPS: readonly ToolPackGroup[] = ["browser", "media", "desktop", "automation"]

function formatBytes(bytes: number): string {
  if (!bytes) return "0 MB"
  const units = ["B", "KB", "MB", "GB"]
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  return `${(bytes / 1024 ** index).toFixed(index <= 1 ? 0 : 1)} ${units[index]}`
}

function formatSpeed(bytes: number): string {
  if (!bytes) return ""
  return `${formatBytes(bytes)}/s`
}

const STATUS_KEY: Record<ToolStatus, string> = {
  missing: "settings.tools.status.missing",
  queued: "settings.tools.status.queued",
  downloading: "settings.tools.status.downloading",
  verifying: "settings.tools.status.verifying",
  extracting: "settings.tools.status.extracting",
  ready: "settings.tools.status.ready",
  error: "settings.tools.status.error",
}

const BUSY: readonly ToolStatus[] = ["queued", "downloading", "verifying", "extracting"]

/**
 * Every row is a real pack on disk: the progress bar is fed by the download
 * stream in the main process, and each action goes straight through IPC. A pack
 * that is missing is not an error — the app runs without it until it arrives.
 */
export const SettingsToolsV2: Component = () => {
  const language = useLanguage()
  const platform = usePlatform()
  const api = platform.tools
  const [state, setState] = createStore<{ items: ToolPackView[] }>({ items: [] })
  const [busy, setBusy] = createSignal<string>()

  onMount(() => {
    if (!api) return
    let alive = true
    void api.list().then((items) => {
      if (alive) setState("items", reconcile(items, { key: "id" }))
    })
    const off = api.subscribe((items) => setState("items", reconcile(items, { key: "id" })))
    onCleanup(() => {
      alive = false
      off()
    })
  })

  const apply = (action: () => Promise<ToolPackView[]>, id?: string) => {
    setBusy(id ?? "all")
    void action()
      .then((items) => setState("items", reconcile(items, { key: "id" })))
      .finally(() => setBusy(undefined))
  }

  const totals = createMemo(() => {
    const auto = state.items.filter((pack) => pack.auto && pack.available)
    const total = auto.reduce((sum, pack) => sum + pack.size, 0)
    const done = auto.reduce((sum, pack) => sum + (pack.status === "ready" ? pack.size : pack.received), 0)
    return {
      total,
      done,
      percent: total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0,
      ready: auto.filter((pack) => pack.status === "ready").length,
      count: auto.length,
    }
  })

  const groups = createMemo(() =>
    GROUPS.map((group) => ({ group, packs: state.items.filter((pack) => pack.group === group) })).filter(
      (entry) => entry.packs.length > 0,
    ),
  )

  return (
    <div class="tools-view">
      <div class="settings-v2-tab-header">
        <div class="settings-v2-tab-header-row">
          <div>
            <h2 class="settings-v2-tab-title">{language.t("settings.tools.title")}</h2>
            <p class="tools-lead">{language.t("settings.tools.description")}</p>
          </div>
          <Show when={api}>
            <div class="tools-header-actions">
              <ButtonV2 size="small" variant="ghost" icon="folder-add-left" onClick={() => void api?.openFolder()}>
                {language.t("settings.tools.openFolder")}
              </ButtonV2>
              <ButtonV2
                size="small"
                variant="neutral"
                icon="download"
                disabled={busy() !== undefined || totals().ready === totals().count}
                onClick={() => apply(() => api!.downloadAll())}
              >
                {language.t("settings.tools.downloadAll")}
              </ButtonV2>
            </div>
          </Show>
        </div>
      </div>

      <div class="settings-v2-tab-body">
        <Show
          when={api}
          fallback={<p class="tools-lead">{language.t("settings.tools.unavailable")}</p>}
        >
          <Show when={state.items.length > 0} fallback={<p class="tools-lead">{language.t("settings.tools.empty")}</p>}>
          <div class="tools-total">
            <div class="tools-total-row">
              <span class="tools-total-label">{language.t("settings.tools.total")}</span>
              <span class="tools-total-value">
                {totals().ready}/{totals().count} · {formatBytes(totals().total)}
              </span>
            </div>
            <div class="tools-bar" data-active={totals().percent < 100}>
              <div class="tools-bar-fill" style={{ width: `${totals().percent}%` }} />
            </div>
          </div>

          <For each={groups()}>
            {(entry) => (
              <section class="settings-v2-section">
                <h3 class="settings-v2-section-title">{language.t(`settings.tools.group.${entry.group}`)}</h3>
                <div class="tools-grid">
                  <For each={entry.packs}>
                    {(pack) => (
                      <article class="tools-pack" data-status={pack.status}>
                        <header class="tools-pack-head">
                          <span class="tools-pack-dot" />
                          <span class="tools-pack-name">{pack.name}</span>
                          <span class="tools-pack-size">{pack.available ? formatBytes(pack.size) : ""}</span>
                        </header>
                        <p class="tools-pack-desc">{pack.description}</p>

                        <Show when={!pack.available}>
                          <div class="tools-pack-meta">
                            <span>{language.t("settings.tools.status.unpublished")}</span>
                          </div>
                        </Show>

                        <Show when={pack.status !== "missing" && pack.status !== "ready"}>
                          <div class="tools-bar" data-active={BUSY.includes(pack.status)}>
                            <div class="tools-bar-fill" style={{ width: `${pack.percent}%` }} />
                          </div>
                          <div class="tools-pack-meta">
                            <span>{language.t(STATUS_KEY[pack.status])}</span>
                            <span>{pack.percent}%</span>
                            <Show when={pack.bytesPerSecond > 0}>
                              <span>{formatSpeed(pack.bytesPerSecond)}</span>
                            </Show>
                          </div>
                        </Show>

                        <Show when={pack.status === "ready"}>
                          <div class="tools-pack-meta">
                            <span>{language.t("settings.tools.status.ready")}</span>
                            <Show when={pack.installedVersion}>
                              <span>v{pack.installedVersion}</span>
                            </Show>
                          </div>
                        </Show>

                        <Show when={pack.error}>
                          <p class="tools-pack-error">{pack.error}</p>
                        </Show>

                        <div class="tools-pack-actions">
                          <Show when={pack.available && (pack.status === "missing" || pack.status === "error")}>
                            <ButtonV2
                              size="small"
                              variant="outline"
                              icon="download"
                              disabled={busy() === pack.id}
                              onClick={() => apply(() => api!.download(pack.id), pack.id)}
                            >
                              {language.t(pack.status === "error" ? "settings.tools.action.retry" : "settings.tools.action.download")}
                            </ButtonV2>
                          </Show>
                          <Show when={BUSY.includes(pack.status)}>
                            <ButtonV2
                              size="small"
                              variant="ghost"
                              disabled={busy() === pack.id}
                              onClick={() => apply(() => api!.cancel(pack.id), pack.id)}
                            >
                              {language.t("settings.tools.action.cancel")}
                            </ButtonV2>
                          </Show>
                          <Show when={pack.status === "ready"}>
                            <ButtonV2
                              size="small"
                              variant="ghost"
                              icon="circle-x"
                              disabled={busy() === pack.id}
                              onClick={() => apply(() => api!.remove(pack.id), pack.id)}
                            >
                              {language.t("settings.tools.action.remove")}
                            </ButtonV2>
                          </Show>
                        </div>
                      </article>
                    )}
                  </For>
                </div>
              </section>
            )}
          </For>
          </Show>
        </Show>
      </div>
    </div>
  )
}
