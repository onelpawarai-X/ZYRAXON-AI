# Group 10 — Desktop stack

Self-owned replacements for the desktop/runtime dependencies used by the ZYRAXON desktop application. Every package is `@zyraxon-ai/own-*`, typed, tested with Bun and has zero external runtime dependencies.

| # | Package | Replaces | Tests |
|---|---|---|---|
| 1 | [`own-electron`](./own-electron) | `electron` | 13 |
| 2 | [`own-context-menu`](./own-context-menu) | `electron-context-menu` | 17 |
| 3 | [`own-log`](./own-log) | `electron-log` | 14 |
| 4 | [`own-store`](./own-store) | `electron-store` | 13 |
| 5 | [`own-updater`](./own-updater) | `electron-updater` | 19 |
| 6 | [`own-window-state`](./own-window-state) | `electron-window-state` | 11 |
| 7 | [`own-electron-vite`](./own-electron-vite) | `electron-vite` | 10 |
| 8 | [`own-builder`](./own-builder) | `electron-builder` | 11 |
| 9 | [`own-fuses`](./own-fuses) | `@electron/fuses` | 10 |
| 10 | [`own-bytenode`](./own-bytenode) | `bytenode` | 9 |
| 11 | [`own-zip`](./own-zip) | `@zip.js/zip.js` | 13 |
| 12 | [`own-sqlite`](./own-sqlite) | `sql.js` | 21 |
| 13 | [`own-jsonc`](./own-jsonc) | `jsonc-parser` | 29 |
| 14 | [`own-tts`](./own-tts) | `msedge-tts` | 10 |
| 15 | [`own-ws`](./own-ws) | `ws` | 36 |
| 16 | [`own-ws-types`](./own-ws-types) | `@types/ws` | 5 |
| 17 | [`own-test-runner`](./own-test-runner) | `@playwright/test` | 12 |
| 18 | [`own-playwright`](./own-playwright) | `playwright` | 11 |
| 19 | [`own-bidi`](./own-bidi) | `chromium-bidi` | 10 |
| 20 | [`own-mcp-browser`](./own-mcp-browser) | `@playwright/mcp` | 10 |

**Total: 284 tests, 0 failures.**

## Layering

```
own-ws-types ─┐
own-ws ───────┴─► own-bidi, own-tts, own-playwright, own-electron (ipc)
own-jsonc ───────► own-store
own-fuses ───────► own-builder
own-zip ─────────► own-builder
own-updater ─────► (consumes latest.yml written by own-builder)
own-playwright ──► own-mcp-browser, own-test-runner
```

## Verifying

```sh
cd packages/own-10/<package>
bun test
bun run typecheck
```

## Security posture

- **Packaging**: `own-fuses` hardening profile (RunAsNode/NODE_OPTIONS/inspect disabled, asar integrity enabled), asar per-file and block integrity, blockmaps for delta updates.
- **Updates**: SHA-512 plus detached Ed25519 verification before install, staged rollouts, resumable downloads, rollback support.
- **Data**: AES-256-GCM encrypted store, paged database with CRC-32 and WAL replay, atomic writes with restrictive permissions.
- **Runtime**: single-instance lock, URL allow-list for `openExternal`, redacted logging, crash capture.
- **Protocols**: RFC 6455 framing with payload limits, BiDi/CDP command timeouts, MCP argument validation.
