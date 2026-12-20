# @zyraxon-ai/own-bidi

WebDriver BiDi client for Firefox/WebKit-family automation: session handshake,
module commands, event subscriptions and flat-session multiplexing.

## Usage

```ts
import { BidiConnection } from "@zyraxon-ai/own-bidi"

const connection = await BidiConnection.connect("ws://127.0.0.1:9222/session")
const session = await connection.startSession({ capabilities: {} })
const { result } = await session.send("browsingContext.navigate", { url: "https://example.com", wait: "complete" })
session.on("log.entryAdded", (event) => console.log(event.params))
await connection.close()
```

## API

* `BidiConnection` — transport, request/response correlation, event fan-out,
  `BidiErrorPayload` normalisation.
* `BidiSession` — `send(module.command, params)`, typed helpers for
  `browsingContext`, `script`, `network`, `log`, `session` modules, event
  subscription bookkeeping and cleanup.
* `modules.ts` — typed command/event names for the modules above.
* Re-exports `BrowserError` and `Metrics` from `@zyraxon-ai/own-browser-core`.

## Design notes

* The client is transport-agnostic: any WebSocket implementation that exposes
  `send`/`message` events works, which is how the tests drive a fake BiDi server.
* Session teardown unsubscribes every event listener before closing, so no
  listeners leak between tests.

## Tests

`bun test` — handshake/negotiation, command correlation, error payloads, event
delivery across multiple sockets and session teardown.
