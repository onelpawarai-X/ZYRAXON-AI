# Group `6-ui-reactivity` — self-owned UI & reactivity stack

This group replaces **20 third-party UI/reactivity packages** (the SolidJS ecosystem) with
first-party `@zyraxon-ai/own-*` packages under `packages/own-6/`.

Every package is TypeScript-first, has **zero third-party runtime dependencies** (Bun/Node
built-ins and other `@zyraxon-ai/*` packages only), ships real tests that exercise real code
paths, and typechecks standalone.

## Package map

| # | Replaced package | Own package | Status | Tests |
|---|---|---|---|---|
| 1 | `solid-js` | [`own-reactive`](./own-reactive) | ✅ implemented + tested | 39 |
| 2 | `@solidjs/meta` | [`own-meta`](./own-meta) | ✅ implemented + tested | 14 |
| 3 | `@solidjs/router` | [`own-router`](./own-router) | ✅ implemented + tested | 31 |
| 4 | `@solidjs/start` | [`own-start`](./own-start) | ✅ implemented + tested | 24 |
| 5 | `@kobalte/core` | [`own-primitives`](./own-primitives) | ✅ implemented + tested | 37 |
| 6 | `@solid-primitives/bounds` | [`own-bounds`](./own-bounds) | ✅ implemented + tested | 8 |
| 7 | `@solid-primitives/event-listener` | [`own-event-listener`](./own-event-listener) | ✅ implemented + tested | 12 |
| 8 | `@solid-primitives/media` | [`own-media`](./own-media) | ✅ implemented + tested | 11 |
| 9 | `@solid-primitives/resize-observer` | [`own-resize-observer`](./own-resize-observer) | ✅ implemented + tested | 6 |
| 10 | `@solid-primitives/event-bus` | [`own-event-bus`](./own-event-bus) | ✅ implemented + tested | 12 |
| 11 | `@solid-primitives/i18n` | [`own-i18n`](./own-i18n) | ✅ implemented + tested | 12 |
| 12 | `@solid-primitives/scheduled` | [`own-scheduled`](./own-scheduled) | ✅ implemented + tested | 12 |
| 13 | `@solid-primitives/storage` | [`own-storage`](./own-storage) | ✅ implemented + tested | 9 |
| 14 | `@solid-primitives/active-element` | [`own-active-element`](./own-active-element) | ✅ implemented + tested | 9 |
| 15 | `@solid-primitives/audio` | [`own-audio`](./own-audio) | ✅ implemented + tested | 8 |
| 16 | `@solid-primitives/scroll` | [`own-scroll`](./own-scroll) | ✅ implemented + tested | 9 |
| 17 | `@solid-primitives/timer` | [`own-timer`](./own-timer) | ✅ implemented + tested | 11 |
| 18 | `@solid-primitives/websocket` | [`own-websocket`](./own-websocket) | ✅ implemented + tested | 10 |
| 19 | `solid-list` | [`own-list`](./own-list) | ✅ implemented + tested | 20 |
| 20 | `solid-presence` | [`own-presence`](./own-presence) | ✅ implemented + tested | 9 |

**Total: 303 tests, 0 failures.** All 20 packages typecheck with `tsgo --noEmit -p tsconfig.json`.

## Layering

```
own-reactive  (signals / memos / effects / owners / stores / resources / metrics)
  ├─> own-event-listener ──> own-active-element
  │                     └──> own-scroll
  ├─> own-bounds, own-media, own-resize-observer, own-timer, own-scheduled,
  │   own-storage, own-event-bus, own-i18n, own-audio, own-websocket, own-presence
  ├─> own-list ──> own-primitives
  ├─> own-meta ──> own-start
  └─> own-router ──> own-start
```

## What the stack covers

- **Reactive core** — `own-reactive` is a complete fine-grained runtime: signals with custom
  equality, memos with two-phase (Dirty/Check) invalidation and version checks, effects,
  computed, owner tree with deterministic disposal, contexts, batching with microtask flush,
  deep proxy stores (`produce`/`reconcile`), resources with abort signals, selectors,
  deferred values, async helpers, an observable adapter and runtime metrics.
- **Routing** — `own-router` compiles path patterns with params, optional params and wildcards,
  ranks matches by specificity, supports nested layout chains, abortable loaders, redirects,
  navigation blocking, scroll restoration, preloading and a cached `query()` loader.
- **Head management** — `own-meta` de-duplicates and priority-orders head tags, templates
  titles, serializes SSR-safe HTML and reconciles against a client document.
- **SSR / start** — `own-start` is a Web-standard handler: route matching, loaders, middleware,
  cache headers, buffered or streaming rendering, hydration payloads, islands markers, HMAC-signed
  server functions and request metrics.
- **Accessible primitives** — `own-primitives` ships dialog, popover, tooltip, menu, tabs,
  accordion, listbox, combobox, switch, checkbox, radio group, slider, disclosure, progress and
  toaster state machines with ARIA wiring, focus traps and dismissable layers.
- **Utilities** — bounds, resize observers, media queries, event listeners/bus, timers,
  debounce/throttle, storage, i18n with ICU messages, audio, scroll, WebSocket (with reconnect,
  heartbeat and offline queue), list navigation/virtualisation and presence animations.

## Design rules

1. **No third-party runtime dependencies.** Only Bun/Node built-ins and `@zyraxon-ai/*`.
2. **No DOM at module scope.** Platform objects (`document`, `window`, observers, media elements,
   sockets, storage) are injected or feature-detected, so the same code runs in SSR, workers and tests.
3. **Typed, accessor-based APIs.** State is exposed as `Accessor<T>`; props factories return plain
   objects so any renderer can consume them.
4. **Real tests.** Tests drive real code paths: real `EventTarget`/`Event` objects, real Bun
   WebSocket servers, real `Request`/`Response` objects, real `Intl` formatting, real `crypto.subtle`
   HMAC. Test doubles are limited to platform stand-ins (fake document, fake media element, fake
   observer) which are explicitly injectable in the production API.
5. **Owner-aware cleanup.** Every subscription, listener and timer is registered with the reactive
   owner and released on disposal.

## Verified against the originals

| Concern | Original behaviour | This stack |
|---|---|---|
| Memo invalidation | Recompute when deps change | Version-tracked Dirty/Check propagation; downstream memos skip recompute when an upstream value is unchanged |
| Effects | Microtask queue | Microtask queue + synchronous flush for writes outside a batch |
| Stores | Proxy with path-based updates | Proxy store with numeric-index normalisation, `produce`, `reconcile`, array mutators |
| Router | Path ranking, loaders | Specificity scoring, prefix-matched layout chains, abortable loaders, blocking, scroll restoration |
| Head | Tag registry | Priority ordering, identity de-duplication, SSR serialization, client reconciliation |
| Start | SSR + streaming | Streaming with async boundaries, hydration payloads, islands, signed server functions |
| Primitives | Kobalte components | Headless state machines with ARIA props, focus trap, dismissable layer |
| WebSocket | Reconnect | Backoff + jitter, heartbeat timeouts, offline queue, metrics |

## Running the group

```bash
cd packages/own-6
for pkg in own-*; do (cd "$pkg" && bun test); done          # 303 tests
for pkg in own-*; do tsgo --noEmit -p "$pkg/tsconfig.json"; done
```

Each package also exposes `bun run test` and `bun run typecheck` scripts.

## Known gaps

- **JSX compiler** — these packages are renderer-agnostic. A JSX transform (or a hyperscript
  renderer such as `own-start`'s `h()`) is required to author component trees; there is no
  compiler in this group.
- **DOM renderer** — the reactive core drives state but does not patch a live DOM tree. A renderer
  built on `own-reactive` (analogous to `solid-js/web`) is out of scope for this group.
- **Hydration replay** — `own-start` serializes payloads and marks islands, but the client-side
  hydration runtime that consumes those markers is not part of this group.
- **`createResource` streaming** — `renderToStream` supports promise nodes and suspense comments,
  but does not yet patch resolved boundaries into the stream out of order.
