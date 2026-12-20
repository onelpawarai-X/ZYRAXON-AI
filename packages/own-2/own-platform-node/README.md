# @zyraxon-ai/own-platform-node

Replaces `@effect/platform-node`. Node lifecycle, HTTP server and process management on top of
`@zyraxon-ai/own-platform-node-shared`.

## Features

- `NodeRuntime` — signal handling (`SIGINT`/`SIGTERM`/…), reverse-order shutdown handlers, forced-exit timeout, `runMain` and `keepAlive`.
- `HttpServer` — `Bun.serve` with `:param` routes, middleware chain, JSON body parsing, typed `HttpError` and graceful stop.
- `NodeTerminal` — long-lived processes with buffered output (with truncation), stdin writes, timeouts, kill/list.
- Re-exports the shared platform services.

## Usage

```ts
import { HttpServer, NodeRuntime } from "@zyraxon-ai/own-platform-node"

const runtime = new NodeRuntime({ signals: ["SIGINT", "SIGTERM"] })
const server = new HttpServer()

server.use(async (request, next) => {
  const response = await next()
  response.headers.set("x-path", request.path)
  return response
})
server.get("/health", () => Response.json({ ok: true }))
server.get("/users/:id", (request) => Response.json({ id: request.params.id }))

const { url } = server.listen({ port: 8787 })
runtime.onShutdown(() => server.stop(true))

await runtime.keepAlive()
```

## API

| Export | Purpose |
|---|---|
| `NodeRuntime`, `makeNodeRuntime` | Signal-aware runtime lifecycle |
| `HttpServer`, `makeHttpServer`, `HttpError`, `Middleware` | HTTP server |
| `NodeTerminal`, `nodeTerminal`, `TerminalError` | Process/terminal management |
| `FileSystem`, `HttpClient`, `CommandExecutor`, `makeNodePlatform` | Re-exported shared services |

## Testing

```bash
bun test
```

Covers real `SIGTERM` handling in a child process, real HTTP requests against a live server and real spawned processes.
