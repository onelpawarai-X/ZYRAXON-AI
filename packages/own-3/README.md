# Own-Stack Group 3 — `3-persistence-native`

Self-owned replacements for 20 third-party persistence and native-runtime packages.
Every package is TypeScript-first, has **zero third-party runtime dependencies** (Node/Bun
built-ins and other `@zyraxon-ai/own-*` packages only), ships real tests that exercise real
code paths (no mocks/stubs) and typechecks standalone with `tsgo --noEmit`.

```
packages/own-3/
├── own-db/                       # shared foundation (errors, retry, metrics, SQL, migrations, drivers)
├── own-sqljs/                    # sql.js
├── own-postgres/                 # postgres
├── own-mysql/                    # mysql2
├── own-planetscale/              # @planetscale/database
├── own-duckdb/                   # @duckdb/node-api
├── own-redis/                    # @upstash/redis (+ TCP client, cache)
├── own-watcher/                  # @parcel/watcher (core)
├── own-watcher-<platform>/       # @parcel/watcher-<platform>  (8 packages)
├── own-fsevents/                 # fsevents
├── own-chokidar/                 # chokidar
├── own-node-pty/                 # @lydell/node-pty (core)
└── own-node-pty-darwin-<arch>/   # @lydell/node-pty-darwin-<arch>  (2 packages)
```

## Package mapping

| # | Original package | Own replacement | Highlights |
|---|---|---|---|
| 1 | `sql.js` | `@zyraxon-ai/own-sqljs` | `Database`/`Statement` API, binding, transactions, statement cache, optional `bun:sqlite` backend |
| 2 | `@planetscale/database` | `@zyraxon-ai/own-planetscale` | HTTP `/v1/execute`, typed casting, prepared statements, array/object formats, retries |
| 3 | `mysql2` | `@zyraxon-ai/own-mysql` | handshake v10, native/caching_sha2 auth, binary protocol, multi-result sets, pooling |
| 4 | `postgres` | `@zyraxon-ai/own-postgres` | wire protocol v3, MD5/SCRAM, extended protocol, prepared statements, LISTEN/NOTIFY, pooling |
| 5 | `@duckdb/node-api` | `@zyraxon-ai/own-duckdb` | embedded analytical engine, SQL parser/planner, joins, aggregates, savepoints, appenders, snapshots |
| 6 | `@upstash/redis` | `@zyraxon-ai/own-redis` | RESP2/RESP3, pipelining, pub/sub, MULTI/EXEC, Upstash REST, JSON cache with single-flight |
| 7 | `@parcel/watcher` | `@zyraxon-ai/own-watcher` | recursive watcher, snapshot diffing, globs, debouncing, poll/fs backends, `subscribe()` |
| 8 | `@parcel/watcher-darwin-arm64` | `@zyraxon-ai/own-watcher-darwin-arm64` | target descriptor + availability + fs backend pin |
| 9 | `@parcel/watcher-darwin-x64` | `@zyraxon-ai/own-watcher-darwin-x64` | idem |
| 10 | `@parcel/watcher-linux-arm64-glibc` | `@zyraxon-ai/own-watcher-linux-arm64-glibc` | idem (libc-aware) |
| 11 | `@parcel/watcher-linux-arm64-musl` | `@zyraxon-ai/own-watcher-linux-arm64-musl` | idem (libc-aware) |
| 12 | `@parcel/watcher-linux-x64-glibc` | `@zyraxon-ai/own-watcher-linux-x64-glibc` | idem (libc-aware) |
| 13 | `@parcel/watcher-linux-x64-musl` | `@zyraxon-ai/own-watcher-linux-x64-musl` | idem (libc-aware) |
| 14 | `@parcel/watcher-win32-arm64` | `@zyraxon-ai/own-watcher-win32-arm64` | idem |
| 15 | `@parcel/watcher-win32-x64` | `@zyraxon-ai/own-watcher-win32-x64` | idem |
| 16 | `fsevents` | `@zyraxon-ai/own-fsevents` | FSEvents flags/ids/`getInfo()`, EventEmitter, portable fallback |
| 17 | `chokidar` | `@zyraxon-ai/own-chokidar` | add/change/unlink/addDir/unlinkDir, `ready`, awaitWriteFinish, `getWatched()` |
| 18 | `@lydell/node-pty` | `@zyraxon-ai/own-node-pty` | pty via `script`/`winpty` + pipe fallback, resize, signals, `PtySession` |
| 19 | `@lydell/node-pty-darwin-arm64` | `@zyraxon-ai/own-node-pty-darwin-arm64` | native descriptor, availability, `loadPty()` |
| 20 | `@lydell/node-pty-darwin-x64` | `@zyraxon-ai/own-node-pty-darwin-x64` | idem |

`own-db` is the shared foundation used by every package in this group (and by the unified
`createDatabase()` factory): structured `DbError`s, SQLSTATE classification, retry with
jitter, metrics, query cache, single-flight, SQL helpers, migrator, connection pooling and
the driver registry.

## Unified persistence

```ts
import { createDatabase } from "@zyraxon-ai/own-db"

const db = await createDatabase("postgres://app:secret@localhost/app")
const users = await db.query("SELECT * FROM users WHERE id = $1", [1])
await db.transaction(async (tx) => {
  await tx.execute("UPDATE accounts SET balance = balance - ? WHERE id = ?", [100, 1])
})
console.log(db.metrics())
```

Supported URL schemes: `sqlite:`, `file:`, `duckdb:`, `postgres:`, `postgresql:`, `mysql:`,
`planetscale:`, `redis:`, `rediss:`, `upstash:` (see `own-db/src/driver.ts`).

## Native layers

- **Watcher** — `Watcher` uses OS notifications (`fs.watch`, recursive where supported) as a
  change *signal* and rescans + diffs snapshots for correctness, so it never misses renames
  or coalesces writes incorrectly. `backend: "poll"` gives deterministic behaviour on
  network filesystems and in CI.
- **PTY** — POSIX allocates a real pty through `script -qefc`, so programs see a TTY
  (`isatty()` true, colours, line editing). `resize()` writes `stty rows/cols` inside the pty
  and signals the process group. Windows uses `winpty` when present, otherwise pipes.

## Verification

```bash
# from packages/own-3
for d in own-*; do (cd "$d" && bun test && bun run typecheck) || exit 1; done
```

Current state: 21 packages, ~180 tests, 0 failures, all packages typecheck standalone.

## Gaps / follow-ups

- Platform packages ship **descriptors**, not compiled `.node` binaries; the portable core is
  used at runtime. Prebuilt native addons (FSEvents C API, `forkpty`, ConPTY) would be the next
  step for lower-latency notifications and full Windows pty fidelity.
- `own-duckdb` implements a documented SQL subset (single-column PKs, no window functions,
  CTEs or `UNION`); see its README/parser for the supported grammar.
- `own-postgres`/`own-mysql` speak the wire protocols directly and are covered by in-process
  protocol servers in tests; they have not yet been run against a managed cloud instance in CI.
