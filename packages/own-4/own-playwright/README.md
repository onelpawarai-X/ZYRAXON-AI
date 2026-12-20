# @zyraxon-ai/own-playwright

Drop-in shaped replacement for the `playwright` entry point: browser types,
executable discovery, device descriptors and a small CLI — implemented on top of
`@zyraxon-ai/own-browser` and raw CDP.

## Usage

```ts
import { chromium, firefox, browsers, browserStatus } from "@zyraxon-ai/own-playwright"

const browser = await chromium.launch({ headless: true, viewport: { width: 1280, height: 800 } })
const page = await browser.newPage()
await page.goto("https://example.com")
await page.screenshot({ path: "example.png" })
await browser.close()

// device emulation
const mobile = await chromium.launch({ device: "Pixel 7" })

// what is installed?
console.log(browserStatus())
```

## API

* `BrowserType` (`chromium`, `firefox`, `webkit`, `browsers`) with
  `launch`, `launchPersistentContext`, `connect`, `connectOverCDP`,
  `withPage`, `executablePath`, `findExecutablePath`.
* Registry helpers: `browsersPath`, `installedBrowsers`, `resolveExecutable`,
  `requireExecutable`, `browserStatus` (honours `PLAYWRIGHT_BROWSERS_PATH` and
  scans revisions on disk).
* `DEVICES` / `device(name)` — viewport, device scale factor, mobile/touch flags
  and user agents applied through CDP emulation.
* CLI (`src/cli.ts`): `install --dry-run`, `status`, `open <url>`, `screenshot <url>`.

## Design notes

* Channel support (`chrome`, `chrome-beta`, `chrome-dev`, `chrome-canary`,
  `msedge`, `msedge-beta`, …) resolves per-channel binaries before falling back
  to the bundled Chromium.
* Device emulation is applied with `Emulation.setDeviceMetricsOverride` plus
  `Emulation.setTouchEmulationEnabled`, so `page.viewportSize()` reports the
  emulated size.
* Firefox/WebKit are resolved and reported, but automation runs over WebDriver
  BiDi via `@zyraxon-ai/own-bidi` (CDP is Chromium-only).

## Tests

`bun test` — registry resolution (`PLAYWRIGHT_BROWSERS_PATH`, revision scan,
status, unknown channel), device emulation, launch/screenshot and CLI behaviour.
