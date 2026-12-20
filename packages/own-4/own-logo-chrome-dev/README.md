# @zyraxon-ai/own-logo-chrome-dev

Self-owned logo package for **Chrome Dev** (Google, blink, dev channel).
Replaces `@browser-logos/chrome-dev` with catalogue metadata plus an original stylised
emblem rendered by `@zyraxon-ai/own-browser-logos`.

## Usage

```ts
import logo, { LOGO_ID, svg, png, dataUri } from "@zyraxon-ai/own-logo-chrome-dev"

logo.name        // "Chrome Dev"
logo.engine      // "blink"
logo.channel     // "dev"
svg({ size: 48 })     // inline SVG markup (role="img", aria-label)
png({ size: 64 })     // PNG bytes via @zyraxon-ai/own-png
dataUri()        // data:image/png;base64,...
```

## Metadata

| Field | Value |
| --- | --- |
| Vendor | Google |
| Engine | `blink` |
| Channel | `dev` |
| Upstream | https://www.google.com/chrome/dev/ |

Protocols, executable names per platform, default automation port and
`prerelease` flag come from the shared catalogue and are re-exported here.

## Notes

The artwork is an original stylised interpretation generated procedurally — it
is not the vendor's trademarked logo asset.

## Tests

`bun test` — metadata identity, SVG markup (label + brand colour), PNG decode
via `@zyraxon-ai/own-png` with an opaque centre, and data-URI shape.
