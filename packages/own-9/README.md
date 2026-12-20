# Own Stack — Group 9: TUI / CLI (20 packages)

Self-owned replacements for every TUI/CLI dependency in the ZYRAXON workspace.
Each package is `@zyraxon-ai/own-*`, private, MIT, ESM, `exports` pointing at
`./src/index.ts`, and has **zero external runtime dependencies** (Bun built-ins and
Node core modules only). Sibling own packages are used where it removes duplication
(`own-string-width`, `own-proxy-from-env`), always via workspace path mapping.

- Assignment: [`docs/OWN-STACK-ASSIGNMENTS.md`](../../../docs/OWN-STACK-ASSIGNMENTS.md) → agent `9-tui-cli`
- Roadmap: [`docs/OWN-STACK.md`](../../../docs/OWN-STACK.md)
- Worktree/branch: `own-9-tui-cli`

## Package map

| # | Original | Own package | What it covers |
|---|---|---|---|
| 1 | `@opentui/core` | [`own-opentui-core`](./own-opentui-core) | Cell-buffer renderer, diff frames, flex layout, styles, input parser, terminal modes |
| 2 | `@opentui/solid` | [`own-opentui-solid`](./own-opentui-solid) | Signals/memos/effects, stores, `h()` components, mount loop |
| 3 | `@opentui/keymap` | [`own-opentui-keymap`](./own-opentui-keymap) | Combo parsing, layers, propagation, help generation |
| 4 | `opentui-spinner` | [`own-opentui-spinner`](./own-opentui-spinner) | 12 presets, time-pure frames, start/stop handles |
| 5 | `string-width` | [`own-string-width`](./own-string-width) | ANSI-aware width, truncate/slice/wrap/pad, grapheme analysis |
| 6 | `get-east-asian-width` | [`own-east-asian-width`](./own-east-asian-width) | Unicode EAW tables, binary search, validation, metrics |
| 7 | `@clack/prompts` | [`own-clack-prompts`](./own-clack-prompts) | text/confirm/select/multiselect/password, `group`, UI kit, IO abstraction |
| 8 | `commander` | [`own-commander`](./own-commander) | Options, variadics, subcommands, hooks, typed errors |
| 9 | `yargs` | [`own-yargs`](./own-yargs) | Parser, commands, middleware, validation, help |
| 10 | `enquirer` | [`own-enquirer`](./own-enquirer) | Pluggable prompt engine, scriptable keys, frame erasing |
| 11 | `colors` | [`own-colors`](./own-colors) | Detection, 16/256/truecolor, nesting-safe paint, themes |
| 12 | `clipboardy` | [`own-clipboardy`](./own-clipboardy) | Platform backends, OSC 52 fallback, injectable exec |
| 13 | `xdg-basedir` | [`own-xdg-basedir`](./own-xdg-basedir) | XDG dirs + macOS/Windows fallbacks, path helpers |
| 14 | `http-server` | [`own-http-server`](./own-http-server) | Static server: ETag/304, ranges, SPA, CORS, auth, traversal guard |
| 15 | `why-is-node-running` | [`own-why-is-node-running`](./own-why-is-node-running) | Handle/request diagnostics, timer instrumentation, grouped reports |
| 16 | `source-map-support` | [`own-source-map-support`](./own-source-map-support) | VLQ decode, consumers, indexed maps, stack remapping, install hook |
| 17 | `progress` | [`own-progress`](./own-progress) | Token formats, smoothed rate/ETA, multi-bar, throttled stream |
| 18 | `proxy-from-env` | [`own-proxy-from-env`](./own-proxy-from-env) | Scheme vars, npm aliases, NO_PROXY (wildcards, ports, CIDR) |
| 19 | `https-proxy-agent` | [`own-https-proxy-agent`](./own-https-proxy-agent) | CONNECT tunnel, proxy auth, TLS upgrade, agent + metrics |
| 20 | `socks-proxy-agent` | [`own-socks-proxy-agent`](./own-socks-proxy-agent) | SOCKS4/4a/5, user/pass auth, deadlines, agent + metrics |

## What "exceeds the original" means here

Every package goes beyond parity in at least three of these dimensions:

- **Performance** — cell-diff rendering with byte accounting; binary-searched
  Unicode tables behind a memo cache; single-pass grapheme scanning; per-file
  source-map consumer cache; throttled stream writes.
- **Accessibility** — width math that is correct for CJK, emoji and combining
  marks (screen-reader and column alignment), `NO_COLOR`/`FORCE_COLOR` honouring,
  `--no-*` and help output that is deterministic and testable, prompts usable with
  a scripted key source.
- **Typed APIs** — strict TypeScript throughout (`noImplicitOverride`, `strict`),
  discriminated option specs, typed errors (`CommanderError`, `YargsExitError`,
  `ProxyError`, `SocksError`, `EnquirerCancelError`) instead of `process.exit`.
- **Observability** — every stateful object exposes metrics: `RenderMetrics`,
  `KeymapMetrics`, `WidthMetrics`, `ProgressBar.metrics`,
  `Clipboard.metrics`, `StackMapper.metrics`, agent `tunnels/failures/active`.
- **Testability** — clocks, `exec`, `stdout`, key sources, IO and source-map
  retrievers are all injectable, so tests exercise real code paths with no mocks
  and no network flakiness.

## Layout

```
packages/own-9/
  own-<name>/
    package.json     # name, "replaces", exports ./src/index.ts
    tsconfig.json    # extends @tsconfig/bun, strict, path map to siblings
    src/             # implementation (no stubs)
    test/            # bun tests against real code paths
    README.md        # purpose, highlights, usage
```

## Verify

```bash
cd packages/own-9
for d in */; do (cd "$d" && bun test && tsc --noEmit -p tsconfig.json); done
```

Current status: **438 tests passing, 0 failures; 20/20 packages typecheck clean.**

| Package | Tests |
|---|---|
| own-opentui-core | 55 |
| own-string-width | 31 |
| own-clack-prompts | 31 |
| own-yargs | 30 |
| own-commander | 28 |
| own-enquirer | 27 |
| own-colors | 26 |
| own-http-server | 23 |
| own-progress | 21 |
| own-opentui-solid | 20 |
| own-opentui-keymap | 19 |
| own-east-asian-width | 18 |
| own-proxy-from-env | 18 |
| own-socks-proxy-agent | 17 |
| own-source-map-support | 17 |
| own-opentui-spinner | 14 |
| own-clipboardy | 12 |
| own-https-proxy-agent | 11 |
| own-why-is-node-running | 11 |
| own-xdg-basedir | 9 |

## Known gaps / follow-ups

- **No real terminal integration tests.** Input parsing, rendering and prompts are
  verified against byte fixtures and scripted IO; a PTY-based smoke test would add
  coverage for escape-sequence edge cases.
- **TLS tunnelling is unit-tested only via `secureSocket` wiring**, not against a
  live TLS origin (self-signed fixtures were avoided deliberately).
- **`own-opentui-solid` is compiler-free** (`h()` instead of JSX); wiring a JSX
  transform is a build-tooling task outside this group.
- **Consumer migration is not part of this group.** Replacing the upstream imports
  in `packages/tui`, `packages/core` and friends belongs to the integration pass.
- **Windows clipboard/backends are logic-tested with an injected `exec`**, not on a
  Windows runner.
