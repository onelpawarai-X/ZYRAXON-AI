# @zyraxon-ai/own-mcp

Replaces `@modelcontextprotocol/sdk`. Full Model Context Protocol implementation (protocol
`2025-06-18`) with JSON-RPC 2.0 over memory, stdio and streamable HTTP transports.

## Features

- `McpServer` — tools, resources, resource templates, prompts, pagination, logging levels, progress notifications.
- Server-initiated requests — `sampling/createMessage`, `elicitation/create`.
- `McpClient` — lifecycle negotiation, `listTools`/`listAllTools`, `callTool`, `readResource`, `getPrompt`, sampling/elicitation handlers.
- Transports — `memoryTransportPair()`, `StdioTransport` (child process), `HttpTransport` (JSON or SSE responses, session ids).
- `JsonRpcConnection` — request correlation, timeouts, cancellation notifications, bidirectional handlers.

## Usage

```ts
import { McpClient, McpServer, memoryTransportPair } from "@zyraxon-ai/own-mcp"

const server = new McpServer({ name: "zyraxon", version: "1.0.0" })
  .tool("echo", { description: "Echoes text", inputSchema: { type: "object", properties: { text: { type: "string" } } } },
    (input) => `echo:${input.text}`)
  .resource("file:///readme.md", { name: "readme" }, (uri) => ({ contents: [{ uri: uri.toString(), text: "# hi" }] }))
  .prompt("greet", { arguments: [{ name: "name", required: true }] },
    (args) => ({ messages: [{ role: "user", content: { type: "text", text: `hi ${args.name}` } }] }))

const pair = memoryTransportPair()
const client = new McpClient({ name: "app", version: "1.0.0", onSampling: () => ({ role: "assistant", content: { type: "text", text: "…" }, model: "own" }) })

await server.connect(pair.server)
await client.connect(pair.client)
console.log((await client.callTool("echo", { text: "hi" })).content)
```

## API

| Export | Purpose |
|---|---|
| `McpServer`, `ToolConfig`, `RequestContext` | Server with tools/resources/prompts |
| `McpClient`, `ClientOptions` | Client with capability handlers |
| `JsonRpcConnection`, `JsonRpcError`, `JsonRpcErrorCodes` | JSON-RPC 2.0 connection |
| `memoryTransportPair`, `StdioTransport`, `HttpTransport` | Transports |
| `LATEST_PROTOCOL_VERSION`, `ContentBlock`, `CallToolResult`, `SamplingRequest` | Protocol types |
| `connectInMemory` | Convenience wiring |

## Testing

```bash
bun test                                                    # Bun
node --import ../../../scripts/node-test/loader.mjs \
  --experimental-transform-types --test --test-force-exit "test/**/*.test.ts"   # Node
```

Covers in-memory round trips, pagination, error mapping, timeouts, sampling/elicitation, a real child-process stdio server and a real HTTP endpoint.
