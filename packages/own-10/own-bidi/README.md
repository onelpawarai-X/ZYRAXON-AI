# @zyraxon-ai/own-bidi

**WebDriver BiDi client** — replaces `chromium-bidi`.

Typed BiDi client with command correlation, timeouts, protocol error mapping, event subscriptions and namespace helpers.

## Highlights

- Transport-agnostic (`WebSocketTransport` included) with injectable transports for tests
- Per-command timeouts and correlation of out-of-order responses
- BiDi error strings mapped to stable error codes (`NoSuchNode`, `NoSuchNavigable`, …)
- Namespaces: `session`, `browsingContext`, `script`, `network`, `storage`, `input`, `log`

## Usage

```ts
import { connect } from '@zyraxon-ai/own-bidi'

const bidi = await connect('ws://127.0.0.1:9222/session')
const { context } = await bidi.browsingContext.create({ type: 'tab' })
await bidi.browsingContext.navigate(context, 'https://example.com')
const { result } = await bidi.script.evaluate('document.title', { target: { context } })
console.log(result.value)
```

## API

`BidiClient` (`send`, `waitForEvent`, `close`, namespaces), `WebSocketTransport`, `BidiError`, `BIDI_ERRORS`, `connect`.

## Design notes

- Unmatched responses are ignored; pending commands reject with `TargetClosed` when the socket closes.
- Events are emitted both generically (`event`) and per method name.

## Testing

```sh
bun test          # behavioural tests, real code paths (no mocks of this package)
bun run typecheck # tsc --noEmit
```

Zero external runtime dependencies. Typed end to end; every subsystem exposes counters through a `metrics` object for observability.
