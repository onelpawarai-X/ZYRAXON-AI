// Copyright (c) 2026 onelpawarai. All rights reserved.

import type { CloudEvent } from "./cloud-client"

export type CloudFileDiff = {
  file: string
  patch: string
  additions: number
  deletions: number
  status: "added" | "deleted" | "modified"
}

type Edit = { kind: "create" | "replace" | "insert" | "delete"; before: string; after: string }

const PATH_KEYS = ["path", "file_path", "filePath", "file", "filename"]
const lines = (value: string) => (value === "" ? [] : value.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n"))
const str = (value: unknown) => (typeof value === "string" ? value : undefined)

/** What one tool call did to one file, or nothing when it only read. */
function editOf(args: Record<string, unknown>): { file: string; edit: Edit } | undefined {
  const file = PATH_KEYS.map((key) => str(args[key])).find((value) => !!value)
  if (!file) return
  const command = str(args.command)?.toLowerCase() ?? ""
  if (command === "view" || command === "undo_edit") return
  const created = str(args.file_text) ?? str(args.content) ?? str(args.text) ?? str(args.contents)
  const before = str(args.old_str) ?? str(args.old_string) ?? str(args.oldText)
  const after = str(args.new_str) ?? str(args.new_string) ?? str(args.newText)
  if (command === "create" || (created !== undefined && before === undefined && after === undefined))
    return created === undefined ? undefined : { file, edit: { kind: "create", before: "", after: created } }
  if (command === "insert" && after !== undefined) return { file, edit: { kind: "insert", before: "", after } }
  if (before !== undefined || after !== undefined)
    return { file, edit: { kind: "replace", before: before ?? "", after: after ?? "" } }
}

/**
 * The same unified diffs a session's review panel reads, rebuilt from the file
 * edits the cloud agent made. The cloud keeps no git view for the desktop to ask,
 * so each edit it ran (create, replace, insert) becomes a hunk of its file.
 */
export function diffsFromEvents(events: readonly CloudEvent[]): CloudFileDiff[] {
  const files = new Map<string, Edit[]>()
  for (const event of events) {
    if (!event.args || !event.tool || event.output !== undefined) continue
    if (!/edit|write|create|replace|patch|insert/i.test(event.tool)) continue
    const found = editOf(event.args)
    if (!found) continue
    files.set(found.file, [...(files.get(found.file) ?? []), found.edit])
  }
  return [...files.entries()].map(([file, edits]) => {
    let add = 0
    let del = 0
    let oldLine = 1
    let newLine = 1
    const body: string[] = []
    for (const edit of edits) {
      const removed = lines(edit.before)
      const added = lines(edit.after)
      add += added.length
      del += removed.length
      body.push(`@@ -${edit.kind === "create" ? 0 : oldLine},${removed.length} +${newLine},${added.length} @@`)
      body.push(...removed.map((line) => `-${line}`), ...added.map((line) => `+${line}`))
      oldLine += removed.length
      newLine += added.length
    }
    const status = edits[0]?.kind === "create" ? "added" : "modified"
    const patch = [`--- ${status === "added" ? "/dev/null" : `a/${file}`}`, `+++ b/${file}`, ...body].join("\n")
    return { file, patch, additions: add, deletions: del, status }
  })
}
