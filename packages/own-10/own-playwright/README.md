# @zyraxon-ai/own-playwright

**Browser automation client** — replaces `playwright`.

CDP-based browser automation: connections, pages, auto-waiting locators, evaluation, input, screenshots, console capture and metrics.

## Highlights

- Session-attached pages with `goto`, `evaluate`, `click`, `fill`, `screenshot`, `press`
- Locators with polling `waitFor` and visibility checks
- Console message capture and navigation events
- Injectable transports (WebSocket or in-process) for CI and tests

## Usage

```ts
import { chromium } from '@zyraxon-ai/own-playwright'

const browser = await chromium({ wsEndpoint: 'ws://127.0.0.1:9222/devtools/browser' })
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
await page.goto('https://example.com')
console.log(await page.title(), await page.textContent('h1'))
await page.screenshot({ path: 'shot.png' })
await browser.close()
```

## API

`Browser` (`connect`, `newPage`, `pagesList`, `close`), `Page`, `Locator`, `CdpConnection`, `WebSocketCdpTransport`, `PlaywrightError`.

## Design notes

- Evaluation errors include the page-side description and raise `PlaywrightError("EvaluationError")`.
- Locators poll until the element exists (and is visible when requested) or the timeout elapses.

## Testing

```sh
bun test          # behavioural tests, real code paths (no mocks of this package)
bun run typecheck # tsc --noEmit
```

Zero external runtime dependencies. Typed end to end; every subsystem exposes counters through a `metrics` object for observability.
