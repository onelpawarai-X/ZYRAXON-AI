# @zyraxon-ai/own-desktop-commander

Sandboxed filesystem and process automation exposed as MCP tools — the
self-owned replacement for `@wonderwhy-er/desktop-commander`.

## Usage

```ts
import { createDesktopCommander } from "@zyraxon-ai/own-desktop-commander"

const commander = createDesktopCommander({
  allowedDirectories: ["/workspace/project"],
  readOnly: false,
  maxFileBytes: 8 * 1024 * 1024,
  process: { defaultTimeoutMs: 60_000, maxOutputBytes: 1_000_000 },
})

const response = await commander.server.handle(JSON.stringify({
  jsonrpc: "2.0", id: 1, method: "tools/call",
  params: { name: "read_file", arguments: { path: "README.md", length: 200 } },
}))
```

## Tools (16)

| Filesystem | Processes |
| --- | --- |
| `read_file`, `read_multiple_files`, `write_file`, `edit_file` | `start_process`, `read_process_output` |
| `create_directory`, `list_directory`, `directory_tree` | `interact_with_process`, `list_processes` |
| `move_file`, `delete_path`, `get_file_info`, `search_files` | `kill_process`, `wait_for_process` |

## Safety model

* **Path sandbox** — every path is resolved (including symlinks) and must live
  under one of the allowed directories; traversal and symlink escapes are
  recorded in `guard.violations` and rejected.
* **Read-only mode** — mutating tools fail fast before touching disk.
* **Atomic writes** — temp file + rename, optional `.bak` backup, size limits.
* **Command guard** — destructive binaries and shell-injection patterns are
  blocked before spawn; child processes are killed on timeout, output is bounded
  by a ring buffer that reports dropped bytes.

## Behaviour details

* `read_file` pages by byte offset/length and returns `encoding: "base64"` for
  binary content.
* `edit_file` refuses ambiguous replacements unless `all: true`; regex mode
  supports capture-group substitution.
* `search_files` supports literal or regex matching with glob filtering and a
  result cap.
* `delete_path` supports `dryRun` to preview the exact paths removed.

## Tests

`bun test` — sandbox escapes, read-only gating, paging/binary detection, atomic
writes and backups, ambiguous edits, glob search, dry-run deletes, process
output capture, stdin interaction, timeout enforcement and the MCP surface.
