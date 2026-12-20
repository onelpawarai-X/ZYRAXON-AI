# @zyraxon-ai/own-ws

**WebSocket client and server** — replaces `ws`.

RFC 6455 WebSocket implementation used by every ZYRAXON socket surface: desktop IPC bridges, BiDi, CDP, TTS and MCP.

## Highlights

- RFC 6455 handshake, masking, fragmentation and control frames
- permessage-deflate negotiation with configurable thresholds
- Backpressure-aware `send`, ping/pong heartbeats and close codes
- Client and server share one frame codec; no external runtime dependencies

## Usage

```ts
import { createWebSocket, WebSocketServer } from '@zyraxon-ai/own-ws'

const server = new WebSocketServer({ port: 0, heartbeatInterval: 30_000 })
server.on('connection', (socket) => socket.send('hello'))

const client = createWebSocket('ws://127.0.0.1:9000')
client.on('open', () => client.send('ping'))
client.on('message', (data, isBinary) => console.log({ data, isBinary }))
```

## API

`WebSocket` (`createWebSocket`, `createClient`), `WebSocketServer`, `encodeFrame`/`decodeFrame`, `deflateMessage`/`inflateMessage`, close-code constants and metrics counters.

## Design notes

- Text frames are delivered as `Buffer` with `isBinary=false`; consumers must honour the flag.
- The server sends protocol-level pings and terminates dead peers on the heartbeat interval.
- Frame parsing rejects oversized payloads and invalid opcodes before allocating.

## Testing

```sh
bun test          # behavioural tests, real code paths (no mocks of this package)
bun run typecheck # tsc --noEmit
```

Zero external runtime dependencies. Typed end to end; every subsystem exposes counters through a `metrics` object for observability.
