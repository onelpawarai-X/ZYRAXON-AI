# @zyraxon-ai/own-meta

Replaces `@solidjs/meta`. Document head manager.

- **Zero third-party runtime dependencies** (Bun/Node built-ins and `@zyraxon-ai/*` only)
- **SSR-safe** - no DOM access at module scope; platform objects are injectable
- **Typed API** - strict TypeScript, accessor-based state
- **Tested** - real code paths, no mocks of the module under test

## Features

- Priority-ordered tags (`base` -> `title` -> `meta` -> `link` -> `style` -> `script`) with de-duplication by identity.
- Title templating (`%s - ZYRAXON`), reactive `createTitle`/`createMeta`/`createLink`/`createStyle`/`createBase`.
- SSR serialization with correct escaping, boolean attributes and camelCase to kebab-case mapping.
- Client reconciliation against an injected document (create/update/remove); no DOM needed for tests.
- `provideHead`/`useHead` context plus an `onChange` hook for streaming SSR.

## Usage

```ts
import { createHead, createTitle, createMeta } from "@zyraxon-ai/own-meta"

const head = createHead({ titleTemplate: "%s - ZYRAXON" })
createTitle(() => "Settings", head)
createMeta({ name: "description", content: "Account settings" }, head)

head.render()
// <title>Settings - ZYRAXON</title>
// <meta name="description" content="Account settings">
```

## Internal dependencies

`@zyraxon-ai/own-reactive`

## Testing

```bash
bun test                                  # this package
tsgo --noEmit -p tsconfig.json            # typecheck
```

See the [group README](../README.md) for the full replacement map.
