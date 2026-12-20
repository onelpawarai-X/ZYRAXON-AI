# @zyraxon-ai/own-arborist

Replaces [`@npmcli/arborist`](https://npmjs.com/@npmcli/arborist). Dependency tree resolution with
hoisting, deduplication, lockfiles and installation.

## Features

- `buildIdealTree()` resolves the full dependency graph with npm-style hoisting: shared deps land at the
  shallowest possible `node_modules` path, conflicting versions nest under their dependents.
- Deduplication: reused placements are counted (`metrics.deduped`) and `dedupe()` collapses duplicate
  identical versions when the keeper is visible from the duplicate's parent.
- `loadVirtual(lockfile?)` / `loadLockfile` / `saveLockfile` / `toLockfile` for lockfile v3, plus
  `loadActual()` to scan an installed `node_modules`.
- `reify()` installs tarballs (integrity-checked, cache-aware), reuses already-installed versions and
  writes both `package-lock.json` and `node_modules/.package-lock.json`.
- `install()` = resolve + install + save lockfile.
- `diff(lockfile | tree)` reports added/removed/changed nodes, `duplicates()` reports multi-version
  packages, `audit()` verifies installed manifests, `treeHash()` gives a stable cache key.
- `dev`/`optional` dependency handling (failed optional fetches are skipped), `file:`/`workspace:`
  dependencies become symlinked nodes, and `nodeAncestors()` exposes path traversal.

## Usage

```ts
import { Arborist } from "@zyraxon-ai/own-arborist"

const arb = new Arborist({ path: process.cwd(), registry: "https://registry.npmjs.org/" })
await arb.buildIdealTree()
console.log([...arb.tree.keys()])       // ["node_modules/a", "node_modules/b/node_modules/d", …]
const result = await arb.install()      // { extracted, reused, lockfile, failed }
arb.diff(arb.loadLockfile())
```

## API

| Export | Purpose |
|---|---|
| `Arborist` | `buildIdealTree`, `reify`, `install`, `loadVirtual`, `loadActual`, `dedupe`, `diff`, `audit` |
| `toLockfile` / `saveLockfile` / `loadLockfile` | Lockfile v3 handling |
| `nodeAncestors` | Node path traversal helper |
| `ArboristError` | Structured errors (`ENOPACKAGEJSON`, `ENOLOCK`, `ETARGET`, `EUNSUPPORTED`, …) |

## Notes

Resolution is breadth-first with a configurable concurrency pool (`options.concurrency`, default 8) and a
depth guard. Peer dependencies are recorded but not auto-installed, matching `npm install` without
`--legacy-peer-deps` semantics for the tree layout.
