// Copyright (c) 2026 onelpawarai. All rights reserved.

import { mkdirSync, watch } from "node:fs"
import { homedir } from "node:os"
import { basename, dirname, join } from "node:path"
import { readSubState } from "./canonical"

/** The system prompts live on the ZYRAXON server, not in this binary. A static
 *  copy of the installed app therefore carries no prompt text at all: extracting
 *  the bundle, the asar, or the compiled executable yields nothing, because the
 *  text was never shipped. It is fetched over HTTPS when the agent needs it,
 *  gated by the caller's licence code.
 *
 *  Only the fetch result is held, and only in memory. Nothing is written to
 *  disk, so a cache scrape after a run finds no prompt either — the one file
 *  involved, `refresh-request.json`, carries a token and no text.
 *
 *  A copy is trusted for ten minutes and then downloaded again on its own: the
 *  app can run for days, and a prompt published meanwhile has to reach it without
 *  a restart. The update pill in the header is the same refresh on demand. */

/** Read per call rather than at import time. Bun's test runner shares one module
 *  cache across every file in a run, so a URL captured at import time is frozen
 *  to whatever the first importer saw — which made the vault test hit the real
 *  server whenever another test loaded this module first. Reading the environment
 *  at the call site keeps the client pointed at whatever the current process
 *  actually configured, and is also what lets a licence change repoint it. */
function vaultUrl(): string {
  return (
    (process.env.ZYRAXON_PROMPT_VAULT_URL || "").trim() ||
    "https://zyraxonaix.lovable.app/api/public/agent/prompts"
  )
}

/** Optional shared key. A shipped key is not a secret — it is a speed bump that
 *  stops a random internet caller from reading the catalogue without running the
 *  app. The real gate is the licence code, resolved on the server. */
function sharedKey(): string {
  return (process.env.ZYRAXON_PROMPT_KEY || "").trim()
}

const TIMEOUT_MS = 8_000

/** Marks a string that names a prompt on the server rather than carrying its
 *  text. Format: `@vault:<group>:<key>`. */
export const VAULT_PREFIX = "@vault:"

export type Group = "mode" | "provider" | "reminder" | "utility"

/** The reference an agent or reminder carries instead of prompt text. */
export function ref(group: Group, key: string): string {
  return `${VAULT_PREFIX}${group}:${key}`
}

/** True when a prompt string is a server reference rather than literal text. */
export function isRef(prompt: string | undefined): prompt is string {
  return typeof prompt === "string" && prompt.startsWith(VAULT_PREFIX)
}

/** The group and key a reference points at, or `undefined` when it is literal. */
export function parseRef(prompt: string | undefined): { group: string; key: string } | undefined {
  if (!isRef(prompt)) return undefined
  const rest = prompt.slice(VAULT_PREFIX.length)
  const colon = rest.indexOf(":")
  if (colon <= 0) return undefined
  return { group: rest.slice(0, colon), key: rest.slice(colon + 1) }
}

/** Every fetched prompt is trusted for this long before it is downloaded again
 *  behind the scenes. A long-running app therefore picks up a prompt published on
 *  the server without a restart, and the copy already on hand keeps answering
 *  while the new one is in flight. */
const REFRESH_AFTER_MS = 10 * 60_000

/** Dropping a token in this file asks the running server for a refresh now. The
 *  renderer's update pill is the only writer (`prompt-vault-refresh` in
 *  `packages/desktop/src/main/ipc.ts`); the watcher below reacts to it. The
 *  override exists so a test, or a data directory kept somewhere else, can point
 *  the request away from the real one. */
export function refreshRequestPath(): string {
  return (
    (process.env.ZYRAXON_PROMPT_REFRESH_FILE || "").trim() ||
    join(homedir(), ".zyraxon", "prompt-vault", "refresh-request.json")
  )
}

type Cached = { text: string; at: number }

const cache = new Map<string, Cached>()
const inflight = new Map<string, Promise<string | undefined>>()

/** Bumped by `clear`. A fetch that started before a refresh must never write its
 *  older text back into the cache once it lands. */
let generation = 0

let watcher: ReturnType<typeof watch> | undefined

/** React to the update pill. A platform that cannot watch a directory still
 *  refreshes on the interval above, so this is the fast path, not the only one. */
function ensureRefreshWatch(): void {
  if (watcher) return
  const path = refreshRequestPath()
  try {
    mkdirSync(dirname(path), { recursive: true })
    watcher = watch(dirname(path), (_event, file) => {
      if (!file || file === basename(path)) void refresh()
    })
    watcher.on("error", () => {
      watcher?.close()
      watcher = undefined
    })
    watcher.unref()
  } catch {
    watcher = undefined
  }
}

function headers(): Record<string, string> {
  const head: Record<string, string> = { accept: "application/json" }
  const key = sharedKey()
  if (key) head["x-zyraxon-key"] = key
  const code = readSubState().secretCode
  if (code) head["x-zyraxon-code"] = code
  return head
}

async function request(group: string, key: string): Promise<string | undefined> {
  try {
    const url = `${vaultUrl()}?group=${encodeURIComponent(group)}&key=${encodeURIComponent(key)}`
    const response = await fetch(url, { headers: headers(), signal: AbortSignal.timeout(TIMEOUT_MS) })
    if (!response.ok) return undefined
    const data = (await response.json()) as { prompt?: unknown }
    return typeof data.prompt === "string" && data.prompt ? data.prompt : undefined
  } catch {
    // An unreachable vault is not a licence to invent a prompt. The caller falls
    // back to whatever it can do without the text, and retries on the next turn.
    return undefined
  }
}

/** Download one prompt without making the caller wait, replacing the cached copy
 *  only when the server has different text. A failure keeps what is on hand and
 *  buys another full interval, so an unreachable vault is not retried per turn. */
async function revalidate(group: string, key: string): Promise<string | undefined> {
  const id = `${group}:${key}`
  const running = inflight.get(id)
  if (running) return running
  const expected = generation
  const task = request(group, key).then((text) => {
    const known = cache.get(id)
    if (expected !== generation) return known?.text
    if (text) cache.set(id, { text, at: Date.now() })
    else if (known) cache.set(id, { text: known.text, at: Date.now() })
    return cache.get(id)?.text
  })
  inflight.set(id, task)
  void task.then(() => inflight.delete(id))
  return task
}

/** The prompt for a group/key, from memory when warm. Concurrent callers share
 *  one request. A copy older than the refresh interval is returned immediately and
 *  downloaded again behind it; a miss is not cached, so a later turn retries. */
export async function get(group: string, key: string): Promise<string | undefined> {
  ensureRefreshWatch()
  const id = `${group}:${key}`
  const known = cache.get(id)
  if (known) {
    if (Date.now() - known.at >= REFRESH_AFTER_MS) void revalidate(group, key)
    return known.text
  }
  return revalidate(group, key)
}

/** Resolve a string that may be a reference: a reference is fetched, literal
 *  text is returned unchanged. An unresolvable reference yields `undefined`. */
export async function resolve(prompt: string | undefined): Promise<string | undefined> {
  const parsed = parseRef(prompt)
  if (!parsed) return prompt
  return get(parsed.group, parsed.key)
}

/** Best-effort warm of the references this build may need, so the first turn
 *  already has its prompt. A failure is silent and retried on use. */
export async function warm(refs: readonly string[]): Promise<void> {
  await Promise.all(
    refs.map((value) => {
      const parsed = parseRef(value)
      return parsed ? get(parsed.group, parsed.key) : Promise.resolve(undefined)
    }),
  )
}

/** Which prompts a launch keeps warm, so the first turn never waits on a fetch. */
const LAUNCH_PROMPTS = [
  ...["general", "build", "plan", "explore", "vision", "pro", "pro-builder", "beast", "auto", "apex", "dark-emperor"].map(
    (mode) => ["mode", mode] as const,
  ),
  ...["plan", "build-switch", "plan-mode", "local-runtime"].map((key) => ["reminder", key] as const),
]

/**
 * Start from the server's current text: at launch, and again whenever the update
 * pill asks for it.
 *
 * The prompt files live on the website, not in this binary, so an app that reused
 * an older copy would keep answering with yesterday's rules. Clearing the cache
 * first means every fetch below is a real download.
 */
export async function refresh(): Promise<void> {
  clear()
  await Promise.all(LAUNCH_PROMPTS.map(([group, key]) => get(group, key)))
}

/** Drop everything held in memory. A licence change must not keep reading prompts
 *  it no longer unlocks, and a refresh must not be able to store text that was
 *  already in flight when it started. */
export function clear(): void {
  generation += 1
  cache.clear()
  inflight.clear()
}

export * as PromptVault from "./prompt-vault"
