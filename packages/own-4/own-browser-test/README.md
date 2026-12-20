# @zyraxon-ai/own-browser-test

Browser testing toolkit — the self-owned replacement for `@jarvis-browser/test`.
Fixture server, retrying assertions, scenario harness with failure artifacts,
action recorder/replay and an accessibility battery, all on top of
`@zyraxon-ai/own-browser`.

## Usage

```ts
import { BrowserTestHarness, runBattery } from "@zyraxon-ai/own-browser-test"

const harness = await BrowserTestHarness.create({
  viewport: { width: 1280, height: 800 },
  fixtures: {
    routes: {
      "/": { body: "<html lang=en><head><title>App</title></head><body><h1>Hi</h1></body></html>" },
      "/api/data": { json: { ok: true } },
      "/slow": { json: {}, delayMs: 300 },
      "/old": { redirect: "/" },
    },
  },
})

const result = await harness.scenario("smoke", [
  {
    name: "loads the app",
    run: async ({ page, expect }) => {
      await page.goto(`${harness.url}/`)
      await expect.toHaveTitle("App")
      await expect.toBeVisible("h1")
    },
  },
])

if (result.status === "failed") console.log(harness.report(result)) // markdown + artifact paths
await harness.close()
```

## Components

| Module | Purpose |
| --- | --- |
| `server.ts` | `startFixtureServer`: static files with MIME detection, JSON/HTML/redirect/delay routes, request log (method, path, query, body), quiet `/favicon.ico` |
| `assertions.ts` | `expectPage(page)`: `toHaveTitle/Url/Text/Count/Attribute/Value/Class`, `toBeVisible/Hidden/Enabled`; `waitFor` polls and reports the last observed value; `AssertionError` carries details |
| `harness.ts` | `BrowserTestHarness`: browser + fixtures + artifact directory, `step`, `scenario`, `capture` (screenshot, HTML, console, network), markdown `report` |
| `recorder.ts` | `Recorder`: records `goto/click/fill/type/press/select/waitForSelector`, serialises to JSON, replays on any page |
| `battery.ts` | `runBattery`: title, `lang`, console errors, failed requests, image `alt`, control names, link targets, horizontal overflow, headings — with `error`/`warning` severities |

## Design notes

* Assertions always retry until a deadline and throw once, with the observed
  value attached — no flaky "sometimes passes" semantics.
* A failed step stops the scenario and writes artifacts named after the step, so
  CI logs point straight at the screenshot/HTML/console/network dumps.
* Fixtures are deterministic: no external network, no timers left running, and
  `/favicon.ico` answers `204` so the browser's probe never looks like a failure.

## Tests

`bun test` — static/route serving with delays, redirects and request logging;
assertion success and failure paths; scenario artifacts written to disk and
decoded with `@zyraxon-ai/own-png`; recorder round-trip and replay; battery on a
clean page and on a deliberately broken one.
