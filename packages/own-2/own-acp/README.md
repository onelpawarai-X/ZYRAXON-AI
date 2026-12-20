# @zyraxon-ai/own-acp

Replaces `@agentclientprotocol/sdk`. Agent Client Protocol (v1) with NDJSON JSON-RPC framing,
agent and client roles, sessions, permission prompts and client-side fs/terminal capabilities.

## Features

- `AcpAgent` — `initialize`, `session/new`, `session/load`, `session/prompt`, `session/cancel`, streaming updates (`message`, `thought`, `plan`, `tool_call`), permission requests.
- `AcpClient` — session lifecycle, update collection (`messageText`), permission policy, real filesystem read/write and real terminal processes.
- Transports — `memoryTransportPair()` and `streamTransport()` for any duplex byte stream.
- Capability negotiation — fs/terminal calls fail fast with `-32601` when the client did not advertise them.

## Usage

```ts
import { AcpAgent, AcpClient, memoryTransportPair } from "@zyraxon-ai/own-acp"

const agent = new AcpAgent({
  name: "zyraxon-agent",
  version: "1.0.0",
  prompt: async ({ context }) => {
    context.thought("planning")
    const file = await context.readTextFile({ path: "/etc/hostname" })
    context.message(`host is ${file.content.trim()}`)
    return "end_turn"
  },
})

const client = new AcpClient({
  name: "zyraxon-client",
  version: "1.0.0",
  onPermissionRequest: () => ({ outcome: "selected", optionId: "allow" }),
})

const pair = memoryTransportPair()
await agent.connect(pair.agent)
await client.connect(pair.client)

const { sessionId } = await client.newSession({ cwd: process.cwd() })
console.log(await client.ask(sessionId, "what host am I on?"))
```

## API

| Export | Purpose |
|---|---|
| `AcpAgent`, `AcpAgentOptions`, `SessionContext` | Agent role |
| `AcpClient`, `AcpClientOptions` | Client role with fs/terminal services |
| `AcpConnection`, `AcpError`, `AcpErrorCodes` | JSON-RPC connection |
| `memoryTransportPair`, `streamTransport` | Transports |
| `ACP_PROTOCOL_VERSION`, `ContentBlock`, `PermissionOption`, `SessionNotification` | Protocol types |

## Testing

```bash
bun test                                                    # Bun
node --import ../../../scripts/node-test/loader.mjs \
  --experimental-transform-types --test --test-force-exit "test/**/*.test.ts"   # Node
```

Exercises handshakes, streaming updates, permission grants/declines, cancellation, real file IO, real terminals and a streaming NDJSON transport.
