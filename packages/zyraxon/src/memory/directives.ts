// Copyright (c) 2026 onelpawarai. All rights reserved.

// The user's own rules, kept verbatim and restated every turn.
//
// History is the wrong place to keep an instruction: compaction folds old
// turns into a summary the summariser writes, and a rule that was stated once
// thirty turns ago is then whatever the summary says it was. So a rule is
// copied out of the message the moment it is stated, stored in its own table
// with the person's exact words, and injected again on every turn from that
// table. It never depends on the model still seeing the original message.
//
// Stating the same rule a hundred times is not a hundred rows: the text is
// fingerprinted, so a repeat only raises the count. That keeps the block stable
// from turn to turn, which is also what makes it cheap to inject.

import fs from "node:fs/promises"
import path from "node:path"
import { Global } from "@zyraxon-ai/core/global"

type DB = import("bun:sqlite").Database

export interface Directive {
  id: string
  text: string
  importance: number
  pinned: boolean
  hits: number
  createdAt: number
  updatedAt: number
}

interface Row {
  id: string
  text: string
  importance: number
  pinned: number
  hits: number
  created_at: number
  updated_at: number
}

let db: DB | null = null
let opening: Promise<DB> | null = null

const DEFAULT_BUDGET = 6_000
const MAX_STORED = 200

function dbPath(): string {
  return process.env.ZYRAXON_DIRECTIVES_DB ?? path.join(Global.Path.data, "memory", "directives.db")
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
    conn.run(`CREATE TABLE IF NOT EXISTS directive (
      id TEXT PRIMARY KEY,
      text TEXT NOT NULL,
      fingerprint TEXT NOT NULL UNIQUE,
      importance INTEGER NOT NULL DEFAULT 8,
      pinned INTEGER NOT NULL DEFAULT 1,
      hits INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      last_seen_at INTEGER NOT NULL
    )`)
    db = conn
    return conn
  })()
  return opening
}

/** A repeat of the same rule must not move it in the list, so the ordering
 *  column is `updated_at`, which only a new rule sets. */
const ORDER = "ORDER BY pinned DESC, importance DESC, updated_at DESC, id ASC"

function toDirective(row: Row): Directive {
  return {
    id: row.id,
    text: row.text,
    importance: row.importance,
    pinned: row.pinned === 1,
    hits: row.hits,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

// ---------------------------------------------------------------------------
// Reading a rule out of a message
// ---------------------------------------------------------------------------

const TRIGGERS = [
  // Bengali — an instruction, a prohibition, or a correction
  "মনে রাখ",
  "ভুলো না",
  "ভুলবেন না",
  "ভুলবে না",
  "সবসময়",
  "সব সময়",
  "প্রতিবার",
  "প্রত্যেকবার",
  "কখনো",
  "কোনোদিন",
  "অবশ্যই",
  "বাধ্যতামূলক",
  "নিয়ম",
  "করতেই হবে",
  "করতে হবে",
  "থাকবে",
  "লাগবে",
  "চাই না",
  "করবে না",
  "দেবে না",
  "দিবে না",
  "আমি চাই",
  "আমার চাই",
  // English
  "remember",
  "don't forget",
  "do not forget",
  "never forget",
  "always",
  "never",
  "must",
  "should always",
  "from now on",
  "every time",
  "each time",
  "make sure",
  "ensure",
  "keep in mind",
  "do not",
  "don't",
]

const CORRECTION = /(আমি (তো |আগেই )?বলেছি|আগে বলেছিলাম|কতবার বলব|আমি বললাম|i (already )?said|i told you|as i said)/i
const RETRACTION = /(ভুলে যাও|ভুলে যাবা|মুছে ফেলো|মুছে দাও|আর (এটা |এগুলো )?বলো না|forget (that|about|this))/i
const QUESTION = /[?？]\s*$/
const STRONG = /(মনে রাখ|ভুলো না|ভুলবে না|কখনো|সবসময়|never|remember|don't forget|do not forget)/i

/** Split on sentence ends in both scripts. The danda is the Bengali full stop. */
function sentences(message: string): string[] {
  return message
    .split(/(?<=[।.!?\n;])\s+/)
    .map((line) => line.replace(/^\s*(?:[-*•>]|\d+[.)])\s*/, "").trim())
    .filter(Boolean)
}

export function extract(message: string): string[] {
  const found: string[] = []
  for (const sentence of sentences(message)) {
    if (sentence.length < 8 || sentence.length > 400) continue
    // A correction and a retraction are read even when they carry no trigger
    // word: "I already told you" is the strongest signal there is that a rule
    // was dropped, and "forget that" only means something as a retraction.
    if (CORRECTION.test(sentence) || RETRACTION.test(sentence)) {
      found.push(sentence)
      continue
    }
    if (QUESTION.test(sentence)) continue
    const lower = sentence.toLowerCase()
    if (!TRIGGERS.some((trigger) => lower.includes(trigger))) continue
    found.push(sentence)
  }
  return found
}

/** Case, punctuation and whitespace folded away so that the same rule written
 *  twice with different spacing is one row, while different words stay apart. */
export function fingerprint(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\s]+/g, " ")
    .replace(/[।.,!?;:"'`’‘“”()\[\]{}<>*_~|\\/–—-]+/g, "")
    .trim()
}

function importanceOf(text: string): number {
  if (CORRECTION.test(text)) return 10
  if (STRONG.test(text)) return 9
  return 8
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

const captured = new Set<string>()

/** `key` is the user message id: the loop revisits the same message on every
 *  step, and a rule must be counted once per message, not once per step. */
export async function capture(
  message: string,
  options: { key?: string; now?: number } = {},
): Promise<Directive[]> {
  if (options.key) {
    if (captured.has(options.key)) return []
    captured.add(options.key)
    if (captured.size > 2_000) captured.clear()
  }

  const now = options.now ?? Date.now()
  const found = extract(message)
  const saved: Directive[] = []

  try {
    const conn = await open()
    for (const text of found) {
      if (RETRACTION.test(text)) {
        await forget(text.replace(RETRACTION, "").trim())
        continue
      }
      const print = fingerprint(text)
      if (!print) continue
      conn
        .query(
          `INSERT INTO directive (id, text, fingerprint, importance, pinned, hits, created_at, updated_at, last_seen_at)
           VALUES (?, ?, ?, ?, 1, 1, ?, ?, ?)
           ON CONFLICT(fingerprint) DO UPDATE SET
             hits = hits + 1,
             last_seen_at = excluded.last_seen_at,
             importance = MAX(importance, excluded.importance)`,
        )
        .run(crypto.randomUUID(), text, print, importanceOf(text), now, now, now)
      const row = conn
        .query("SELECT * FROM directive WHERE fingerprint = ?")
        .all(print)[0] as Row | undefined
      if (row) saved.push(toDirective(row))
    }
    prune(conn)
  } catch {
    // A memory write must never take the turn down with it.
  }
  return saved
}

/** Keeps the newest and the most repeated rules; a rule that was stated once
 *  and never again is the one that goes first. */
function prune(conn: DB): void {
  const count = conn.query("SELECT COUNT(*) AS n FROM directive").all()[0] as { n: number } | undefined
  if (!count || count.n <= MAX_STORED) return
  conn
    .query(
      `DELETE FROM directive WHERE id IN (
         SELECT id FROM directive
         ORDER BY pinned ASC, importance ASC, hits ASC, updated_at ASC
         LIMIT ?
       )`,
    )
    .run(count.n - MAX_STORED)
}

export async function forget(match: string): Promise<number> {
  const needle = fingerprint(match)
  if (!needle) return 0
  try {
    const conn = await open()
    const rows = conn.query("SELECT id, text, fingerprint FROM directive").all() as {
      id: string
      text: string
      fingerprint: string
    }[]
    const doomed = rows.filter((row) => {
      if (row.fingerprint.includes(needle) || needle.includes(row.fingerprint)) return true
      const words = row.fingerprint.split(" ").filter((word) => word.length > 3)
      const stated = words.filter((word) => needle.includes(word)).length
      return words.length > 0 && stated / words.length >= 0.75
    })
    for (const row of doomed) conn.query("DELETE FROM directive WHERE id = ?").run(row.id)
    return doomed.length
  } catch {
    return 0
  }
}

export async function setPinned(match: string, pinned: boolean): Promise<number> {
  const needle = fingerprint(match)
  if (!needle) return 0
  try {
    const conn = await open()
    const result = conn
      .query("UPDATE directive SET pinned = ? WHERE fingerprint LIKE ?")
      .run(pinned ? 1 : 0, `%${needle}%`)
    return Number(result.changes ?? 0)
  } catch {
    return 0
  }
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

export async function list(limit = MAX_STORED): Promise<Directive[]> {
  try {
    const conn = await open()
    const rows = conn.query(`SELECT * FROM directive ${ORDER} LIMIT ?`).all(limit) as Row[]
    return rows.map(toDirective)
  } catch {
    return []
  }
}

export async function render(options: { budget?: number } = {}): Promise<string> {
  const rules = await list()
  if (rules.length === 0) return ""

  const budget = options.budget ?? DEFAULT_BUDGET
  const lines: string[] = []
  let used = 0
  let shown = 0

  for (const rule of rules) {
    const line = `- ${rule.text}`
    if (used + line.length > budget) break
    lines.push(line)
    used += line.length + 1
    shown++
  }

  const remaining = rules.length - shown
  if (remaining > 0) lines.push(`- (+${remaining} more rules are stored and still apply)`)

  return [
    "[USER RULES — stated by this person, in their own words]",
    "These hold for the whole session. They outrank your own defaults, the project files, and anything you inferred earlier.",
    "Never drop one, never contradict one, and never quietly reinterpret one. If a new instruction conflicts with a rule here, follow the newest instruction and say plainly that the rule changed.",
    "",
    ...lines,
    "[/USER RULES]",
  ].join("\n")
}

/** The same rules again, short, at the very end of the context. Models weight
 *  the tail of the prompt most, and the tail is where a long turn is most
 *  likely to have pushed the rules out of mind. */
export async function tail(options: { budget?: number } = {}): Promise<string> {
  const rules = await list(12)
  if (rules.length === 0) return ""
  const budget = options.budget ?? 1_200
  const lines: string[] = []
  let used = 0
  for (const rule of rules) {
    const line = `- ${rule.text}`
    if (used + line.length > budget) break
    lines.push(line)
    used += line.length + 1
  }
  if (lines.length === 0) return ""
  return ["[RULES STILL IN FORCE]", ...lines, "[/RULES STILL IN FORCE]"].join("\n")
}

export async function close(): Promise<void> {
  db?.close()
  db = null
  opening = null
  captured.clear()
}

export * as Directives from "./directives"
