# own-4 — browser automation, MCP and media codecs

Self-owned replacements for the twenty browser/media packages used by ZYRAXON.
Everything here is implemented in this repository: **no third-party runtime
dependencies** (only `bun`, `node:` builtins and Chromium itself).

## Mapping (original → replacement)

| Original package | Replacement | Notes |
| --- | --- | --- |
| `@playwright/mcp` | [`@zyraxon-ai/own-mcp-browser`](./own-mcp-browser) | MCP server + 26 browser tools, JSON-RPC 2.0 over stdio/memory, schema validation, sandbox, metrics |
| `playwright` | [`@zyraxon-ai/own-playwright`](./own-playwright) | `chromium`/`firefox`/`webkit` browser types, executable registry, device descriptors, CLI |
| `playwright-core` | [`@zyraxon-ai/own-browser`](./own-browser) + [`@zyraxon-ai/own-browser-core`](./own-browser-core) | Page/Context/Locator automation over raw CDP; transport, retries, sandbox, metrics, artifacts, tracing |
| `chromium-bidi` | [`@zyraxon-ai/own-bidi`](./own-bidi) | WebDriver BiDi client: session, modules, event subscriptions, flat session multiplexing |
| `jarvis-browser-core` | [`@zyraxon-ai/own-browser-core`](./own-browser-core) | Engine core: CDP framing/transport, event emitter, retry/poll, URL policy, metrics |
| `@jarvis-browser/test` | [`@zyraxon-ai/own-browser-test`](./own-browser-test) | Fixture server, retrying assertions, scenario harness with failure artifacts, recorder/replay, accessibility battery |
| `@wonderwhy-er/desktop-commander` | [`@zyraxon-ai/own-desktop-commander`](./own-desktop-commander) | Sandboxed filesystem + supervised process MCP tools (atomic writes, paged reads, glob search) |
| `@browser-logos/chrome` | [`@zyraxon-ai/own-logo-chrome`](./own-logo-chrome) | Catalogue metadata + original stylised emblem (SVG/PNG) |
| `@browser-logos/chrome-beta` | [`@zyraxon-ai/own-logo-chrome-beta`](./own-logo-chrome-beta) | |
| `@browser-logos/chrome-canary` | [`@zyraxon-ai/own-logo-chrome-canary`](./own-logo-chrome-canary) | |
| `@browser-logos/chrome-dev` | [`@zyraxon-ai/own-logo-chrome-dev`](./own-logo-chrome-dev) | |
| `@browser-logos/chromium` | [`@zyraxon-ai/own-logo-chromium`](./own-logo-chromium) | |
| `@browser-logos/edge` | [`@zyraxon-ai/own-logo-edge`](./own-logo-edge) | |
| `@browser-logos/firefox` | [`@zyraxon-ai/own-logo-firefox`](./own-logo-firefox) | |
| `@browser-logos/firefox-beta` | [`@zyraxon-ai/own-logo-firefox-beta`](./own-logo-firefox-beta) | |
| `@browser-logos/firefox-nightly` | [`@zyraxon-ai/own-logo-firefox-nightly`](./own-logo-firefox-nightly) | |
| `@browser-logos/safari` | [`@zyraxon-ai/own-logo-safari`](./own-logo-safari) | |
| `jsqr` | [`@zyraxon-ai/own-qr`](./own-qr) | QR encoder (v1-10, L/M/Q/H) + decoder with Reed-Solomon error correction |
| `jpeg-js` | [`@zyraxon-ai/own-jpeg`](./own-jpeg) | Baseline JPEG decoder + encoder (DCT, Huffman, 4:2:0/4:4:4) |
| `pngjs` | [`@zyraxon-ai/own-png`](./own-png) | PNG codec + from-scratch zlib (inflate + LZ77/fixed-Huffman deflate) |

The ten logo packages share [`@zyraxon-ai/own-browser-logos`](./own-browser-logos),
which holds the catalogue, the rasteriser and the SVG generator.

## Architecture

```
own-browser-core ── CDP transport, events, retry, sandbox, metrics
        │
        ├── own-browser ── Browser / BrowserContext / Page / Locator, network, artifacts, tracing
        │        ├── own-playwright ── browser types, executable registry, devices, CLI
        │        ├── own-mcp-browser ── MCP server + 26 tools (stdio, JSON-RPC 2.0)
        │        └── own-browser-test ── fixtures, assertions, harness, recorder, battery
        └── own-bidi ── WebDriver BiDi client (session/modules/events)

own-png ── PNG + zlib ──┬── own-qr (renders/decodes QR images)
                        └── own-browser-logos ── own-logo-* (10 packages)

own-jpeg ── baseline JPEG codec
own-desktop-commander ── filesystem/process MCP tools (built on own-mcp-browser)
```

## Running the tests

```bash
# every package, from packages/own-4/<package>
bun test

# all twenty packages at once
for d in packages/own-4/*/; do (cd "$d" && bun test); done
```

Browser-facing suites launch the system Chromium (`/usr/bin/chromium`) through
`@zyraxon-ai/own-playwright`; media suites cross-check against Chromium output
(PNG screenshots, JPEG screenshots, QR codes rasterised by the browser).

## Workspace wiring

`packages/own-4/*` is registered in the root `package.json` workspaces and the
`bun.lock` workspace table (additive entries only), so `bun install
--frozen-lockfile` stays valid. Until an install links them into
`node_modules`, the packages resolve through the `paths` mapping in
`packages/own-4/tsconfig.base.json`, which is what `bun test` and `tsc` use.

## Type checking

Every package ships a `tsconfig.json` extending `../tsconfig.base.json` (which
maps the `@zyraxon-ai/own-*` specifiers to sources) and a `typecheck` script:

```bash
cd packages/own-4/own-browser && bunx tsc --noEmit -p tsconfig.json
```

## Known limitations

* `own-jpeg` decodes **baseline** JPEGs (SOF0/SOF1). Progressive JPEGs (SOF2)
  are rejected with an explicit error rather than decoded incorrectly.
* `own-qr` supports QR versions 1-10 (up to 271 bytes at EC level L). The
  block table is validated against the module-derived codeword count at
  runtime, so unsupported layouts can never emit an invalid code.
* `own-qr` decodes affine transforms (rotation, scale, shear). Strong
  perspective distortion from photos is not corrected.
* `own-playwright` drives Chromium-family browsers over CDP; Firefox/WebKit
  descriptors resolve executables but automation goes through `own-bidi`.
* Logo artwork is an **original stylised interpretation** per browser, not the
  vendors' trademarked assets.
