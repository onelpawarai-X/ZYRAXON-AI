# @zyraxon-ai/own-storage

Replaces `@solid-primitives/storage`. Reactive persistent storage.

- **Zero third-party runtime dependencies** (Bun/Node built-ins and `@zyraxon-ai/*` only)
- **SSR-safe** - no DOM access at module scope; platform objects are injectable
- **Typed API** - strict TypeScript, accessor-based state
- **Tested** - real code paths, no mocks of the module under test

## Features

- `createStorage`, `createLocalStorage`, `createSessionStorage` and `createCookieStorage` with JSON serialization.
- Typed accessors per key, `remove`, `clear`, `keys` and cross-tab sync through storage events.
- Injectable storage backends (memory, fakes) for SSR and tests; SSR-safe no-op fallback.
- Owner-aware listener cleanup and quota-error isolation.

## Usage

```ts
import { createLocalStorage } from "@zyraxon-ai/own-storage"

const storage = createLocalStorage({ prefix: "zx:" })
const [theme, setTheme] = storage.createSignal("theme", "dark")
setTheme("light")
storage.get("theme") // "light"
```

## Internal dependencies

`@zyraxon-ai/own-reactive`

## Testing

```bash
bun test                                  # this package
tsgo --noEmit -p tsconfig.json            # typecheck
```

See the [group README](../README.md) for the full replacement map.
