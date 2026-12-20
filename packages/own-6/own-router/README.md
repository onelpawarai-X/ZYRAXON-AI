# @zyraxon-ai/own-router

Replaces `@solidjs/router`. Router with nested routes and loaders.

- **Zero third-party runtime dependencies** (Bun/Node built-ins and `@zyraxon-ai/*` only)
- **SSR-safe** - no DOM access at module scope; platform objects are injectable
- **Typed API** - strict TypeScript, accessor-based state
- **Tested** - real code paths, no mocks of the module under test

## Features

- Path compiler supporting static segments, `:params`, optional `:params?`, `*wildcards` and specificity scoring.
- Nested route trees with prefix matching so parent layouts stay in the chain; static beats param beats wildcard.
- Pluggable history: `createMemoryHistory` (SSR/tests) and `createBrowserHistory` (pushState + popstate).
- Abortable loaders (`AbortSignal`), `redirect()` signals, error states and `router.refresh()`.
- Navigation blocking, scroll restoration, `isActive`, `url()` building, `preload()` hooks and a `query()` cache with in-flight de-duplication.

## Usage

```ts
import { createRouter, createMemoryHistory } from "@zyraxon-ai/own-router"

const router = createRouter({
  history: createMemoryHistory("/"),
  routes: [
    { path: "/", load: () => ({ page: "home" }) },
    { path: "/users", children: [{ path: ":id", load: ({ params }) => fetchUser(params.id!) }] },
  ],
})

await router.navigate("/users/42")
router.params()            // { id: "42" }
router.data()              // loader result
router.isActive("/users")  // true
```

## Internal dependencies

`@zyraxon-ai/own-reactive`

## Testing

```bash
bun test                                  # this package
tsgo --noEmit -p tsconfig.json            # typecheck
```

See the [group README](../README.md) for the full replacement map.
