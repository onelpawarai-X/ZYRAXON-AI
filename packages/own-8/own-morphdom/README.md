# @zyraxon-ai/own-morphdom

Replacement for [`morphdom`](https://www.npmjs.com/package/morphdom).

**DOM morpher.** DOM diffing and patching against a tiny built-in DOM, so it works in workers, tests and SSR without a browser.

## Highlights

- `DomNode`/`DomElement`/`DomText`/`DomComment`/`DomFragment`/`DomDocument` with parent and sibling pointers.
- `morph(from, to, options)` patches in place; keyed morphing (`options.key` or `data-key`) preserves identity across reorders.
- Attribute syncing with `onBeforeElUpdated` / `onBeforeNodeAdded` hooks.
- `morphHtml`, `parseFragment`, `serializeNode`, `createDocument` for standalone use.
- `MorphMetrics` counts visited, added, removed and updated nodes.

## Usage

```ts
import { morph, morphHtml, parseFragment, serializeNode } from "@zyraxon-ai/own-morphdom"

const container = parseFragment("<ul><li key=a>A</li></ul>")[0]
morph(container, parseFragment("<ul><li key=b>B</li><li key=a>A</li></ul>")[0], { key: "key" })
serializeNode(container)

morphHtml("<p>one</p>", "<p>two</p>") // "<p>two</p>"
```

## API

| Export | Purpose |
| --- | --- |
| `morph(from, to, options)` | Patch a node tree |
| `morphHtml(fromHtml, toHtml)` | String convenience |
| `parseFragment`, `serializeNode`, `createDocument` | DOM helpers |
| `DomNode` and subclasses | Built-in DOM |
| `MorphMetrics` | Instrumentation |

## Guarantees

- **Zero third-party runtime dependencies.** Only Bun/Node built-ins and `@zyraxon-ai/*` packages.
- **TypeScript-first.** `strict` mode, exported types for every public surface, standalone `tsc --noEmit` typecheck.
- **Tested against real code paths.** `bun test` exercises the implementation, not mocks.

```bash
bun test        # run the package suite
bun run typecheck
```
