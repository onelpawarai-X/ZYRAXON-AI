// Copyright (c) 2027 onelpawarai. All rights reserved.

import type { CallToolResult, JsonSchema, ToolDefinition } from "@zyraxon-ai/own-mcp-browser"
import { text } from "@zyraxon-ai/own-mcp-browser"
import type { FileService } from "./files"
import type { ProcessService } from "./processes"

function json(value: unknown): CallToolResult {
  return { content: [text(JSON.stringify(value, null, 2))], structuredContent: value as Record<string, unknown> }
}

const pathProperty: JsonSchema = { type: "string", description: "Absolute path, or a path relative to the first allowed directory." }

/** Filesystem + process tools, exposed through the ZYRAXON MCP server. */
export function desktopCommanderTools(files: FileService, processes: ProcessService): ToolDefinition[] {
  return [
    {
      name: "read_file",
      title: "Read file",
      description: "Read a text or binary file, with byte offset/length paging.",
      inputSchema: {
        type: "object",
        properties: {
          path: pathProperty,
          offset: { type: "integer", minimum: 0 },
          length: { type: "integer", minimum: 1, maximum: 4 * 1024 * 1024 },
          encoding: { type: "string", enum: ["utf8", "base64"] },
        },
        required: ["path"],
        additionalProperties: false,
      },
      handler(args) {
        return json(files.read(String(args.path), { offset: args.offset as number | undefined, length: args.length as number | undefined, encoding: args.encoding as "utf8" | "base64" | undefined }))
      },
    },
    {
      name: "read_multiple_files",
      title: "Read multiple files",
      description: "Read several files in one call; failures are reported per file.",
      inputSchema: {
        type: "object",
        properties: { paths: { type: "array", items: { type: "string" }, maxItems: 50 } },
        required: ["paths"],
        additionalProperties: false,
      },
      handler(args) {
        return json({ files: files.readMultiple((args.paths as string[]) ?? []) })
      },
    },
    {
      name: "write_file",
      title: "Write file",
      description: "Atomically write a file (temp file + rename), optionally keeping a .bak backup.",
      mutating: true,
      inputSchema: {
        type: "object",
        properties: {
          path: pathProperty,
          content: { type: "string" },
          encoding: { type: "string", enum: ["utf8", "base64"] },
          backup: { type: "boolean", default: false },
          createDirectories: { type: "boolean", default: true },
        },
        required: ["path", "content"],
        additionalProperties: false,
      },
      handler(args) {
        return json(
          files.write(String(args.path), String(args.content), {
            encoding: args.encoding as "utf8" | "base64" | undefined,
            backup: args.backup === true,
            createDirectories: args.createDirectories !== false,
          }),
        )
      },
    },
    {
      name: "edit_file",
      title: "Edit file",
      description: "Replace exact text (or a regex) inside a file. Refuses ambiguous single replacements.",
      mutating: true,
      inputSchema: {
        type: "object",
        properties: {
          path: pathProperty,
          search: { type: "string", minLength: 1 },
          replace: { type: "string" },
          all: { type: "boolean", default: false },
          regex: { type: "boolean", default: false },
        },
        required: ["path", "search", "replace"],
        additionalProperties: false,
      },
      handler(args) {
        return json(files.edit(String(args.path), String(args.search), String(args.replace), { all: args.all === true, regex: args.regex === true }))
      },
    },
    {
      name: "create_directory",
      title: "Create directory",
      description: "Create a directory recursively.",
      mutating: true,
      inputSchema: { type: "object", properties: { path: pathProperty }, required: ["path"], additionalProperties: false },
      handler(args) {
        return json(files.createDirectory(String(args.path)))
      },
    },
    {
      name: "list_directory",
      title: "List directory",
      description: "List directory entries with sizes and timestamps, optionally recursing.",
      inputSchema: {
        type: "object",
        properties: { path: pathProperty, depth: { type: "integer", minimum: 0, maximum: 10 }, showHidden: { type: "boolean", default: false } },
        required: ["path"],
        additionalProperties: false,
      },
      handler(args) {
        return json({ entries: files.list(String(args.path), { depth: args.depth as number | undefined, showHidden: args.showHidden === true }) })
      },
    },
    {
      name: "directory_tree",
      title: "Directory tree",
      description: "Return a nested directory tree for quick orientation.",
      inputSchema: {
        type: "object",
        properties: { path: pathProperty, depth: { type: "integer", minimum: 1, maximum: 8 }, maxNodes: { type: "integer", minimum: 10, maximum: 20_000 } },
        required: ["path"],
        additionalProperties: false,
      },
      handler(args) {
        return json(files.tree(String(args.path), { depth: args.depth as number | undefined, maxNodes: args.maxNodes as number | undefined }))
      },
    },
    {
      name: "move_file",
      title: "Move file",
      description: "Move or rename a file or directory inside the sandbox.",
      mutating: true,
      inputSchema: {
        type: "object",
        properties: { source: { type: "string" }, destination: { type: "string" } },
        required: ["source", "destination"],
        additionalProperties: false,
      },
      handler(args) {
        return json(files.move(String(args.source), String(args.destination)))
      },
    },
    {
      name: "delete_path",
      title: "Delete path",
      description: "Delete a file or directory. Supports dry runs to preview the exact paths that would be removed.",
      mutating: true,
      inputSchema: {
        type: "object",
        properties: { path: pathProperty, recursive: { type: "boolean", default: false }, dryRun: { type: "boolean", default: false } },
        required: ["path"],
        additionalProperties: false,
      },
      handler(args) {
        return json(files.remove(String(args.path), { recursive: args.recursive === true, dryRun: args.dryRun === true }))
      },
    },
    {
      name: "get_file_info",
      title: "File info",
      description: "Stat a path: size, timestamps, permissions and type.",
      inputSchema: { type: "object", properties: { path: pathProperty }, required: ["path"], additionalProperties: false },
      handler(args) {
        return json(files.info(String(args.path)))
      },
    },
    {
      name: "search_files",
      title: "Search files",
      description: "Search file contents by literal text or regex with glob filtering.",
      inputSchema: {
        type: "object",
        properties: {
          path: pathProperty,
          pattern: { type: "string", minLength: 1 },
          regex: { type: "boolean", default: false },
          glob: { type: "string" },
          ignoreCase: { type: "boolean", default: false },
          maxResults: { type: "integer", minimum: 1, maximum: 5_000 },
        },
        required: ["path", "pattern"],
        additionalProperties: false,
      },
      handler(args) {
        const matches = files.search({
          path: String(args.path),
          pattern: String(args.pattern),
          regex: args.regex === true,
          glob: args.glob as string | undefined,
          ignoreCase: args.ignoreCase === true,
          maxResults: args.maxResults as number | undefined,
        })
        return json({ count: matches.length, matches })
      },
    },
    {
      name: "start_process",
      title: "Start process",
      description: "Spawn a process with bounded output capture and an optional timeout.",
      mutating: true,
      inputSchema: {
        type: "object",
        properties: {
          command: { type: "string", minLength: 1 },
          args: { type: "array", items: { type: "string" }, maxItems: 64 },
          cwd: { type: "string" },
          timeoutMs: { type: "integer", minimum: 100, maximum: 3_600_000 },
        },
        required: ["command"],
        additionalProperties: false,
      },
      handler(args) {
        return json(processes.start({ command: String(args.command), args: (args.args as string[]) ?? [], cwd: args.cwd as string | undefined, timeoutMs: args.timeoutMs as number | undefined }))
      },
    },
    {
      name: "read_process_output",
      title: "Read process output",
      description: "Read buffered stdout/stderr for a process, optionally only the tail.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string" },
          stream: { type: "string", enum: ["stdout", "stderr", "both"], default: "both" },
          tail: { type: "integer", minimum: 1, maximum: 1_000_000 },
        },
        required: ["id"],
        additionalProperties: false,
      },
      handler(args) {
        return json(processes.output(String(args.id), { stream: args.stream as "stdout" | undefined, tail: args.tail as number | undefined }))
      },
    },
    {
      name: "interact_with_process",
      title: "Write to process",
      description: "Send input to a running process's stdin.",
      mutating: true,
      inputSchema: {
        type: "object",
        properties: { id: { type: "string" }, input: { type: "string" }, newline: { type: "boolean", default: true } },
        required: ["id", "input"],
        additionalProperties: false,
      },
      handler(args) {
        processes.write(String(args.id), String(args.input), { newline: args.newline !== false })
        return json({ id: args.id, written: String(args.input).length })
      },
    },
    {
      name: "list_processes",
      title: "List processes",
      description: "List processes started by this session.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      handler() {
        return json({ processes: processes.list() })
      },
    },
    {
      name: "kill_process",
      title: "Kill process",
      description: "Send a signal to a managed process.",
      mutating: true,
      inputSchema: {
        type: "object",
        properties: { id: { type: "string" }, signal: { type: "string", enum: ["SIGTERM", "SIGKILL", "SIGINT"] } },
        required: ["id"],
        additionalProperties: false,
      },
      handler(args) {
        return json(processes.kill(String(args.id), (args.signal as NodeJS.Signals) ?? "SIGTERM"))
      },
    },
    {
      name: "wait_for_process",
      title: "Wait for process",
      description: "Wait until a process exits and return its exit code.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "string" }, timeoutMs: { type: "integer", minimum: 100, maximum: 600_000 } },
        required: ["id"],
        additionalProperties: false,
      },
      async handler(args) {
        return json(await processes.wait(String(args.id), (args.timeoutMs as number) ?? 30_000))
      },
    },
  ]
}
