# @zyraxon-ai/own-debug

Replaces [`debug`](https://npmjs.com/debug). Namespaced logging with `DEBUG`-style patterns, colours,
printf formatters, timers and JSON output — zero dependencies.

## Features

- `DEBUG`-compatible enable syntax: `app:*,-app:noisy`, wildcard and skip patterns.
- Per-namespace timers (`+250ms`), optional ISO timestamps and `DEBUG_HIDE_DATE`.
- printf formatters `%s %d %i %f %j %o %O %c %%` with `DEBUG_DEPTH`/`DEBUG_SHOW_HIDDEN` support.
- ANSI 256-colour namespaces with stable hashing and colour inheritance through `extend()`.
- Structured `DEBUG_FORMAT=json` output (namespace, time, diff, raw args).
- Pluggable sink (`createDebug.log`) and clock (`createDebug.diff`) — both fully testable.
- `createDebug.instances`, `reset()`, `destroy()` for long-lived processes and tests.

## Usage

```ts
import createDebug from "@zyraxon-ai/own-debug"

createDebug.enable("app:*,-app:noisy")
const log = createDebug("app:db")
log("connected to %s in %dms", "postgres", 12)
const sql = log.extend("sql")   // app:db:sql
sql("select 1")
```

## API

| Export | Purpose |
|---|---|
| `createDebug(namespace, options?)` | Create a namespaced logger |
| `createDebug.enable(namespaces)` | Set `DEBUG` patterns |
| `createDebug.disable()` / `enabled(ns)` | Disable / inspect matching |
| `createDebug.log` | Output sink (default: stderr) |
| `createDebug.format` | `"human"` or `"json"` |
| `createDebug.humanize(ms)` | Duration formatting (uses `@zyraxon-ai/own-ms`) |
| `formatArgs(args)` | Standalone printf formatter |

## Notes

The sink receives one fully formatted line, which makes assertions trivial without patching `process.stderr`.
Colours are auto-disabled for non-TTY streams and can be forced with `DEBUG_COLORS=1` or
`createDebug.useColors = true`.
