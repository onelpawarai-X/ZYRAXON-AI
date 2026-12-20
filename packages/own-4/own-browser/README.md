# @zyraxon-ai/own-browser

Browser automation engine: `Browser` → `BrowserContext` → `Page` → `Locator`,
driven directly over CDP with no third-party automation library.

## Usage

```ts
import { Browser } from "@zyraxon-ai/own-browser"

const browser = await Browser.launch({ executablePath: "/usr/bin/chromium", viewport: { width: 1280, height: 800 } })
const page = await browser.newPage()
await page.goto("https://example.com", { waitUntil: "load" })
await page.getByRole("button", { name: "Sign in" }).click()
await page.getByLabel("Email").fill("user@example.com")
const title = await page.title()
await browser.close()
```

## Capabilities

* **Selectors**: CSS, text, role+name, label, placeholder, test id, XPath-free
  resolution with strictness checks, visibility/actionability waits and
  resilient re-resolution on DOM churn.
* **Actions**: click, double click, hover, focus, fill, type (with delay),
  press, select option, check/uncheck, drag & drop, scroll, file upload.
* **Navigation**: goto with `waitUntil` (`commit|domcontentloaded|load|networkidle`),
  reload, back/forward, `waitForURL`, `waitForLoadState`, `setContent`.
* **Observation**: `title`, `content`, `evaluate`, `textContent`, `innerText`,
  `getAttribute`, `isVisible`, `isEnabled`, `boundingBox`, `count`, `$$`.
* **Network**: request/response records, `waitForResponse`, routing/interception,
  body capture, failure and redirect tracking.
* **Artifacts & tracing**: `ArtifactStore` for screenshots/HTML/downloads,
  `Tracer` producing timeline + performance metrics.
* **Parallelism**: `context.runParallel(items, worker, { concurrency })` and
  `context.waitForPage()` for popups.

## Design notes

* Locators re-resolve on every action; nothing is cached across awaits.
* Actions are retried until the element is visible, stable and enabled, with a
  single deterministic error at the end of the timeout.
* All waits honour `AbortSignal` where the API accepts one.

## Tests

`bun test` — real Chromium sessions covering navigation, selectors (role, text,
label, placeholder, test id), form interaction, popups, network capture,
screenshots and parallel tabs.
