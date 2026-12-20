# own-5 — npm & process stack

Self-owned replacements for the 20 third-party packages in the **5-npm-process** group of
[`docs/OWN-STACK-ASSIGNMENTS.md`](../../../docs/OWN-STACK-ASSIGNMENTS.md). Zero external runtime
dependencies — only Node/Bun built-ins and sibling `@zyraxon-ai/*` packages.

| # | Package | Replaces | Highlights |
|---|---|---|---|
| 1 | [`@zyraxon-ai/own-arborist`](./own-arborist) | `@npmcli/arborist` | ideal tree, hoisting, dedupe, lockfile v3, install, diff, audit |
| 2 | [`@zyraxon-ai/own-npm-config`](./own-npm-config) | `@npmcli/config` | layered npmrc, env, argv, typed validation, credentials |
| 3 | [`@zyraxon-ai/own-pacote`](./own-pacote) | `pacote` | packuments, manifests, tarballs, SRI, cache, offline, metrics |
| 4 | [`@zyraxon-ai/own-npa`](./own-npa) | `npm-package-arg` | registry/git/remote/file/alias/workspace specs |
| 5 | [`@zyraxon-ai/own-semver`](./own-semver) | `semver` | SemVer 2.0.0, ranges, inc, coerce, intersects, subset |
| 6 | [`@zyraxon-ai/own-cross-spawn`](./own-cross-spawn) | `cross-spawn` | shebangs, PATHEXT, cmd shims, ENOENT diagnostics |
| 7 | [`@zyraxon-ai/own-glob`](./own-glob) | `glob` | async/sync/stream walks, ignore, symlinks, abort |
| 8 | [`@zyraxon-ai/own-minimatch`](./own-minimatch) | `minimatch` | globs, braces, extglobs, partial matching |
| 9 | [`@zyraxon-ai/own-mime-types`](./own-mime-types) | `mime-types` | extension ↔ type lookup, charset, content-type |
| 10 | [`@zyraxon-ai/own-mime`](./own-mime) | `mime` | MIME database, lookup, extension, addType |
| 11 | [`@zyraxon-ai/own-open`](./own-open) | `open` | cross-platform URL/file/app launching |
| 12 | [`@zyraxon-ai/own-ws`](./own-ws) | `ws` | RFC 6455 client/server, frames, deflate, close codes |
| 13 | [`@zyraxon-ai/own-ignore`](./own-ignore) | `ignore` | gitignore semantics, negation, nested paths |
| 14 | [`@zyraxon-ai/own-get-stream`](./own-get-stream) | `get-stream` | string/buffer/array/JSON/NDJSON with limits |
| 15 | [`@zyraxon-ai/own-signal-exit`](./own-signal-exit) | `signal-exit` | exit/signal hooks with full cleanup |
| 16 | [`@zyraxon-ai/own-graceful-fs`](./own-graceful-fs) | `graceful-fs` | EMFILE/ENFILE queueing, retries, patch/unpatch |
| 17 | [`@zyraxon-ai/own-which`](./own-which) | `which` | PATH resolution, PATHEXT, `which.sync`, `whichAll` |
| 18 | [`@zyraxon-ai/own-debug`](./own-debug) | `debug` | namespaces, `DEBUG` env, formatters, timing, colors |
| 19 | [`@zyraxon-ai/own-ms`](./own-ms) | `ms` | duration parse/format, compound values |
| 20 | [`@zyraxon-ai/own-retry`](./own-retry) | `retry` | timeouts, backoff, retries, promises, abort |

## Layout

Each package follows the same shape:

```
own-<name>/
  package.json     # @zyraxon-ai/own-<name>, replaces: "<original>", scripts: test/typecheck
  tsconfig.json    # extends @tsconfig/bun
  src/index.ts     # implementation (no runtime dependencies)
  test/index.test.ts
  README.md
```

## Conventions

- **Zero external runtime deps.** Sibling packages are imported through `workspace:*` dependencies
  (`own-mime-types` → `own-mime`, `own-glob` → `own-minimatch`, `own-npa`/`own-npm-config` → `own-semver`,
  `own-pacote` → `own-npa`/`own-semver`, `own-arborist` → `own-pacote`/`own-npa`/`own-semver`).
- **Structured errors.** Every package exposes an `Error` subclass with a stable `code`
  (`GlobError`, `FrameError`, `PacoteError`, `ArboristError`, `ConfigError`, `NpaError`, `WebSocketError`, …).
- **Metrics and limits.** Network/IO-heavy packages expose counters (`Fetcher.metrics`, `TreeMetrics`,
  `FrameDecoder` limits) and honour `AbortSignal`/`maxPayload`/`maxDepth`.
- **Tests use real code paths** — real filesystems, real child processes, real HTTP servers, real
  WebSocket connections; no mocks of the code under test.

## Verify

```sh
for pkg in packages/own-5/*/; do (cd "$pkg" && bun test && bun run typecheck); done
```
