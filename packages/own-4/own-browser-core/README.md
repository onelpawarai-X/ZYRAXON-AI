# @zyraxon-ai/own-browser-core

Engine core for the ZYRAXON browser stack: Chrome DevTools Protocol transport,
typed event plumbing, retry/poll helpers, URL policy, sandbox and metrics.

## Usage

```ts
import { connectBrowser, retry, poll, Metrics, BrowserSandbox, UrlPolicy } from "@zyraxon-ai/own-browser-core"

const { browser, cdp } = await connectBrowser({ launch: { executablePath: "/usr/bin/chromium" } })
const { targetInfos } = await cdp.send("Target.getTargets")
await browser.close()
```

## What it contains

| Module | Responsibility |
| --- | --- |
| `transport.ts` | `WebSocketTransport` and `PipeTransport` (unix socket / fd), NUL-delimited CDP framing, backpressure-safe writes |
| `cdp.ts` | `CdpClient`/`CdpSession`: request/response correlation, session multiplexing, event dispatch, timeouts |
| `events.ts` | Small typed `Emitter` (no Node `EventEmitter` dependency) |
| `retry.ts` | `retry`, `poll`, exponential `backoffDelay`, `sleep` with abort signals |
| `sandbox.ts` | `BrowserSandbox`: URL allow/deny policy, evaluate/write gating, download policy |
| `metrics.ts` | `Metrics`: counters + histograms with labels, snapshot for MCP reporting |
| `errors.ts` | `BrowserError` with stable codes, retryability and structured details |

## Design notes

* The transport never assumes a browser build: it speaks the protocol, not the
  client library, so Chromium, Chrome, Edge and Brave all work.
* Every failure is a `BrowserError` with `code`, `retryable` and `details`, which
  makes MCP error mapping and retry decisions mechanical.
* Metrics are recorded per session and exposed through
  `browser_metrics` in `@zyraxon-ai/own-mcp-browser`.

## Tests

`bun test` — 32 tests covering framing, transport lifecycle, event ordering,
retry/poll semantics, URL policy, sandbox gating and metrics snapshots.
