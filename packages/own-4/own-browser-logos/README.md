# @zyraxon-ai/own-browser-logos

Catalogue and renderer behind the ten `@zyraxon-ai/own-logo-*` packages.
Self-owned replacement for the `@browser-logos/*` asset packages.

## Usage

```ts
import { BROWSER_LOGOS, getLogo, detectFromUserAgent, renderLogo, logoSvg, logoPng } from "@zyraxon-ai/own-browser-logos"

getLogo("edge")                       // { name, vendor, engine, channel, protocols, binaries, defaultPort, ... }
detectFromUserAgent(navigator.userAgent)
renderLogo("chrome", { size: 128 })   // { width, height, data: RGBA }
logoSvg("chrome-beta", { size: 32 })  // inline SVG string
logoPng("safari", { size: 64 })       // PNG bytes (own-png encoder)
```

## Catalogue fields

`id`, `name`, `vendor`, `engine` (`blink|gecko|webkit`), `channel`
(`stable|beta|canary|dev|nightly|preview`), `brandColor`, `accentColor`,
`protocols` (`cdp|bidi|webkit`), `binaries` (linux/darwin/win32), `defaultPort`,
`prerelease`, `order`, `userAgentTokens`.

## Rendering

* Emblems are **original stylised marks** drawn procedurally (circles, rings,
  arcs, polygons) — not the vendors' trademarked artwork.
* Rasteriser uses configurable supersampling (1-4×) for clean anti-aliased edges,
  optional transparent padding and optional backdrop compositing.
* Pre-release channels (beta/canary/dev/nightly) get an accent badge so channels
  are visually distinguishable in dashboards.
* SVG output mirrors the raster geometry with `role="img"` and an
  `aria-label`, and `logoDataUri` returns `data:` URIs for HTML/Markdown.

## Tests

`bun test` — catalogue invariants, UA detection, alpha coverage, determinism,
option handling (padding/background/sampling), PNG round-trip through
`@zyraxon-ai/own-png`, SVG/data-URI output and bundle assembly.
