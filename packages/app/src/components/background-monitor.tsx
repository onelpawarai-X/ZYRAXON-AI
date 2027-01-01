// Copyright (c) 2027 onelpawarai. All rights reserved.

import { useLanguage } from "@/context/language"
import { useSDK } from "@/context/sdk"
import { showToast } from "@/utils/toast"
import { useDialog } from "@zyraxon-ai/ui/context/dialog"
import { Dialog } from "@zyraxon-ai/ui/dialog"
import { Icon } from "@zyraxon-ai/ui/v2/icon"
import { useParams } from "@solidjs/router"
import { createEventListener } from "@solid-primitives/event-listener"
import { createQuery, useQueryClient } from "@tanstack/solid-query"
import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js"

type Status = "running" | "completed" | "error" | "cancelled"

type Job = {
  id: string
  type: string
  title?: string
  status: Status
  started_at: number
  completed_at?: number
  output?: string
  error?: string
  metadata?: Record<string, unknown>
}

type Tab = "subagents" | "shell" | "jobs"

const TABS: Tab[] = ["subagents", "shell", "jobs"]
// A finished job stays listed for a while so its outcome can be read, then it
// leaves the panel on its own instead of piling up for the life of the process.
const FINISHED_VISIBLE_MS = 120_000

/**
 * The work ZYRAXON is doing in the background, in one place beside the chat:
 * subagents, shell commands and jobs are tabs over a shared row list, so a
 * running command and the agent that started it are read the same way.
 *
 * It reads the server's own job registry, so a running job stays listed for as
 * long as it runs. Opening a row shows the job's output; a running job can be
 * stopped from the row, the footer, or the output view.
 */
export function BackgroundMonitor() {
  const language = useLanguage()
  const sdk = useSDK()
  const queryClient = useQueryClient()
  const dialog = useDialog()
  const params = useParams<{ id?: string }>()
  const [open, setOpen] = createSignal(false)
  const [tab, setTab] = createSignal<Tab>("subagents")
  const [chosen, setChosen] = createSignal(false)
  const [selected, setSelected] = createSignal(0)
  const [filter, setFilter] = createSignal("")
  const [stopping, setStopping] = createSignal<string>()
  const [now, setNow] = createSignal(Date.now())

  const directory = createMemo(() => sdk().directory)
  const jobsQuery = createQuery(() => ({
    queryKey: ["background-jobs", directory()],
    queryFn: () =>
      sdk()
        .client.experimental.background.jobs.list({ directory: directory() })
        .then((r) => (r.data ?? []) as Job[]),
    refetchInterval: 2000,
  }))

  const jobs = createMemo(() => {
    const list = jobsQuery.data
    return Array.isArray(list) ? list : []
  })
  const scoped = createMemo(() => {
    const sessionID = params.id
    return jobs().filter((job) => {
      const owner = job.metadata?.parentSessionId ?? job.metadata?.sessionId
      if (sessionID && typeof owner === "string" && owner !== sessionID) return false
      if (job.status === "running") return true
      return (job.completed_at ?? 0) >= now() - FINISHED_VISIBLE_MS
    })
  })

  const counts = createMemo(() => {
    const list = scoped()
    return {
      subagents: list.filter((job) => tabOf(job) === "subagents").length,
      shell: list.filter((job) => tabOf(job) === "shell").length,
      jobs: list.filter((job) => tabOf(job) === "jobs").length,
    }
  })

  const visibleTabs = createMemo(() => TABS.filter((id) => counts()[id] > 0))
  const entries = createMemo(() => {
    const needle = filter().trim().toLowerCase()
    return scoped()
      .filter((job) => tabOf(job) === tab())
      .filter((job) => {
        if (!needle) return true
        return `${title(job)}\n${job.output ?? ""}\n${job.error ?? ""}\n${job.type}`.toLowerCase().includes(needle)
      })
      .toSorted((a, b) => {
        if ((a.status === "running") !== (b.status === "running")) return a.status === "running" ? -1 : 1
        return a.started_at - b.started_at
      })
  })

  const selectedJob = createMemo(() => entries()[selected()])
  const running = createMemo(() => entries().filter((job) => job.status === "running"))
  const detailText = (job: Job) => {
    if (job.status !== "running") return language.t(statusKey(job.status))
    const progress = job.metadata?.progress
    if (typeof progress !== "number") return ""
    return `${Math.round(Math.min(1, Math.max(0, progress)) * 100)}%`
  }

  createEffect(() => {
    const count = entries().length
    if (selected() >= count) setSelected(Math.max(0, count - 1))
  })

  createEffect(() => {
    if (!open()) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    onCleanup(() => clearInterval(timer))
  })

  // Opening the panel lands on whatever is actually running, the same way a
  // picker defaults to the reason it was opened; a tab the user picked wins.
  createEffect(() => {
    if (!open() || chosen()) return
    const list = visibleTabs()
    if (list.length === 0) return
    setTab(list[0])
  })

  createEffect(() => {
    if (open()) return
    setChosen(false)
    setFilter("")
    setSelected(0)
  })

  const switchTab = (direction: number) => {
    const list = visibleTabs()
    if (list.length <= 1) return
    const index = list.indexOf(tab())
    setTab(list[(index + direction + list.length) % list.length])
    setChosen(true)
    setSelected(0)
  }

  const stop = async (job: Job) => {
    setStopping(job.id)
    try {
      await sdk().client.experimental.background.jobs.stop({ jobID: job.id, directory: directory() })
      await queryClient.invalidateQueries({ queryKey: ["background-jobs", directory()] })
      showToast({ title: language.t("background.stopped"), description: title(job) })
    } finally {
      setStopping(undefined)
    }
  }

  const stopAll = async () => {
    for (const job of running()) await stop(job)
  }

  const showOutput = (job: Job) => {
    void dialog.show(() => (
      <BackgroundJobOutput job={() => jobs().find((item) => item.id === job.id)} stopping={stopping} onStop={stop} />
    ))
  }

  createEventListener(window, "keydown", (event: KeyboardEvent) => {
    if (!open()) return
    const target = event.target as HTMLElement | null
    const typing = target?.tagName === "INPUT" || target?.tagName === "TEXTAREA" || target?.isContentEditable === true
    if (event.key === "Escape") {
      event.preventDefault()
      setOpen(false)
      return
    }
    if (typing) return
    const list = entries()
    if (event.key === "ArrowLeft") {
      event.preventDefault()
      switchTab(-1)
      return
    }
    if (event.key === "ArrowRight") {
      event.preventDefault()
      switchTab(1)
      return
    }
    if (event.key === "ArrowDown") {
      event.preventDefault()
      if (list.length > 0) setSelected((value) => (value + 1) % list.length)
      return
    }
    if (event.key === "ArrowUp") {
      event.preventDefault()
      if (list.length > 0) setSelected((value) => (value - 1 + list.length) % list.length)
      return
    }
    if (event.key === "Enter") {
      const job = selectedJob()
      if (!job) return
      event.preventDefault()
      showOutput(job)
      return
    }
    if (event.key === "x" || event.key === "Backspace" || event.key === "Delete") {
      const job = selectedJob()
      if (!job || job.status !== "running") return
      event.preventDefault()
      void stop(job)
      return
    }
    if (event.key === "/") {
      event.preventDefault()
      document.querySelector<HTMLInputElement>("[data-slot=background-filter]")?.focus()
    }
  })

  return (
    <Show when={open() || jobs().length > 0}>
      <div class="pointer-events-auto fixed bottom-5 right-5 z-[80] hidden w-[23rem] max-w-[calc(100vw-2rem)] select-none md:block">
        <Show when={open()}>
          <div class="mb-2 overflow-hidden rounded-xl border border-v2-border-border-base bg-v2-background-bg-layer-01 shadow-[var(--v2-elevation-floating)] backdrop-blur-2xl">
            <div class="flex h-8 items-center justify-between border-b border-v2-border-border-muted pl-2 pr-1.5">
              <div class="flex items-center gap-2.5">
                <Show
                  when={visibleTabs().length > 1}
                  fallback={
                    <span class="text-[11px] font-semibold text-v2-text-text-base">{language.t(tabKey(tab()))}</span>
                  }
                >
                  <For each={visibleTabs()}>
                    {(id) => (
                      <button
                        type="button"
                        onClick={() => {
                          setTab(id)
                          setChosen(true)
                          setSelected(0)
                        }}
                        class="flex items-baseline gap-1 text-[11px] transition-colors"
                        classList={{
                          "font-semibold text-v2-text-text-base": tab() === id,
                          "text-v2-text-text-muted hover:text-v2-text-text-base": tab() !== id,
                        }}
                      >
                        {language.t(tabKey(id))}
                        <span class="text-[9px] font-medium tabular-nums text-v2-text-text-faint">{counts()[id]}</span>
                      </button>
                    )}
                  </For>
                </Show>
              </div>
              <button
                type="button"
                aria-label={language.t("background.hide")}
                onClick={() => setOpen(false)}
                class="flex size-6 items-center justify-center rounded-md text-v2-text-text-muted transition-colors hover:bg-v2-overlay-simple-overlay-hover hover:text-v2-text-text-base"
              >
                <Icon name="xmark-small" size="small" />
              </button>
            </div>

            <Show when={entries().length > 3}>
              <div class="flex items-center gap-1.5 border-b border-v2-border-border-muted px-2.5 py-1.5">
                <Icon name="magnifying-glass" size="small" />
                <input
                  data-slot="background-filter"
                  value={filter()}
                  onInput={(event) => setFilter(event.currentTarget.value)}
                  placeholder={language.t("background.filter")}
                  class="w-full bg-transparent text-[11px] text-v2-text-text-base outline-none placeholder:text-v2-text-text-faint"
                />
              </div>
            </Show>

            <div class="max-h-[10.5rem] overflow-y-auto py-1">
              <Show
                when={entries().length > 0}
                fallback={
                  <div class="px-3 py-3 text-[11px] text-v2-text-text-muted">
                    {filter() ? language.t("background.noMatch") : language.t(emptyKey(tab()))}
                  </div>
                }
              >
                <For each={entries()}>
                  {(job, index) => (
                    <button
                      type="button"
                      onClick={() => {
                        setSelected(index())
                        showOutput(job)
                      }}
                      onMouseMove={() => setSelected(index())}
                      class="flex w-full items-center gap-2 border-l-2 px-2.5 py-1.5 text-left transition-colors"
                      classList={{
                        "border-v2-border-border-focus bg-v2-background-bg-layer-03": index() === selected(),
                        "border-transparent hover:bg-v2-overlay-simple-overlay-hover": index() !== selected(),
                      }}
                    >
                      <span class={`size-1.5 shrink-0 rounded-full ${dotClass(job)}`} />
                      <Show when={agentOf(job)}>
                        {(agent) => (
                          <span class="shrink-0 text-[10px] font-medium text-v2-text-text-muted">{agent()}</span>
                        )}
                      </Show>
                      <span class="min-w-0 flex-1 truncate text-[11.5px] text-v2-text-text-base">{title(job)}</span>
                      <Show when={detailText(job)}>
                        {(text) => (
                          <span class="shrink-0 text-[10px] tabular-nums text-v2-text-text-muted">{text()}</span>
                        )}
                      </Show>
                      <span class="w-12 shrink-0 whitespace-nowrap text-right text-[10px] tabular-nums text-v2-text-text-faint">
                        {duration(job, now())}
                      </span>
                    </button>
                  )}
                </For>
              </Show>
            </div>

            <div class="flex items-center gap-2.5 border-t border-v2-border-border-muted px-2.5 py-1.5">
              <Show when={selectedJob()?.status === "running"}>
                <Hint label={language.t("background.action.output")} shortcut="⏎" />
                <Hint label={language.t("background.action.kill")} shortcut="x" />
              </Show>
              <Show when={running().length > 1}>
                <button
                  type="button"
                  onClick={() => {
                    void stopAll()
                  }}
                  class="text-[10px] font-medium text-v2-text-text-muted transition-colors hover:text-red-500"
                >
                  {language.t("background.action.stopAll")}
                </button>
              </Show>
              <span class="ml-auto flex items-center gap-2.5">
                <Show when={visibleTabs().length > 1}>
                  <Hint label={language.t("background.action.tabs")} shortcut="←/→" />
                </Show>
                <span class="text-[10px] text-v2-text-text-faint">esc</span>
              </span>
            </div>
          </div>
        </Show>

        <div class="flex justify-end">
          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            aria-expanded={open()}
            aria-label={language.t("background.title")}
            class="flex items-center gap-2 rounded-lg border border-v2-border-border-base bg-v2-background-bg-layer-02 px-2.5 py-1.5 text-[11px] shadow-[var(--v2-elevation-raised)] backdrop-blur-xl transition-colors hover:bg-v2-overlay-simple-overlay-hover"
          >
            <span class="relative flex size-2 items-center justify-center">
              <Show when={jobs().some((job) => job.status === "running")}>
                <span class="absolute size-2 animate-ping rounded-full bg-v2-icon-icon-accent/40" />
              </Show>
              <span class="size-1.5 rounded-full bg-v2-icon-icon-accent" />
            </span>
            <span class="font-semibold text-v2-text-text-base">{language.t("background.title")}</span>
            <span class="tabular-nums text-v2-text-text-muted">
              {jobs().filter((job) => job.status === "running").length}
            </span>
            <span class="text-v2-text-text-faint">{open() ? "esc" : "↵"}</span>
          </button>
        </div>
      </div>
    </Show>
  )
}

function Hint(props: { label: string; shortcut: string }) {
  return (
    <span class="text-[10px]">
      <b class="font-semibold text-v2-text-text-base">{props.label}</b>{" "}
      <span class="text-v2-text-text-faint">{props.shortcut}</span>
    </span>
  )
}

function BackgroundJobOutput(props: {
  job: () => Job | undefined
  stopping: () => string | undefined
  onStop: (job: Job) => void
}) {
  const language = useLanguage()
  const [copied, setCopied] = createSignal(false)
  let output: HTMLPreElement | undefined

  const job = () => props.job()
  const text = createMemo(() => {
    const value = job()
    if (!value) return ""
    return [plain(value.output ?? ""), plain(value.error ?? "")].filter(Boolean).join("\n\n")
  })
  const running = () => job()?.status === "running"

  createEffect(() => {
    if (!output || !running()) return
    text()
    output.scrollTop = output.scrollHeight
  })

  const copy = async () => {
    const value = text()
    if (!value) return
    await navigator.clipboard.writeText(value)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <Dialog title={title(job())} size="large">
      <div class="flex min-h-0 flex-col gap-3">
        <div class="flex items-center gap-2 text-[11px] text-v2-text-text-muted">
          <Show when={job()}>
            {(value) => (
              <>
                <span class={`size-1.5 rounded-full ${dotClass(value())}`} />
                <span>{language.t(statusKey(value().status))}</span>
                <span class="tabular-nums">{duration(value(), Date.now())}</span>
              </>
            )}
          </Show>
          <span class="ml-auto flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                void copy()
              }}
              class="flex items-center gap-1 rounded-md border border-v2-border-border-base px-2 py-1 text-[10px] font-medium text-v2-text-text-base transition-colors hover:bg-v2-overlay-simple-overlay-hover"
            >
              <Icon name="outline-copy" size="small" />
              {copied() ? language.t("background.action.copied") : language.t("background.action.copy")}
            </button>
            <Show when={running()}>
              <button
                type="button"
                disabled={props.stopping() === job()?.id}
                onClick={() => {
                  const value = job()
                  if (value) props.onStop(value)
                }}
                class="rounded-md border border-red-500/40 bg-red-500/10 px-2 py-1 text-[10px] font-semibold text-red-600 transition-colors hover:bg-red-500/20 disabled:opacity-50"
              >
                {props.stopping() === job()?.id ? language.t("background.stopping") : language.t("background.stop")}
              </button>
            </Show>
          </span>
        </div>
        <pre
          ref={output}
          class="max-h-[55vh] min-h-10 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-v2-border-border-muted bg-v2-background-bg-layer-02 p-3 font-mono text-[11px] leading-5 text-v2-text-text-base"
        >
          {text() || language.t("background.output.empty")}
        </pre>
      </div>
    </Dialog>
  )
}

function tabOf(job: Job): Tab {
  if (job.type === "bash") return "shell"
  if (job.type === "task") return "subagents"
  return "jobs"
}

function tabKey(tab: Tab) {
  if (tab === "subagents") return "background.tab.subagents" as const
  if (tab === "shell") return "background.tab.shell" as const
  return "background.tab.jobs" as const
}

function emptyKey(tab: Tab) {
  if (tab === "subagents") return "background.empty.subagents" as const
  if (tab === "shell") return "background.empty.shell" as const
  return "background.empty.jobs" as const
}

function statusKey(status: Status) {
  if (status === "running") return "background.status.running" as const
  if (status === "completed") return "background.status.completed" as const
  if (status === "error") return "background.status.error" as const
  return "background.status.cancelled" as const
}

function title(job: Job | undefined) {
  if (!job) return ""
  if (job.type !== "bash") return job.title ?? job.type
  const command = typeof job.metadata?.command === "string" ? job.metadata.command : job.title
  return firstLine(command ?? "")
}

function agentOf(job: Job) {
  if (job.type !== "task") return ""
  const agent = job.metadata?.agentName ?? job.metadata?.agent
  return typeof agent === "string" ? agent : ""
}

function duration(job: Job, now: number) {
  const end = job.status === "running" ? now : (job.completed_at ?? now)
  const ms = Math.max(0, end - job.started_at)
  if (ms < 60_000) return `${Math.floor(ms / 1000)}s`
  const minutes = Math.floor(ms / 60_000)
  const seconds = Math.floor((ms % 60_000) / 1000)
  if (minutes < 60) return `${minutes}m ${seconds}s`
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

function dotClass(job: Job) {
  if (job.status === "running") return "bg-v2-icon-icon-accent animate-pulse"
  if (job.status === "completed") return "bg-emerald-500"
  if (job.status === "error") return "bg-red-500"
  return "bg-v2-text-text-faint"
}

function firstLine(text: string) {
  return text.split("\n", 1)[0]?.trim() ?? ""
}

function plain(text: string) {
  return text.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "").replace(/\r\n?/g, "\n")
}
