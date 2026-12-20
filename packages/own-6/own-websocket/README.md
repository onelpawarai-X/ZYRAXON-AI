# @zyraxon-ai/own-websocket

Replaces `@solid-primitives/websocket`. Resilient WebSocket client.

- **Zero third-party runtime dependencies** (Bun/Node built-ins and `@zyraxon-ai/*` only)
- **SSR-safe** - no DOM access at module scope; platform objects are injectable
- **Typed API** - strict TypeScript, accessor-based state
- **Tested** - real code paths, no mocks of the module under test

## Features

- Reactive status (`connecting/open/closing/closed/reconnecting`), message buffer, counters and error tracking.
- Exponential backoff with jitter, attempt caps and manual-disconnect protection.
- Heartbeat pings with timeout-driven reconnect; offline send queue with `maxQueue` backpressure.
- JSON parsing, `sendJson`, `onMessage` subscriptions and pluggable socket factories (tested against a real Bun WS server).

## Usage

```ts
import { createWebSocket } from "@zyraxon-ai/own-websocket"

const socket = createWebSocket("wss://api.example.com/ws", {
  reconnect: { attempts: 5, minDelay: 250, maxDelay: 5000 },
  heartbeat: { intervalMs: 15_000 },
})

socket.sendJson({ type: "subscribe", channel: "jobs" })
socket.messages() // bounded history
```

## Internal dependencies

`@zyraxon-ai/own-reactive`

## Testing

```bash
bun test                                  # this package
tsgo --noEmit -p tsconfig.json            # typecheck
```

See the [group README](../README.md) for the full replacement map.
