# own-heap-snapshot

> Replaces `heap-snapshot-toolkit` · `@zyraxon-ai/own-heap-snapshot` · MIT · zero runtime dependencies

Heap snapshot capture and analysis: V8 graph parsing, constructor aggregates, retainer lookup, retained-size estimation, leak diffs and a rotating monitor.

## API

- `captureHeapSnapshot(options)` — `Bun.generateHeapSnapshot("v8")`, an injected generator, or `v8.writeHeapSnapshot`
- `parseHeapSnapshot` / `HeapGraph` — typed node/edge access, `aggregates()`, `largestObjects()`, `retainersOf()`
- `retainedSize(id)` — reachability-based retained size with a visited-node budget
- `diffSnapshots(before, after)` — per-constructor growth and shrinkage with leak candidates
- `HeapSnapshotMonitor` — threshold + cooldown capture with file rotation

## Usage

```ts
import { captureHeapSnapshot, diffSnapshots, parseHeapSnapshot } from '@zyraxon-ai/own-heap-snapshot'
import { readFile } from 'node:fs/promises'

const before = parseHeapSnapshot(await readFile('snapshots/heap-before.heapsnapshot', 'utf8'))
await hotPath()
const { path } = await captureHeapSnapshot({ dir: 'snapshots' })
const after = parseHeapSnapshot(await readFile(path, 'utf8'))
console.log(diffSnapshots(before, after).candidates)
```

## Notes

- Works with real Bun snapshots (verified in tests) and with synthetic snapshots for fast unit tests.
- Built only on Bun/Node built-ins and sibling `@zyraxon-ai/own-*` packages.
- `bun test` runs the suite; `bun run typecheck` runs the package typecheck.
