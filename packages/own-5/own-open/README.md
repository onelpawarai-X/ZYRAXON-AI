# @zyraxon-ai/own-open

Replaces [`open`](https://npmjs.com/open). Opens URLs, files and applications with the right platform
handler.

## Features

- macOS `open` (`-a`, `-n`, `-g`, `-W`), Windows `cmd /c start`, WSL (`wslview` or `cmd.exe`) and Linux
  (`xdg-open`/`gio`, `gtk-launch` for apps).
- Options: `wait`, `background`, `newInstance`, `app` (string or `{ name, arguments }`),
  `allowNonzeroExitCode`.
- `buildOpenCommand(target, options, platform)` for testable command construction without spawning.
- `openApp(name)`, `getApps()` (macOS bundles / Linux `.desktop` entries), `detectPlatform()`/`isWsl()`.
- Detached, unref'ed child processes by default; `wait: true` resolves on exit and rejects with
  `OpenError` (code `EEXIT`) on non-zero status.

## Usage

```ts
import open, { buildOpenCommand, openApp } from "@zyraxon-ai/own-open"

await open("https://zyraxon.ai")
await open("report.pdf", { app: "Preview", wait: true })
buildOpenCommand("x", {}, "darwin")   // { command: "open", args: ["x"] }
await openApp("Visual Studio Code")
```

## API

| Export | Purpose |
|---|---|
| `default` / `open` | Open a URL or file |
| `openApp` | Launch an application |
| `getApps` | Enumerate installed applications |
| `buildOpenCommand` | Pure command builder |
| `detectPlatform` / `isWsl` | Platform detection |
| `OpenError` | Handler failures |

## Notes

Targets are validated before spawning, and Windows commands use verbatim arguments with quoted paths so
spaces and shell metacharacters are preserved.
