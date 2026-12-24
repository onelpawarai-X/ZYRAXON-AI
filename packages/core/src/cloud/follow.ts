// Copyright (c) 2026 onelpawarai. All rights reserved.

export * as CloudFollow from "./follow"

import * as CloudClient from "./client.js"
import { isSettledStatus, type CloudEvent } from "./events.js"

/** How often the conversation's event log is read when no socket is carrying it. */
export const POLL_MS = 200
/** A turn with no new event for this long is treated as stalled. */
export const IDLE_TIMEOUT_MS = 15 * 60 * 1000
/** How often the log is read while the socket is carrying the tokens. */
export const SAFETY_POLL_MS = 1000
/** How long a turn may sit "idle" with no activity before it counts as over. */
export const QUIET_IDLE_MS = 30_000

export interface Inbox {
  events: CloudEvent[]
  wake?: () => void
  socketUp: boolean
}

export function pause(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms))
}

export async function waitOpen(inbox: { socketUp: boolean }, limitMs: number) {
  const until = Date.now() + limitMs
  while (!inbox.socketUp && Date.now() < until) await pause(25)
}

/** Events that end a turn on their own. A status needs the turn to have started first. */
function settles(event: CloudEvent) {
  if (event.kind === "error") return true
  return event.kind === "action" && (event.name === "finish" || event.name === "think")
}

/** The agent did something: a status of "idle" written before it did is not the end. */
function isActivity(event: CloudEvent) {
  if (event.kind === "delta" || event.kind === "action" || event.kind === "observation") return true
  if (event.kind === "message") return event.role === "assistant"
  return event.kind === "status" && /^running$/i.test(event.value.trim())
}


/**
 * The turn's events, in order, as they happen.
 *
 * The socket carries every token the moment the model writes it; the log, read
 * beside it, carries what the socket missed (a dropped connection, a settled
 * message). Both feed one queue, and an event seen on either is delivered once.
 * Nothing older than the moment the message was sent is delivered at all.
 */
export async function* followTurn(
  key: string,
  conversation: CloudClient.CloudConversation,
  /** True while a device tool's result is on its way back to the cloud. */
  pendingTool: { value: boolean },
  base: CloudClient.Baseline,
  inbox: Inbox,
  sentAt: number,
): AsyncGenerator<CloudEvent> {
  const seen = new Set<string>(base.ids)
  let cursor = base.at
  let lastActivity = Date.now()
  let lastPoll = 0
  let active = false
  let idleSince = 0
  const admit = (event: CloudEvent) => {
    if (event.id && seen.has(event.id)) return false
    if (event.at && base.at && event.at < base.at) return false
    if (event.id) seen.add(event.id)
    return true
  }
  while (true) {
    const fresh: CloudEvent[] = inbox.events.splice(0)
    if (Date.now() - lastPoll >= (inbox.socketUp ? SAFETY_POLL_MS : 200)) {
      lastPoll = Date.now()
      const page = await CloudClient.readEvents(key, conversation, { after: cursor || undefined })
      if (page.cursor) cursor = page.cursor
      fresh.push(...page.events)
    }
    for (const event of fresh) {
      if (!admit(event)) continue
      lastActivity = Date.now()
      if (isActivity(event)) {
        active = true
        idleSince = 0
      }
      yield event
      // A run also ends when the cloud hands a tool to this device. That is not
      // the turn ending, so the settle is ignored until the result has been sent
      // and the cloud has started the next run.
      if (pendingTool.value) continue
      if (settles(event)) return
      if (event.kind === "status" && isSettledStatus(event.value)) {
        if (active) return
        idleSince = idleSince || Date.now()
      }
    }
    if (idleSince && Date.now() - Math.max(idleSince, sentAt) > QUIET_IDLE_MS) return
    if (Date.now() - lastActivity > IDLE_TIMEOUT_MS)
      throw new Error("The cloud stopped answering in the middle of the turn. Send again to continue.")
    await Promise.race([
      pause(inbox.socketUp ? 150 : POLL_MS),
      new Promise<void>((resolve) => {
        inbox.wake = resolve
      }),
    ])
  }
}

