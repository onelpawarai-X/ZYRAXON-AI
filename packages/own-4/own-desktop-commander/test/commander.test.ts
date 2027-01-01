// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createDesktopCommander, FileService, matchesGlob, PathGuard, ProcessService, RingBuffer, type DesktopCommander } from "../src/index.ts"

const root = mkdtempSync(join(tmpdir(), "zyraxon-commander-"))
const outside = mkdtempSync(join(tmpdir(), "zyraxon-outside-"))

let commander: DesktopCommander

beforeAll(() => {
  mkdirSync(join(root, "src"), { recursive: true })
  writeFileSync(join(root, "src", "index.ts"), "export const answer = 42\n// TODO: refactor\n")
  writeFileSync(join(root, "README.md"), "# Fixture\n\nTODO: document everything\n")
  writeFileSync(join(outside, "secret.txt"), "top secret")
  symlinkSync(join(outside, "secret.txt"), join(root, "escape.txt"))
  commander = createDesktopCommander({ allowedDirectories: [root], process: { defaultTimeoutMs: 10_000 } })
})

afterAll(() => {
  commander.close()
  rmSync(root, { recursive: true, force: true })
  rmSync(outside, { recursive: true, force: true })
})

async function tool(name: string, args: Record<string, unknown>) {
  const response = await commander.server.handle(JSON.stringify({ jsonrpc: "2.0", id: Math.random(), method: "tools/call", params: { name, arguments: args } }))
  return (response as { result: { content: Array<{ text: string }>; isError?: boolean; structuredContent?: Record<string, unknown> } }).result
}

describe("path guard", () => {
  test("rejects traversal, symlink escapes and absolute paths outside the sandbox", () => {
    const guard = new PathGuard({ allowedDirectories: [root] })
    expect(guard.resolve("src/index.ts")).toBe(join(root, "src", "index.ts"))
    expect(() => guard.resolve("../etc/passwd")).toThrow(/outside allowed directories/)
    expect(() => guard.resolve("/etc/passwd")).toThrow(/outside allowed directories/)
    expect(() => guard.resolve("escape.txt")).toThrow(/outside allowed directories/)
    expect(guard.violations.length).toBe(3)
    expect(guard.isInside("src/index.ts")).toBe(true)
    expect(guard.isInside("../nope")).toBe(false)
  })

  test("read-only guards block writes but allow reads", () => {
    const guard = new PathGuard({ allowedDirectories: [root], readOnly: true })
    expect(guard.resolve("README.md")).toContain("README.md")
    expect(() => guard.resolveWrite("README.md")).toThrow(/read-only/)
    expect(() => guard.resolveWrite("new-file.txt")).toThrow(/read-only/)
  })
})

describe("file service", () => {
  test("reads with paging and detects binary content", () => {
    const files = new FileService(new PathGuard({ allowedDirectories: [root] }))
    const full = files.read("README.md")
    expect(full.content).toContain("TODO: document")
    expect(full.encoding).toBe("utf8")
    const slice = files.read("README.md", { offset: 0, length: 5 })
    expect(slice.content).toBe("# Fix")
    expect(slice.truncated).toBe(true)
    expect(slice.totalBytes).toBe(full.totalBytes)
    writeFileSync(join(root, "blob.bin"), Buffer.from([0, 1, 2, 3]))
    expect(files.read("blob.bin").encoding).toBe("base64")
  })

  test("writes atomically, backs up and refuses oversized payloads", () => {
    const files = new FileService(new PathGuard({ allowedDirectories: [root], maxFileBytes: 32 }))
    const created = files.write("nested/deep/file.txt", "hello")
    expect(created.created).toBe(true)
    expect(files.read("nested/deep/file.txt").content).toBe("hello")
    files.write("nested/deep/file.txt", "hello again", { backup: true })
    expect(files.read("nested/deep/file.txt.bak").content).toBe("hello")
    expect(() => files.write("nested/deep/big.txt", "x".repeat(64))).toThrow(/exceeds/)
  })

  test("edits exact text and rejects ambiguous replacements", () => {
    const files = new FileService(new PathGuard({ allowedDirectories: [root] }))
    writeFileSync(join(root, "edit.txt"), "one two two")
    expect(() => files.edit("edit.txt", "two", "three")).toThrow(/appears 2 times/)
    expect(files.edit("edit.txt", "two", "three", { all: true }).replacements).toBe(2)
    expect(files.read("edit.txt").content).toBe("one three three")
    expect(files.edit("edit.txt", "thr(e+)", "THR$1", { regex: true, all: true }).replacements).toBe(2)
    expect(() => files.edit("edit.txt", "missing", "x")).toThrow(/not found/)
  })

  test("lists, trees, moves, searches and deletes", () => {
    const files = new FileService(new PathGuard({ allowedDirectories: [root] }))
    const entries = files.list(".", { depth: 2, showHidden: false })
    expect(entries.some((entry) => entry.name === "src" && entry.type === "directory")).toBe(true)
    const tree = files.tree(".", { depth: 2 })
    expect(tree.type).toBe("directory")
    expect(tree.children!.some((child) => child.name === "src")).toBe(true)

    const matches = files.search({ path: ".", pattern: "TODO" })
    expect(matches.length).toBe(2)
    expect(matches.every((match) => match.line > 0)).toBe(true)
    const globbed = files.search({ path: ".", pattern: "TODO", glob: "*.ts" })
    expect(globbed.length).toBe(1)
    expect(globbed[0]!.path.endsWith("index.ts")).toBe(true)

    const moved = files.move("nested/deep/file.txt", "nested/moved.txt")
    expect(moved.to).toContain("moved.txt")
    const preview = files.remove("nested", { recursive: true, dryRun: true })
    expect(preview.removed.length).toBeGreaterThan(1)
    expect(files.list(".").some((entry) => entry.name === "nested")).toBe(true)
    files.remove("nested", { recursive: true })
    expect(files.list(".").some((entry) => entry.name === "nested")).toBe(false)
  })

  test("matches globs used by search", () => {
    expect(matchesGlob("src/index.ts", "*.ts")).toBe(true)
    expect(matchesGlob("src/index.ts", "src/**/*.ts")).toBe(true)
    expect(matchesGlob("src/index.ts", "*.md")).toBe(false)
    expect(matchesGlob("a/b/c.ts", "**/c.ts")).toBe(true)
  })
})

describe("process service", () => {
  test("captures stdout/stderr, waits and reports exit codes", async () => {
    const processes = new ProcessService()
    const record = processes.start({ command: "bun", args: ["-e", "console.log('out'); console.error('err')"] })
    const finished = await processes.wait(record.id, 20_000)
    expect(finished.status).toBe("exited")
    expect(finished.exitCode).toBe(0)
    const output = processes.output(record.id)
    expect(output.stdout).toContain("out")
    expect(output.stderr).toContain("err")
    processes.closeAll()
  })

  test("streams stdin into a process", async () => {
    const processes = new ProcessService()
    const record = processes.start({ command: "bun", args: ["-e", "process.stdin.on('data', (chunk) => process.stdout.write('echo:' + chunk.toString().trim() + '\\n'))"] })
    processes.write(record.id, "ping")
    await Bun.sleep(300)
    expect(processes.output(record.id).stdout).toContain("echo:ping")
    processes.kill(record.id, "SIGKILL")
    processes.closeAll()
  })

  test("enforces the command guard and timeout", async () => {
    const processes = new ProcessService({ defaultTimeoutMs: 200 })
    expect(() => processes.start({ command: "rm", args: ["-rf", "/"] })).toThrow(/blocked by policy/)
    expect(() => processes.start({ command: "bun", args: ["-e", "require('child_process').execSync('shutdown')"] })).toThrow(/blocked by policy/)
    const record = processes.start({ command: "bun", args: ["-e", "setTimeout(() => {}, 5000)"] })
    const finished = await processes.wait(record.id, 10_000)
    expect(finished.status).toBe("failed")
    expect(finished.exitCode).not.toBe(0)
    processes.closeAll()
  })

  test("bounds output with a ring buffer", () => {
    const buffer = new RingBuffer(10)
    buffer.push("12345")
    buffer.push("67890")
    buffer.push("abcdef")
    expect(buffer.toString().length).toBeLessThanOrEqual(10)
    expect(buffer.dropped).toBeGreaterThan(0)
    expect(buffer.toString(3)).toBe("def")
  })
})

describe("mcp tools", () => {
  test("round-trips filesystem operations through the MCP surface", async () => {
    const write = await tool("write_file", { path: "mcp/file.txt", content: "alpha\nbeta\n" })
    expect(write.isError).toBeUndefined()
    const read = await tool("read_file", { path: "mcp/file.txt" })
    expect((read.structuredContent as { content: string }).content).toBe("alpha\nbeta\n")
    const edit = await tool("edit_file", { path: "mcp/file.txt", search: "beta", replace: "gamma" })
    expect((edit.structuredContent as { replacements: number }).replacements).toBe(1)
    const info = await tool("get_file_info", { path: "mcp/file.txt" })
    expect((info.structuredContent as { size: number }).size).toBe(12)
    const listed = await tool("list_directory", { path: "mcp" })
    expect((listed.structuredContent as { entries: unknown[] }).entries).toHaveLength(1)
    const tree = await tool("directory_tree", { path: "mcp", depth: 2 })
    expect((tree.structuredContent as { type: string }).type).toBe("directory")
    const searched = await tool("search_files", { path: ".", pattern: "gamma" })
    expect((searched.structuredContent as { count: number }).count).toBe(1)
    const removed = await tool("delete_path", { path: "mcp", recursive: true })
    expect((removed.structuredContent as { removed: string[] }).removed.length).toBeGreaterThan(0)
  })

  test("reports sandbox violations as tool errors", async () => {
    const escape = await tool("read_file", { path: "../outside.txt" })
    expect(escape.isError).toBe(true)
    expect(escape.content[0]!.text).toContain("outside allowed directories")
  })

  test("runs and supervises processes through MCP tools", async () => {
    const started = await tool("start_process", { command: "bun", args: ["-e", "console.log('mcp-process')"], timeoutMs: 20_000 })
    const id = (started.structuredContent as { id: string }).id
    const waited = await tool("wait_for_process", { id, timeoutMs: 20_000 })
    expect((waited.structuredContent as { exitCode: number }).exitCode).toBe(0)
    const output = await tool("read_process_output", { id })
    expect((output.structuredContent as { stdout: string }).stdout).toContain("mcp-process")
    const list = await tool("list_processes", {})
    expect((list.structuredContent as { processes: unknown[] }).processes.length).toBeGreaterThan(0)
  })

  test("rejects invalid arguments before touching the filesystem", async () => {
    const invalid = await tool("read_file", {})
    expect(invalid.isError).toBe(true)
    expect(invalid.content[0]!.text).toContain("arguments.path is required")
  })
})
