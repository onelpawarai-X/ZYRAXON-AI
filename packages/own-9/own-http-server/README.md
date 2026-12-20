# @zyraxon-ai/own-http-server

> Own-stack replacement for `http-server` · zero runtime dependencies · MIT

Static file server with conditional requests, ranges and safety defaults.

## Highlights
- **Pure handler** — `handleRequest(request, options)` returns a `Response`; `createServer()` binds it to `Bun.serve` and exposes `url`, `port`, `requests` and `stop()`.
- **Caching** — weak `ETag` plus `Last-Modified`, `If-None-Match` / `If-Modified-Since` produce `304`.
- **Ranges** — single byte ranges (`206`), suffix ranges and `416` with `Content-Range`.
- **Safety** — traversal protection (`resolveSafePath`), dotfile policy, `nosniff` and `405` for unsupported methods.
- **Extras** — index files, SPA fallback for HTML navigations, directory listings, CORS preflight, basic auth, custom headers and request logging.

## Usage
```ts
import { createServer } from '@zyraxon-ai/own-http-server'

const server = createServer({ root: './public', port: 8080, spa: true, cors: true })
console.log(`serving ${server.url}`)
await server.stop()
```

## Testing

```bash
cd packages/own-9/own-http-server
bun test
tsc --noEmit -p tsconfig.json
```
