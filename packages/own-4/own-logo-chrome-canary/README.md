# @zyraxon-ai/own-logo-chrome-canary

Self-owned logo package for **Chrome Canary** (Google, blink, canary channel).
Replaces `@browser-logos/chrome-canary` with catalogue metadata plus an original stylised
emblem rendered by `@zyraxon-ai/own-browser-logos`.

## Usage

```ts
import logo, { LOGO_ID, svg, png, dataUri } from "@zyraxon-ai/own-logo-chrome-canary"

logo.name        // "Chrome Canary"
logo.engine      // "blink"
logo.channel     // "canary"
svg({ size: 48 })     // inline SVG markup (role="img", aria-label)
png({ size: 64 })     // PNG bytes via @zyraxon-ai/own-png
dataUri()        // data:image/png;base64,...
```

## Metadata

| Field | Value |
| --- | --- |
| Vendor | Google |
| Engine | `blink` |
| Channel | `canary` |
| Upstream | https://www.google.com/chrome/canary/ |

Protocols, executable names per platform, default automation port and
`prerelease` flag come from the shared catalogue and are re-exported here.

## Notes

The artwork is an original stylised interpretation generated procedurally — it
is not the vendor's trademarked logo asset.

## Tests

`bun test` — metadata identity, SVG markup (label + brand colour), PNG decode
via `@zyraxon-ai/own-png` with an opaque centre, and data-URI shape.
