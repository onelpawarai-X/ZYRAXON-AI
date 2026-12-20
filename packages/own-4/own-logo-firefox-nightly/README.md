# @zyraxon-ai/own-logo-firefox-nightly

Self-owned logo package for **Firefox Nightly** (Mozilla, gecko, nightly channel).
Replaces `@browser-logos/firefox-nightly` with catalogue metadata plus an original stylised
emblem rendered by `@zyraxon-ai/own-browser-logos`.

## Usage

```ts
import logo, { LOGO_ID, svg, png, dataUri } from "@zyraxon-ai/own-logo-firefox-nightly"

logo.name        // "Firefox Nightly"
logo.engine      // "gecko"
logo.channel     // "nightly"
svg({ size: 48 })     // inline SVG markup (role="img", aria-label)
png({ size: 64 })     // PNG bytes via @zyraxon-ai/own-png
dataUri()        // data:image/png;base64,...
```

## Metadata

| Field | Value |
| --- | --- |
| Vendor | Mozilla |
| Engine | `gecko` |
| Channel | `nightly` |
| Upstream | https://www.mozilla.org/firefox/channel/desktop/#nightly |

Protocols, executable names per platform, default automation port and
`prerelease` flag come from the shared catalogue and are re-exported here.

## Notes

The artwork is an original stylised interpretation generated procedurally — it
is not the vendor's trademarked logo asset.

## Tests

`bun test` — metadata identity, SVG markup (label + brand colour), PNG decode
via `@zyraxon-ai/own-png` with an opaque centre, and data-URI shape.
