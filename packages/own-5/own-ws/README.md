# @zyraxon-ai/own-ws

Replaces [`ws`](https://npmjs.com/ws). A complete RFC 6455 WebSocket implementation on `node:net`/`node:tls`.

## Features

- Frame codec: 7/16/64-bit lengths, masking, RSV validation, control-frame limits, fragmentation
  bookkeeping and `maxPayload` enforcement (`FrameDecoder`, `encodeFrame`).
- Strict UTF-8 validation (`1007`), close-code validation (`1002`), close payload encoding/parsing.
- Client (`WebSocket`) with `ws:`/`wss:`, subprotocols, custom headers, `handshakeTimeout`, `signal`,
  `binaryType`, `bufferedAmount`, `ping`/`pong`, `close`/`terminate`, EventEmitter + `addEventListener`.
- Server (`WebSocketServer`) with `port`/`host`, `server`, `noServer`, `path`, `verifyClient`,
  `handleProtocols`, client tracking, `broadcast`, `handleUpgrade` and graceful `close`.
- `permessage-deflate` negotiation and per-message compression (zlib raw, `Z_SYNC_FLUSH`).
- `fragmentSize` splits outgoing messages into continuation frames.

## Usage

```ts
import { WebSocket, WebSocketServer } from "@zyraxon-ai/own-ws"

const server = new WebSocketServer({ port: 8080, perMessageDeflate: true })
server.on("connection", (socket) => socket.on("message", (data, isBinary) => socket.send(data)))

const client = new WebSocket("ws://localhost:8080", ["chat"])
client.on("open", () => client.send("hello"))
client.on("message", (data) => console.log(String(data)))
```

## API

| Export | Purpose |
|---|---|
| `WebSocket` / `default` | Client, also exposed as `Server`/`WebSocketServer` |
| `WebSocketServer` | Upgrade handling and client tracking |
| `FrameDecoder`, `encodeFrame`, `Opcodes` | Frame codec |
| `CloseCodes`, `encodeClosePayload`, `parseClosePayload` | Close handling |
| `acceptKey`, `generateKey`, `verifyClientHandshake`, `buildHandshakeResponse` | Handshake |
| `parseExtensions`, `verifyServerResponse`, `parseResponseHead` | Negotiation helpers |
| `adoptSocket` | Wrap an upgraded socket |

## Notes

Masking direction is enforced (clients must mask, servers must not), `RSV2`/`RSV3` are rejected, control
frames must be unfragmented and ≤125 bytes, and close handshakes echo the peer's code and reason.
