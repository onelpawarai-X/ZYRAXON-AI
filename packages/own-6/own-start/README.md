# @zyraxon-ai/own-start

Replaces `@solidjs/start`. SSR, streaming and islands layer.

- **Zero third-party runtime dependencies** (Bun/Node built-ins and `@zyraxon-ai/*` only)
- **SSR-safe** - no DOM access at module scope; platform objects are injectable
- **Typed API** - strict TypeScript, accessor-based state
- **Tested** - real code paths, no mocks of the module under test

## Features

- Web-standard request handler: route matching, loaders, head collection, middleware, cache headers and metrics.
- Buffered rendering (`renderToString`) and progressive streaming (`renderToStream`) with async boundaries.
- Document shell with payload hydration script, module preloads, styles and client entry.
- Signed server functions: HMAC-SHA256 over name + timestamp + body with a replay window.
- Islands markup (`data-island`, `data-props`, `data-hydrate`), `cacheControl()` helper and `startMetrics()`.

## Usage

```ts
import { createStartHandler, h } from "@zyraxon-ai/own-start"

const handler = createStartHandler({
  routes: [{ path: "/", load: () => ({ page: "home" }) }],
  title: "ZYRAXON",
  render: (context) =>
    h("main", null, h("h1", null, "Hello"), h("pre", null, JSON.stringify(context.data))),
  clientEntry: "/assets/client.js",
  cache: { maxAge: 60, staleWhileRevalidate: 30 },
})

Bun.serve({ port: 3000, fetch: handler })
```

## Internal dependencies

`@zyraxon-ai/own-reactive`, `@zyraxon-ai/own-meta`, `@zyraxon-ai/own-router`

## Testing

```bash
bun test                                  # this package
tsgo --noEmit -p tsconfig.json            # typecheck
```

See the [group README](../README.md) for the full replacement map.
