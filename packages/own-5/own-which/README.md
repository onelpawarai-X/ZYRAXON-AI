# @zyraxon-ai/own-which

Replaces [`which`](https://npmjs.com/which). Resolve executables across `PATH` with Windows `PATHEXT`
support, POSIX executable checks, caching and all-match lookup.

## Features

- Sync (`whichSync`, `whichAllSync`) and async (`which`, `whichAll`) APIs.
- Windows `PATHEXT` expansion (`.COM`, `.EXE`, `.BAT`, `.CMD`, configurable).
- POSIX executable-bit verification, skippable with `checkExecutable: false`.
- Relative/absolute command support resolved against `cwd`; `~` expansion in `PATH`.
- TTL cache with hit/miss counters (`cacheStats`, `clearCache`).
- `nothrow` mode plus a typed `WhichError` (`code: "ENOENT"`).

## Usage

```ts
import which from "@zyraxon-ai/own-which"

const node = which.sync("node")
const allPython = which.allSync("python", { all: true })
const git = await which("git", { path: process.env.PATH, nothrow: true })
```

## API

| Export | Purpose |
|---|---|
| `whichSync(cmd, opts)` / `which(cmd, opts)` | First match |
| `whichAllSync(cmd, opts)` / `whichAll(cmd, opts)` | Every match |
| `clearCache()` / `cacheStats()` | Cache control and metrics |
| `WhichError` | Thrown when `nothrow` is false and nothing matches |

## Notes

Caching defaults to a 5 s TTL keyed by command, `PATH`, `PATHEXT`, `cwd` and lookup mode, so changing the
environment invalidates results naturally. Lookups never spawn a shell.
