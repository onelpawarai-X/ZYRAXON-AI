# @zyraxon-ai/own-cross-spawn

Replaces [`cross-spawn`](https://npmjs.com/cross-spawn). Portable `spawn`/`spawnSync` with shebang
handling, Windows shim support and clearer ENOENT diagnostics.

## Features

- POSIX: resolves `PATH` commands and runs scripts through their shebang interpreter (`env -S` aware).
- Windows: resolves via `PATHEXT`, wraps `.cmd`/`.bat` shims in `cmd.exe /d /s /c` with correct
  argument escaping (`escapeArgument`, `escapeCommand`, double-escape mode for nested shells).
- `spawn`, `spawnSync`, `resolveCommand`/`parse`, `parseShebang`, `getShebang`, `verifyENOENT`.
- Default export mirrors `cross-spawn` (`crossSpawn.spawn`, `.sync`, `.parse`, `.escape`, …).

## Usage

```ts
import crossSpawn from "@zyraxon-ai/own-cross-spawn"

const child = crossSpawn("npm", ["--version"], { stdio: "pipe" })
const { status, stdout } = crossSpawn.sync("git", ["rev-parse", "HEAD"])
crossSpawn.parseShebang("#!/usr/bin/env -S node --enable-source-maps")
// { command: "/usr/bin/env", args: ["node", "--enable-source-maps"] }
```

## API

| Export | Purpose |
|---|---|
| `default` / `spawn` | Async spawn with resolution |
| `spawnSync` / `sync` | Synchronous spawn |
| `resolveCommand` / `parse` | Command/interpreter resolution |
| `parseShebang` / `getShebang` | Shebang parsing |
| `escapeArgument` / `escapeCommand` | Windows quoting |
| `verifyENOENT` | Error enrichment |

## Notes

Scripts without a shebang are executed directly; scripts with one are run through the interpreter with
the script path as the first argument, matching POSIX `execve` behaviour.
