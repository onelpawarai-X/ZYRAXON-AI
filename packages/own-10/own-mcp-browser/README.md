# @zyraxon-ai/own-mcp-browser

**MCP browser server** — replaces `@playwright/mcp`.

Model Context Protocol server exposing browser tools over JSON-RPC, backed by our own automation client.

## Highlights

- JSON-RPC 2.0 with `initialize`, `ping`, `tools/list`, `tools/call`, `shutdown`
- Nine tools: navigate, snapshot, click, type, evaluate, screenshot, wait, tabs, close
- Text and image content results; strict argument validation with JSON-RPC error codes
- Injectable input/output streams for stdio, sockets or in-process use

## Usage

```ts
import { createMcpBrowserServer } from '@zyraxon-ai/own-mcp-browser'

const server = createMcpBrowserServer({
  connection: { wsEndpoint: process.env.CHROME_WS! },
  input: process.stdin,
  output: process.stdout,
})
await server.serve()
```

## API

`McpBrowserServer` (`handle`, `serve`, `tools`, `callTool`), `createMcpBrowserServer`, `TOOLS`, `McpError`.

## Design notes

- Tool calls are rejected until `initialize` has completed.
- Screenshots are returned as base64 PNG image content.

## Testing

```sh
bun test          # behavioural tests, real code paths (no mocks of this package)
bun run typecheck # tsc --noEmit
```

Zero external runtime dependencies. Typed end to end; every subsystem exposes counters through a `metrics` object for observability.
