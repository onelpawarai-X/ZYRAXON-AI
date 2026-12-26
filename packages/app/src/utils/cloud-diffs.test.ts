import { expect, test } from "bun:test"
import { diffsFromEvents } from "./cloud-diffs"

const ev = (id: string, args: Record<string, unknown>) => ({ id, timestamp: "", type: "action", text: "", tool: "str_replace_editor", args })

test("create then replace gives one added file with both hunks", () => {
  const out = diffsFromEvents([
    ev("1", { command: "create", path: "/a.txt", file_text: "one\ntwo\n" }),
    ev("2", { command: "str_replace", path: "/a.txt", old_str: "two", new_str: "three\nfour" }),
    ev("3", { command: "view", path: "/a.txt" }),
  ])
  expect(out.length).toBe(1)
  expect(out[0]!.status).toBe("added")
  expect(out[0]!.additions).toBe(4)
  expect(out[0]!.deletions).toBe(1)
  expect(out[0]!.patch).toContain("@@ ")
})
