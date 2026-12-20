# Group `7-ui-components` — self-owned UI, editor and data-visualisation stack

This group replaces 20 third-party UI packages with first-party `@zyraxon-ai/own-*` packages.
Every package is TypeScript-first, has **zero third-party runtime dependencies** (Bun/Node built-ins
and other `@zyraxon-ai/*` packages only), ships tests that exercise real code paths, and typechecks
standalone.

**Totals:** 20 packages · 404 tests · 1527 assertions · 0 failures · 20/20 typecheck clean.

## Package map

| #   | Replaced package          | Own package                              | Tests | What it is                                                                  |
| --- | ------------------------- | ---------------------------------------- | ----- | --------------------------------------------------------------------------- |
| 1   | `@corvu/drawer`           | [`own-drawer`](./own-drawer)             | 21    | Drawer/sheet state machine, focus trap, scroll lock, stacking, ARIA         |
| 2   | `@dnd-kit/abstract`       | [`own-dnd-core`](./own-dnd-core)         | 24    | Headless DnD engine: sensors, collisions, modifiers, auto-scroll, a11y      |
| 3   | `@dnd-kit/dom`            | [`own-dnd-dom`](./own-dnd-dom)           | 14    | DOM bindings, transforms, sortable contexts, drop animations                |
| 4   | `@dnd-kit/helpers`        | [`own-dnd-helpers`](./own-dnd-helpers)   | 13    | Array/container/tree moves and sortable ordering                            |
| 5   | `@dnd-kit/solid`          | [`own-dnd-solid`](./own-dnd-solid)       | 5     | Reactive Solid context, handles, overlay state, sortable lists              |
| 6   | `@thisbeyond/solid-dnd`   | [`own-sortable`](./own-sortable)         | 14    | Sortable engine with layout strategies and collision detection              |
| 7   | `@tanstack/solid-query`   | [`own-query`](./own-query)               | 27    | Query cache, observers, mutations, infinite queries, atoms, hydration       |
| 8   | `@tanstack/solid-virtual` | [`own-virtual`](./own-virtual)           | 22    | List/grid/masonry virtualisation with Fenwick-tree measurements             |
| 9   | `motion`                  | [`own-motion`](./own-motion)             | 32    | Variants, orchestration, gestures, presence, in-view, FLIP layout           |
| 10  | `motion-dom`              | [`own-motion-dom`](./own-motion-dom)     | 33    | Motion values, tween/spring/inertia tracks, style batching, scroll timeline |
| 11  | `motion-utils`            | [`own-motion-utils`](./own-motion-utils) | 34    | Easing, colour, math, clocks, schedulers, caches, emitters                  |
| 12  | `@pierre/diffs`           | [`own-diffs`](./own-diffs)               | 15    | Myers diff, word/char diffs, unified patches, split/unified views           |
| 13  | `@pierre/trees`           | [`own-trees`](./own-trees)               | 11    | File tree model, status rollups, selection, breadcrumbs, rows               |
| 14  | `monaco-editor`           | [`own-monaco`](./own-monaco)             | 28    | Text buffer/model, undo, tokenizer, language features, editor controller    |
| 15  | `codemirror`              | [`own-codemirror`](./own-codemirror)     | 24    | Change sets, state fields/facets, history, keymaps, search, viewport        |
| 16  | `@xterm/xterm`            | [`own-xterm`](./own-xterm)               | 25    | VT100/xterm screen + ANSI parser, scrollback, input encoding                |
| 17  | `@xterm/addon-fit`        | [`own-xterm-fit`](./own-xterm-fit)       | 12    | Cell measurement, grid proposal, debounced fit observation                  |
| 18  | `chart.js`                | [`own-chart`](./own-chart)               | 18    | Chart layout/geometry, hit-testing, tooltips, animation, SVG renderer       |
| 19  | `d3-scale`                | [`own-scale`](./own-scale)               | 17    | Continuous/time/discrete scales, ticks, SI/percent formatting               |
| 20  | `d3-geo`                  | [`own-geo`](./own-geo)                   | 15    | Projections, GeoJSON paths, graticules, spherical measurement               |

## Layering

```
own-motion-utils ──> own-motion-dom ──> own-motion
      │                    │
      └──────────┬─────────┘
                 └──> own-dnd-core ──> own-dnd-dom ──> own-dnd-solid
                              │              │
                              ├──> own-dnd-helpers
                              └──> own-sortable (measured rects + strategies)

own-query, own-virtual, own-drawer        (independent)
own-diffs ──> own-trees                   (tree rows reuse diff-friendly row shapes)
own-monaco, own-codemirror                (independent editor models)
own-xterm ──> own-xterm-fit               (terminal grid ← fit proposal)
own-scale ──> own-chart                   (axes/ticks)
own-geo, own-chart                        (standalone)
```

## Design rules applied to all 20

1. **Headless cores, injected ports.** DOM, canvas, ResizeObserver, clocks, live regions and
   schedulers are injected through small interfaces (`StyleHost`, `ScrollElementLike`,
   `TextMeasurePort`, `FocusHost`, `ObserverPort`, `Clock`, `NetworkPort`). The same code runs in
   Bun tests, workers, servers and browsers.
2. **SSR-safe by construction.** Nothing touches `window`/`document` at module scope. Static hosts
   (`createStaticScrollHost`, `createManualClock`, `createMemoryLiveRegion`) make server rendering
   and deterministic tests possible.
3. **Strict typing, no `any` in public APIs.** Each package owns a `tsconfig.json` extending the
   shared `@tsconfig/bun` base and passes `tsgo --noEmit`.
4. **Accessibility is part of the model, not a wrapper.** ARIA builders (`buildDrawerAria`,
   `draggableAttributes`), live-region announcements, focus traps, keyboard sensors, reduced-motion
   resolution and chart `describe()`/`<desc>` output all live in the core packages.
5. **Performance work is structural.** Fenwick-tree measurements, piece-table change composition,
   batched style writes, single shared frame loops, memoised transforms, O(log n) line indexing,
   structural sharing in the query cache, and prefix/suffix trimming in diffs.
6. **Metrics and observability.** `NotifyStats` (query batching), `PatchStats`/`DiffStats`,
   `statusCounts` (trees), `FitResult` (terminal resizes) and `Chart.describe()` expose numbers
   instead of hiding them.

## Integration notes

- Packages resolve each other through `workspace:*` dependencies plus `paths` entries in each
  `tsconfig.json`; `bun test` and `tsgo` both resolve them without a root workspace entry.
  Adding `packages/own-7/*` to the root `workspaces` glob (as done for `packages/own-2/*`) is the
  only step needed for `bun install` to link them across the monorepo.
- No package imports a third-party module. The only runtime imports are relative modules and other
  `@zyraxon-ai/own-*` packages (`own-chart → own-scale`, `own-xterm-fit → own-xterm` in usage,
  `own-dnd-dom → own-dnd-core`/`own-dnd-helpers`/`own-motion-utils`, `own-dnd-solid → own-dnd-core`/
  `own-dnd-dom`, `own-sortable → own-dnd-core`).

## Verification

```bash
# per package
cd packages/own-7/<package>
bun test
tsgo --noEmit -p tsconfig.json

# whole group
for d in packages/own-7/*/; do (cd "$d" && bun test && tsgo --noEmit -p tsconfig.json) || exit 1; done
```

| Check                        | Result            |
| ---------------------------- | ----------------- |
| `bun test` (all 20 packages) | 404 pass / 0 fail |
| Assertions                   | 1527              |
| `tsgo --noEmit` per package  | 20/20 clean       |
| Third-party runtime deps     | 0                 |
