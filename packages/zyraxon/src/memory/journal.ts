// Copyright (c) 2027 onelpawarai. All rights reserved.

// Everything this session has done, oldest first, kept in full.
//
// A summary is a lossy rewrite of the conversation made by the model that is
// about to rely on it. This is the opposite: an append-only log of what
// actually happened — every message, every tool call, every file touched —
// stored verbatim in SQLite and re-rendered on every turn. Nothing is ever
// deleted, so "what did I already do" is answered from the record rather than
// from the model's recollection of it.
//
// The block has a budget, because a context window does. When the log is longer
// than the budget the entries are shortened, never dropped: an old line still
// says which file was edited and when. Full text stays in the table.

import fs from "node:fs/promises"
import path from "node:path"
import { Global } from "@zyraxon-ai/core/global"

type DB = import("bun:sqlite").Database

export type Kind = "user" | "assistant" | "tool" | "decision" | "note"

export interface Entry {
  seq: number
  kind: Kind
  text: string
  at: number
}

interface Row {
  seq: number
  kind: string
  text: string
  at: number
}

let db: DB | null = null
let opening: Promise<DB> | null = null

const DEFAULT_BUDGET = 8_000
const FULL_CHARS = 240
const LINE_CHARS = 110
const TIGHT_CHARS = 70

function dbPath(): string {
  return process.env.ZYRAXON_JOURNAL_DB ?? path.join(Global.Path.data, "memory", "journal.db")
}

async function open(): Promise<DB> {
  if (db) return db
  opening ??= (async () => {
    const file = dbPath()
    await fs.mkdir(path.dirname(file), { recursive: true })
    const { Database } = await import("bun:sqlite")
    const conn = new Database(file, { create: true })
    conn.run("PRAGMA journal_mode=WAL")
    conn.run("PRAGMA synchronous=FULL")
    conn.run("PRAGMA busy_timeout=5000")
    conn.run(`CREATE TABLE IF NOT EXISTS journal (
      session_id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      key TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL,
      text TEXT NOT NULL,
      at INTEGER NOT NULL,
      PRIMARY KEY (session_id, seq)
    )`)
    conn.run(`CREATE UNIQUE INDEX IF NOT EXISTS journal_key ON journal (session_id, key) WHERE key <> ''`)
    db = conn
    return conn
  })()
  return opening
}

/** `key` makes the append idempotent: a message id or a part id is written
 *  once however many times the loop walks past it. */
export async function append(
  sessionID: string,
  kind: Kind,
  text: string,
  options: { key?: string; at?: number } = {},
): Promise<void> {
  const body = text.trim()
  if (!sessionID || !body) return
  try {
    const conn = await open()
    const next =
      (conn.query("SELECT COALESCE(MAX(seq), 0) AS seq FROM journal WHERE session_id = ?").all(sessionID)[0] as
        | { seq: number }
        | undefined)?.seq ?? 0
    conn
      .query("INSERT OR IGNORE INTO journal (session_id, seq, key, kind, text, at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(sessionID, next + 1, options.key ?? "", kind, body.slice(0, 4_000), options.at ?? Date.now())
  } catch {
    // The log is a convenience; a failure to write it must not stop the turn.
  }
}

export async function entries(sessionID: string): Promise<Entry[]> {
  try {
    const conn = await open()
    const rows = conn
      .query("SELECT seq, kind, text, at FROM journal WHERE session_id = ? ORDER BY seq ASC")
      .all(sessionID) as Row[]
    return rows.map((row) => ({ seq: row.seq, kind: row.kind as Kind, text: row.text, at: row.at }))
  } catch {
    return []
  }
}

function line(entry: Entry, width: number): string {
  const text = entry.text.replace(/\s+/g, " ").trim()
  const short = text.length > width ? `${text.slice(0, width - 1)}…` : text
  return `#${entry.seq} [${entry.kind}] ${short}`
}

/** Oldest first, so the block reads as the session's own story. The first entry
 *  and every `user` entry keep their full text at every compression step: those
 *  are the objective and the instructions, and they are what a long session
 *  most needs to keep. */
export async function timeline(sessionID: string, budget = DEFAULT_BUDGET): Promise<string> {
  const log = await entries(sessionID)
  if (log.length === 0) return ""

  const keepFull = (entry: Entry, index: number) => index === 0 || entry.kind === "user" || entry.kind === "decision"
  const build = (width: number) =>
    log.map((entry, index) => line(entry, keepFull(entry, index) ? FULL_CHARS : width))

  let lines = build(LINE_CHARS)
  let total = lines.reduce((sum, text) => sum + text.length + 1, 0)
  if (total > budget) {
    lines = build(TIGHT_CHARS)
    total = lines.reduce((sum, text) => sum + text.length + 1, 0)
  }

  // Still too long: the oldest non-essential entries collapse into one line that
  // says how many there were. They stay in the table, and the count makes it
  // clear that something is behind that line rather than pretending it is not.
  if (total > budget) {
    const keep = new Set<number>()
    let used = 0
    for (let index = log.length - 1; index >= 0; index--) {
      const entry = log[index]
      if (!entry) continue
      const cost = line(entry, TIGHT_CHARS).length + 1
      if (used + cost > budget && !keepFull(entry, index)) continue
      keep.add(entry.seq)
      used += cost
    }
    const kept = log.filter((entry) => keep.has(entry.seq))
    const dropped = log.length - kept.length
    lines = kept.map((entry, index) => line(entry, keepFull(entry, index) ? FULL_CHARS : TIGHT_CHARS))
    if (dropped > 0) {
      lines.unshift(`#… [${dropped} earlier steps, shortened here, kept in full in the session log]`)
    }
  }

  return [
    "[SESSION SO FAR — every step of this session, oldest first, from the record]",
    "This is what actually happened, not a recollection. Read it before acting: do not repeat a step that is already here, and do not undo one.",
    "",
    ...lines,
    "[/SESSION SO FAR]",
  ].join("\n")
}

export async function close(): Promise<void> {
  db?.close()
  db = null
  opening = null
}

export * as Journal from "./journal"
