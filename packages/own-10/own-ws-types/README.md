# @zyraxon-ai/own-ws-types

**WebSocket types** — replaces `@types/ws`.

Typed surface for `@zyraxon-ai/own-ws`: client/server options, event maps, close codes and frame metadata.

## Highlights

- Typed event maps for `open`, `message`, `close`, `error`, `ping`, `pong`
- Option interfaces for client, server and permessage-deflate
- Runtime guards (`isCloseCode`, `isWebSocketEvent`) for boundary validation

## Usage

```ts
import type { ClientOptions, ServerOptions, WebSocketEventMap } from '@zyraxon-ai/own-ws-types'

const options: ClientOptions = { headers: { authorization: 'Bearer token' } }
const events: WebSocketEventMap = { message: (data, isBinary) => void [data, isBinary] }
```

## API

`ClientOptions`, `ServerOptions`, `WebSocketEventMap`, `CloseCode`, `FrameMetadata`, `isCloseCode`, `isWebSocketEvent`.

## Design notes

- Types only: no runtime side effects beyond the small guard helpers.

## Testing

```sh
bun test          # behavioural tests, real code paths (no mocks of this package)
bun run typecheck # tsc --noEmit
```

Zero external runtime dependencies. Typed end to end; every subsystem exposes counters through a `metrics` object for observability.
