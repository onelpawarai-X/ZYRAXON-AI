# ZYRAXON Own-Stack Roadmap

> **Goal:** replace every third-party runtime dependency with our own implementation. This file is the complete inventory and the order of work.

**Inventory:** 411 unique third-party packages across the workspace. **Own packages:** 39+ `@zyraxon-ai/*` packages already live in this repo.

## Start here (recommended order)

1. **P0-1 AI / providers** — `@ai-sdk/*` (20 provider packages) + `ai` + OpenRouter/venice/gitlab providers + AWS/GCP auth. This is the deepest lock-in and the core intelligence of the product. Own it first.

2. **P0-2 Persistence** — `drizzle-orm`, `drizzle-kit`, `@effect/sql-sqlite-bun`, `sql.js`, `@planetscale/database`, `mysql2`, `postgres`, `@duckdb/node-api`, `@upstash/redis`. Replace with one `@zyraxon-ai/db` layer on Bun SQL / SQLite.

3. **P0-3 Browser automation** — `@playwright/mcp`, `playwright`, `playwright-core`, `chromium-bidi`, `jarvis-browser-core`, `@jarvis-browser/test`. Build `@zyraxon-ai/browser` MCP.

4. **P0-4 npm tooling** — `@npmcli/arborist`, `@npmcli/config`, `pacote`, `npm-package-arg`, `semver`. Build `@zyraxon-ai/pkg`.

5. **P0-5 Native runtime** — `@parcel/watcher`, `@lydell/node-pty`, `@ff-labs/fff-bun`, `@silvia-odwyer/photon-node`, `fsevents`, `chokidar`. Build thin native/Bun wrappers.

6. **P1 UI/TUI/Desktop** — `solid-js` + `@kobalte/core` + `@opentui/*` + `electron-*`; own the surfaces after the core is ours.

7. **P2 Observability + Services** — OpenTelemetry/Sentry, cloud SDKs, GitHub/Slack/Stripe.

8. **P3 Utilities** — small libs replaceable with Bun APIs.

9. **KEEP** — build/dev tooling (TypeScript, Vite, oxlint, ESLint, Prettier) and the platform (Bun, Node, OS).

## OpenCode traces to remove

- `packages/ui/src/assets/icons/provider/opencode.svg`
- `packages/ui/src/assets/icons/provider/opencode-go.svg`
- `packages/ai/test/fixtures/recordings/opencode-decision`

There are **no** `@opencode-ai/*` dependencies or imports left; the whole monorepo is rebranded to `@zyraxon-ai/*`.

## P0-1 — AI / providers (31)

| Package | Used in | Count |
|---|---|---|
| `aws4fetch` | packages/ai, packages/console/core, packages/enterprise, +1 | 4 |
| `@ai-sdk/anthropic` | packages/console/function, packages/core, packages/zyraxon | 3 |
| `@ai-sdk/openai` | packages/console/function, packages/core, packages/zyraxon | 3 |
| `@ai-sdk/openai-compatible` | packages/console/function, packages/core, packages/zyraxon | 3 |
| `@ai-sdk/provider` | packages/core, packages/plugin, packages/zyraxon | 3 |
| `@aws-sdk/credential-providers` | packages/ai, packages/core, packages/zyraxon | 3 |
| `@smithy/eventstream-codec` | packages/ai, packages/console/app, packages/llm | 3 |
| `@smithy/util-utf8` | packages/ai, packages/console/app, packages/llm | 3 |
| `ai` | packages/console/function, packages/web, packages/zyraxon | 3 |
| `google-auth-library` | packages/ai, packages/core, packages/zyraxon | 3 |
| `@ai-sdk/alibaba` | packages/core, packages/zyraxon | 2 |
| `@ai-sdk/amazon-bedrock` | packages/core, packages/zyraxon | 2 |
| `@ai-sdk/azure` | packages/core, packages/zyraxon | 2 |
| `@ai-sdk/cerebras` | packages/core, packages/zyraxon | 2 |
| `@ai-sdk/cohere` | packages/core, packages/zyraxon | 2 |
| `@ai-sdk/deepinfra` | packages/core, packages/zyraxon | 2 |
| `@ai-sdk/gateway` | packages/core, packages/zyraxon | 2 |
| `@ai-sdk/google` | packages/core, packages/zyraxon | 2 |
| `@ai-sdk/google-vertex` | packages/core, packages/zyraxon | 2 |
| `@ai-sdk/groq` | packages/core, packages/zyraxon | 2 |
| `@ai-sdk/mistral` | packages/core, packages/zyraxon | 2 |
| `@ai-sdk/perplexity` | packages/core, packages/zyraxon | 2 |
| `@ai-sdk/togetherai` | packages/core, packages/zyraxon | 2 |
| `@ai-sdk/vercel` | packages/core, packages/zyraxon | 2 |
| `@ai-sdk/xai` | packages/core, packages/zyraxon | 2 |
| `@openrouter/ai-sdk-provider` | packages/core, packages/zyraxon | 2 |
| `ai-gateway-provider` | packages/core, packages/zyraxon | 2 |
| `gitlab-ai-provider` | packages/core, packages/zyraxon | 2 |
| `venice-ai-sdk-provider` | packages/core, packages/zyraxon | 2 |
| `@ai-sdk/provider-utils` | packages/core | 1 |
| `openai` | packages/console/function | 1 |

## P0-2 — Persistence (8)

| Package | Used in | Count |
|---|---|---|
| `drizzle-orm` | packages/console/core, packages/core, packages/effect-drizzle-sqlite, +3 | 7 |
| `drizzle-kit` | packages/console/core, packages/core, packages/stats/core | 3 |
| `@planetscale/database` | packages/console/core, packages/stats/core | 2 |
| `@duckdb/node-api` | playwright-base | 1 |
| `@upstash/redis` | packages/console/app | 1 |
| `mysql2` | packages/console/core | 1 |
| `postgres` | packages/console/core | 1 |
| `sql.js` | packages/desktop | 1 |

## P0-3 — Browser automation (7)

| Package | Used in | Count |
|---|---|---|
| `@jarvis-browser/test` | playwright-base/examples/github-api, playwright-base/examples/mock-battery, playwright-base/examples/mock-filesystem, +4 | 7 |
| `@playwright/mcp` | ., packages/desktop, packages/desktop/resources/jarvis-browser | 3 |
| `chromium-bidi` | ., packages/desktop, playwright-base | 3 |
| `@playwright/test` | packages/app, playwright-mcp-base | 2 |
| `playwright` | packages/desktop/resources/jarvis-browser, playwright-mcp-base | 2 |
| `@wonderwhy-er/desktop-commander` | packages/desktop/resources/desktop-commander | 1 |
| `jarvis` | playwright-base/packages/jarvis-browser-test | 1 |

## P0-4 — npm tooling (5)

| Package | Used in | Count |
|---|---|---|
| `semver` | ., packages/core, packages/script, +1 | 4 |
| `npm-package-arg` | packages/core, packages/util, packages/zyraxon | 3 |
| `@npmcli/arborist` | packages/core, packages/util | 2 |
| `@npmcli/config` | packages/core, packages/util | 2 |
| `pacote` | packages/util | 1 |

## P0-5 — Native runtime (21)

| Package | Used in | Count |
|---|---|---|
| `@parcel/watcher` | packages/cli, packages/core, packages/zyraxon | 3 |
| `@ff-labs/fff-bun` | packages/core, packages/zyraxon | 2 |
| `@lydell/node-pty` | packages/core, packages/desktop | 2 |
| `@parcel/watcher-darwin-arm64` | packages/core, packages/desktop | 2 |
| `@parcel/watcher-darwin-x64` | packages/core, packages/desktop | 2 |
| `@parcel/watcher-linux-arm64-glibc` | packages/core, packages/desktop | 2 |
| `@parcel/watcher-linux-arm64-musl` | packages/core, packages/desktop | 2 |
| `@parcel/watcher-linux-x64-glibc` | packages/core, packages/desktop | 2 |
| `@parcel/watcher-linux-x64-musl` | packages/core, packages/desktop | 2 |
| `@parcel/watcher-win32-arm64` | packages/core, packages/desktop | 2 |
| `@parcel/watcher-win32-x64` | packages/core, packages/desktop | 2 |
| `@silvia-odwyer/photon-node` | packages/core, packages/zyraxon | 2 |
| `chokidar` | packages/zyraxon, playwright-base | 2 |
| `fsevents` | playwright-base/packages/jarvis, playwright-base/packages/jarvis-browser | 2 |
| `@lydell/node-pty-darwin-arm64` | packages/desktop | 1 |
| `@lydell/node-pty-darwin-x64` | packages/desktop | 1 |
| `@lydell/node-pty-linux-arm64` | packages/desktop | 1 |
| `@lydell/node-pty-linux-x64` | packages/desktop | 1 |
| `@lydell/node-pty-win32-arm64` | packages/desktop | 1 |
| `@lydell/node-pty-win32-x64` | packages/desktop | 1 |
| `bun-pty` | packages/core | 1 |

## P1-0 — Effect runtime (5)

| Package | Used in | Count |
|---|---|---|
| `effect` | packages/ai, packages/app, packages/cli, +23 | 28 |
| `@effect/platform-node` | packages/ai, packages/cli, packages/client, +6 | 9 |
| `@effect/opentelemetry` | packages/core, packages/util, packages/zyraxon | 3 |
| `@effect/platform-node-shared` | packages/http-recorder, packages/util | 2 |
| `@effect/sql-sqlite-bun` | packages/core, packages/effect-drizzle-sqlite | 2 |

## P1-1 — UI / editor (85)

| Package | Used in | Count |
|---|---|---|
| `solid-js` | packages/app, packages/cli, packages/console/app, +12 | 16 |
| `@solidjs/meta` | packages/app, packages/console/app, packages/console/support, +6 | 10 |
| `diff` | packages/app, packages/core, packages/session-ui, +5 | 8 |
| `@solidjs/router` | packages/app, packages/console/app, packages/console/support, +4 | 7 |
| `fuzzysort` | packages/app, packages/core, packages/session-ui, +3 | 6 |
| `remeda` | packages/app, packages/session-ui, packages/tui, +3 | 6 |
| `@kobalte/core` | packages/app, packages/console/app, packages/session-ui, +2 | 5 |
| `luxon` | packages/app, packages/enterprise, packages/session-ui, +2 | 5 |
| `marked` | packages/app, packages/desktop, packages/session-ui, +2 | 5 |
| `@pierre/diffs` | packages/enterprise, packages/session-ui, packages/ui, +1 | 4 |
| `@shikijs/transformers` | packages/app, packages/session-ui, packages/ui, +1 | 4 |
| `@solid-primitives/resize-observer` | packages/app, packages/session-ui, packages/ui, +1 | 4 |
| `@solidjs/start` | packages/console/app, packages/console/support, packages/enterprise, +1 | 4 |
| `marked-shiki` | packages/app, packages/session-ui, packages/ui, +1 | 4 |
| `react` | artifacts/glm52-rise-video, packages/console/mail, packages/storybook, +1 | 4 |
| `shiki` | packages/app, packages/session-ui, packages/ui, +1 | 4 |
| `solid-list` | packages/app, packages/console/app, packages/session-ui, +1 | 4 |
| `strip-ansi` | packages/session-ui, packages/tui, packages/ui, +1 | 4 |
| `@solid-primitives/event-listener` | packages/app, packages/session-ui, packages/ui | 3 |
| `@solid-primitives/media` | packages/app, packages/session-ui, packages/ui | 3 |
| `react-dom` | artifacts/glm52-rise-video, packages/storybook, playwright-base | 3 |
| `@ibm/plex` | packages/console/app, packages/stats/app | 2 |
| `@jsx-email/render` | packages/console/app, packages/console/core | 2 |
| `@shikijs/stream` | packages/session-ui, packages/ui | 2 |
| `@solid-primitives/bounds` | packages/session-ui, packages/ui | 2 |
| `@solid-primitives/event-bus` | packages/app, packages/zyraxon | 2 |
| `@solid-primitives/i18n` | packages/app, packages/desktop | 2 |
| `@solid-primitives/scheduled` | packages/app, packages/zyraxon | 2 |
| `@solid-primitives/storage` | packages/app, packages/desktop | 2 |
| `dompurify` | packages/session-ui, packages/ui | 2 |
| `katex` | packages/session-ui, packages/ui | 2 |
| `marked-katex-extension` | packages/session-ui, packages/ui | 2 |
| `monaco-editor` | ., packages/app | 2 |
| `morphdom` | packages/session-ui, packages/ui | 2 |
| `motion` | packages/session-ui, packages/ui | 2 |
| `remend` | packages/session-ui, packages/ui | 2 |
| `tw-animate-css` | packages/app, packages/ui | 2 |
| `@browser-logos/chrome` | playwright-base/packages/dashboard | 1 |
| `@browser-logos/chrome-beta` | playwright-base/packages/dashboard | 1 |
| `@browser-logos/chrome-canary` | playwright-base/packages/dashboard | 1 |
| `@browser-logos/chrome-dev` | playwright-base/packages/dashboard | 1 |
| `@browser-logos/chromium` | playwright-base/packages/dashboard | 1 |
| `@browser-logos/edge` | playwright-base/packages/dashboard | 1 |
| `@browser-logos/firefox` | playwright-base/packages/dashboard | 1 |
| `@browser-logos/firefox-beta` | playwright-base/packages/dashboard | 1 |
| `@browser-logos/firefox-nightly` | playwright-base/packages/dashboard | 1 |
| `@browser-logos/safari` | playwright-base/packages/dashboard | 1 |
| `@corvu/drawer` | packages/app | 1 |
| `@dnd-kit/abstract` | packages/app | 1 |
| `@dnd-kit/dom` | packages/app | 1 |
| `@dnd-kit/helpers` | packages/app | 1 |
| `@dnd-kit/solid` | packages/app | 1 |
| `@fontsource/ibm-plex-mono` | packages/web | 1 |
| `@jsx-email/all` | packages/console/mail | 1 |
| `@jsx-email/cli` | packages/console/mail | 1 |
| `@pierre/trees` | packages/app | 1 |
| `@solid-primitives/active-element` | packages/app | 1 |
| `@solid-primitives/audio` | packages/app | 1 |
| `@solid-primitives/scroll` | packages/app | 1 |
| `@solid-primitives/timer` | packages/app | 1 |
| `@solid-primitives/websocket` | packages/app | 1 |
| `@tanstack/solid-query` | packages/app | 1 |
| `@tanstack/solid-virtual` | packages/app | 1 |
| `@thisbeyond/solid-dnd` | packages/app | 1 |
| `@xenova/transformers` | packages/session-ui | 1 |
| `@xterm/addon-fit` | playwright-base/packages/web | 1 |
| `@xterm/xterm` | playwright-base/packages/web | 1 |
| `chart.js` | packages/console/app | 1 |
| `codemirror` | playwright-base/packages/web | 1 |
| `d3-geo` | packages/stats/app | 1 |
| `d3-scale` | packages/stats/app | 1 |
| `flag-icons` | packages/app | 1 |
| `jpeg-js` | playwright-base | 1 |
| `jsqr` | packages/util | 1 |
| `motion-dom` | packages/ui | 1 |
| `motion-utils` | packages/ui | 1 |
| `peerjs` | . | 1 |
| `pngjs` | playwright-base | 1 |
| `solid-presence` | packages/app | 1 |
| `ssim.js` | playwright-base | 1 |
| `topojson-client` | packages/stats/app | 1 |
| `tree-sitter-bash` | packages/zyraxon | 1 |
| `tree-sitter-powershell` | packages/zyraxon | 1 |
| `web-tree-sitter` | packages/zyraxon | 1 |
| `world-atlas` | packages/stats/app | 1 |

## P1-2 — TUI (4)

| Package | Used in | Count |
|---|---|---|
| `@opentui/core` | packages/cli, packages/latex, packages/merman, +5 | 9 |
| `@opentui/solid` | packages/cli, packages/plugin, packages/tui, +1 | 5 |
| `@opentui/keymap` | packages/plugin, packages/tui, packages/zyraxon | 4 |
| `opentui-spinner` | packages/tui, packages/zyraxon | 2 |

## P1-3 — Desktop (9)

| Package | Used in | Count |
|---|---|---|
| `electron` | ., packages/desktop, playwright-base | 3 |
| `@electron/fuses` | . | 1 |
| `electron-builder` | packages/desktop | 1 |
| `electron-context-menu` | packages/desktop | 1 |
| `electron-log` | packages/desktop | 1 |
| `electron-store` | packages/desktop | 1 |
| `electron-updater` | packages/desktop | 1 |
| `electron-vite` | packages/desktop | 1 |
| `electron-window-state` | packages/desktop | 1 |

## P2-1 — Observability (13)

| Package | Used in | Count |
|---|---|---|
| `@opentelemetry/api` | packages/core, packages/util, packages/zyraxon | 3 |
| `@opentelemetry/context-async-hooks` | packages/core, packages/util, packages/zyraxon | 3 |
| `@opentelemetry/exporter-trace-otlp-http` | packages/core, packages/util, packages/zyraxon | 3 |
| `@opentelemetry/sdk-trace-base` | packages/core, packages/util, packages/zyraxon | 3 |
| `@opentelemetry/sdk-trace-node` | packages/util, packages/zyraxon | 2 |
| `@sentry/solid` | packages/app, packages/desktop | 2 |
| `@sentry/vite-plugin` | packages/app, packages/desktop | 2 |
| `@opentelemetry/api-logs` | packages/util | 1 |
| `@opentelemetry/resources` | packages/util | 1 |
| `@opentelemetry/sdk-logs` | packages/util | 1 |
| `@opentelemetry/sdk-metrics` | packages/util | 1 |
| `heap-snapshot-toolkit` | . | 1 |
| `why-is-node-running` | packages/zyraxon | 1 |

## P2-2 — Services / infra (29)

| Package | Used in | Count |
|---|---|---|
| `@cloudflare/workers-types` | packages/console/core, packages/console/function, packages/console/resource, +3 | 7 |
| `@modelcontextprotocol/sdk` | packages/desktop/resources/jarvis-browser, packages/zyraxon, playwright-base, +1 | 4 |
| `nitro` | packages/console/app, packages/console/support, packages/enterprise, +1 | 4 |
| `sst` | ., packages/stats/app, packages/stats/core, +1 | 4 |
| `@actions/core` | github, packages/zyraxon, playwright-base | 3 |
| `@actions/github` | github, packages/zyraxon, playwright-base | 3 |
| `@octokit/rest` | github, packages/function, packages/zyraxon | 3 |
| `@openauthjs/openauth` | packages/console/app, packages/console/function, packages/zyraxon | 3 |
| `@actions/artifact` | ., packages/desktop | 2 |
| `@cloudflare/vite-plugin` | packages/console/app, packages/console/support | 2 |
| `@octokit/graphql` | github, packages/zyraxon | 2 |
| `wrangler` | packages/console/app, packages/console/support | 2 |
| `@agentclientprotocol/sdk` | packages/zyraxon | 1 |
| `@aws-sdk/client-athena` | packages/stats/core | 1 |
| `@aws-sdk/client-firehose` | packages/stats/server | 1 |
| `@aws-sdk/client-s3` | . | 1 |
| `@aws-sdk/client-sts` | packages/console/core | 1 |
| `@azure/identity` | playwright-base/utils/flakiness-dashboard | 1 |
| `@azure/storage-blob` | playwright-base/utils/flakiness-dashboard | 1 |
| `@octokit/auth-app` | packages/function | 1 |
| `@octokit/auth-oauth-device` | packages/zyraxon | 1 |
| `@octokit/webhooks-types` | packages/zyraxon | 1 |
| `@slack/bolt` | packages/slack | 1 |
| `@stripe/stripe-js` | packages/console/app | 1 |
| `bonjour-service` | packages/zyraxon | 1 |
| `cloudflare` | packages/console/resource | 1 |
| `jose` | packages/function | 1 |
| `solid-stripe` | packages/console/app | 1 |
| `stripe` | packages/console/core | 1 |

## P3 — Utilities (61)

| Package | Used in | Count |
|---|---|---|
| `@typescript/native-preview` | ., packages/app, packages/cli, +27 | 30 |
| `jarvis-browser-core` | packages/desktop, playwright-base/packages/jarvis, playwright-base/packages/jarvis-browser, +10 | 13 |
| `@tailwindcss/vite` | packages/app, packages/enterprise, packages/storybook, +1 | 4 |
| `cross-spawn` | packages/core, packages/sdk/js, packages/util, +1 | 4 |
| `glob` | ., packages/core, packages/util, +1 | 4 |
| `minimatch` | packages/core, packages/util, packages/zyraxon, +1 | 4 |
| `open` | packages/tui, packages/util, packages/zyraxon, +1 | 4 |
| `playwright-core` | ., packages/desktop, packages/desktop/resources/jarvis-browser, +1 | 4 |
| `ws` | packages/desktop, packages/simulation, packages/zyraxon, +1 | 4 |
| `@clack/prompts` | packages/ai, packages/llm, packages/zyraxon | 3 |
| `@zip.js/zip.js` | packages/desktop, packages/zyraxon, playwright-base | 3 |
| `jsonc-parser` | packages/core, packages/desktop, packages/zyraxon | 3 |
| `mime-types` | packages/core, packages/util, packages/zyraxon | 3 |
| `tailwindcss` | packages/app, packages/enterprise, packages/ui | 3 |
| `hono` | packages/enterprise, packages/function | 2 |
| `htmlparser2` | packages/core, packages/zyraxon | 2 |
| `http-server` | playwright-base/examples/mock-battery, playwright-base/examples/mock-filesystem | 2 |
| `ignore` | packages/core, packages/zyraxon | 2 |
| `immer` | packages/core, packages/zyraxon | 2 |
| `js-base64` | packages/enterprise, packages/web | 2 |
| `string-width` | packages/latex, packages/merman | 2 |
| `turndown` | packages/core, packages/zyraxon | 2 |
| `ulid` | packages/console/core, packages/zyraxon | 2 |
| `xdg-basedir` | packages/core, packages/zyraxon | 2 |
| `@hono/standard-validator` | packages/enterprise | 1 |
| `@remotion/cli` | artifacts/glm52-rise-video | 1 |
| `@webgpu/types` | packages/console/app | 1 |
| `bytenode` | . | 1 |
| `clipboardy` | packages/tui | 1 |
| `colors` | playwright-base | 1 |
| `commander` | playwright-base | 1 |
| `debug` | playwright-base | 1 |
| `decimal.js` | packages/zyraxon | 1 |
| `enquirer` | playwright-base | 1 |
| `entities` | packages/merman | 1 |
| `formidable` | playwright-base | 1 |
| `get-east-asian-width` | playwright-base | 1 |
| `get-stream` | playwright-base | 1 |
| `ghostty-web` | packages/app | 1 |
| `graceful-fs` | playwright-base | 1 |
| `hono-openapi` | packages/enterprise | 1 |
| `https-proxy-agent` | playwright-base | 1 |
| `i18n-iso-countries` | packages/stats/app | 1 |
| `lang-map` | packages/web | 1 |
| `mime` | playwright-base | 1 |
| `msedge-tts` | packages/desktop | 1 |
| `partial-json` | packages/zyraxon | 1 |
| `progress` | playwright-base | 1 |
| `proxy-from-env` | playwright-base | 1 |
| `remotion` | artifacts/glm52-rise-video | 1 |
| `retry` | playwright-base | 1 |
| `signal-exit` | playwright-base | 1 |
| `socks-proxy-agent` | playwright-base | 1 |
| `source-map-support` | playwright-base | 1 |
| `sury` | packages/desktop | 1 |
| `toolbeam-docs-theme` | packages/web | 1 |
| `which` | packages/core | 1 |
| `xml2js` | playwright-base | 1 |
| `yargs` | packages/zyraxon | 1 |
| `yauzl` | playwright-base | 1 |
| `yazl` | playwright-base | 1 |

## KEEP — Build / dev / docs (133)

These are build-time tooling, not shipped runtime. Keep them unless there is a concrete reason to replace them.

| Package | Used in | Count |
|---|---|---|
| `@types/bun` | github, packages/ai, packages/app, +31 | 34 |
| `typescript` | ., artifacts/glm52-rise-video, github, +27 | 30 |
| `@tsconfig/bun` | ., packages/ai, packages/app, +21 | 24 |
| `@types/node` | packages/app, packages/console/core, packages/console/function, +17 | 20 |
| `@tsconfig/node22` | packages/console/core, packages/console/function, packages/console/resource, +9 | 12 |
| `vite` | packages/app, packages/console/app, packages/console/support, +7 | 10 |
| `zod` | packages/console/app, packages/console/core, packages/console/function, +5 | 8 |
| `@types/luxon` | packages/app, packages/enterprise, packages/session-ui, +2 | 5 |
| `@types/cross-spawn` | packages/core, packages/sdk/js, packages/util, +1 | 4 |
| `@types/react` | artifacts/glm52-rise-video, packages/console/mail, packages/storybook, +1 | 4 |
| `yaml` | playwright-base, playwright-base/packages/recorder, playwright-base/packages/trace-viewer, +1 | 4 |
| `@types/npm-package-arg` | packages/core, packages/util, packages/zyraxon | 3 |
| `@types/semver` | packages/core, packages/script, packages/zyraxon | 3 |
| `@types/ws` | packages/simulation, packages/zyraxon, playwright-base | 3 |
| `prettier` | ., packages/httpapi-codegen, packages/zyraxon | 3 |
| `@babel/core` | packages/zyraxon, playwright-base | 2 |
| `@standard-schema/spec` | packages/zyraxon | 2 |
| `@types/babel__core` | packages/zyraxon, playwright-base | 2 |
| `@types/katex` | packages/session-ui, packages/ui | 2 |
| `@types/mime-types` | ., packages/zyraxon | 2 |
| `@types/npmcli__arborist` | packages/core, packages/util | 2 |
| `@types/react-dom` | artifacts/glm52-rise-video, playwright-base | 2 |
| `@types/turndown` | packages/core, packages/zyraxon | 2 |
| `@typescript-eslint/eslint-plugin` | playwright-base, sdks/vscode | 2 |
| `@typescript-eslint/parser` | playwright-base, sdks/vscode | 2 |
| `dotenv` | playwright-base, playwright-base/examples/todomvc | 2 |
| `esbuild` | playwright-base, sdks/vscode | 2 |
| `eslint` | playwright-base, sdks/vscode | 2 |
| `gray-matter` | packages/core, packages/zyraxon | 2 |
| `vite-plugin-icons-spritesheet` | packages/app, packages/ui | 2 |
| `vite-plugin-solid` | packages/app, packages/ui | 2 |
| `vscode-languageserver-types` | packages/web, packages/zyraxon | 2 |
| `@astrojs/check` | packages/web | 1 |
| `@astrojs/cloudflare` | packages/web | 1 |
| `@astrojs/markdown-remark` | packages/web | 1 |
| `@astrojs/solid-js` | packages/web | 1 |
| `@astrojs/starlight` | packages/web | 1 |
| `@babel/code-frame` | playwright-base | 1 |
| `@babel/helper-plugin-utils` | playwright-base | 1 |
| `@babel/parser` | playwright-base | 1 |
| `@babel/plugin-proposal-decorators` | playwright-base | 1 |
| `@babel/plugin-syntax-async-generators` | playwright-base | 1 |
| `@babel/plugin-syntax-import-attributes` | playwright-base | 1 |
| `@babel/plugin-syntax-json-strings` | playwright-base | 1 |
| `@babel/plugin-syntax-object-rest-spread` | playwright-base | 1 |
| `@babel/plugin-syntax-optional-catch-binding` | playwright-base | 1 |
| `@babel/plugin-transform-class-properties` | playwright-base | 1 |
| `@babel/plugin-transform-class-static-block` | playwright-base | 1 |
| `@babel/plugin-transform-explicit-resource-management` | playwright-base | 1 |
| `@babel/plugin-transform-export-namespace-from` | playwright-base | 1 |
| `@babel/plugin-transform-logical-assignment-operators` | playwright-base | 1 |
| `@babel/plugin-transform-modules-commonjs` | playwright-base | 1 |
| `@babel/plugin-transform-nullish-coalescing-operator` | playwright-base | 1 |
| `@babel/plugin-transform-numeric-separator` | playwright-base | 1 |
| `@babel/plugin-transform-optional-chaining` | playwright-base | 1 |
| `@babel/plugin-transform-private-methods` | playwright-base | 1 |
| `@babel/plugin-transform-private-property-in-object` | playwright-base | 1 |
| `@babel/plugin-transform-react-jsx` | playwright-base | 1 |
| `@babel/preset-typescript` | playwright-base | 1 |
| `@eslint/compat` | playwright-base | 1 |
| `@eslint/eslintrc` | playwright-base | 1 |
| `@eslint/js` | playwright-base | 1 |
| `@happy-dom/global-registrator` | packages/app | 1 |
| `@hey-api/openapi-ts` | packages/sdk/js | 1 |
| `@jest/expect-utils` | playwright-base | 1 |
| `@storybook/addon-a11y` | packages/storybook | 1 |
| `@storybook/addon-docs` | packages/storybook | 1 |
| `@storybook/addon-links` | packages/storybook | 1 |
| `@storybook/addon-onboarding` | packages/storybook | 1 |
| `@storybook/addon-vitest` | packages/storybook | 1 |
| `@stylistic/eslint-plugin` | playwright-base | 1 |
| `@types/babel__code-frame` | playwright-base | 1 |
| `@types/babel__helper-plugin-utils` | playwright-base | 1 |
| `@types/babel__traverse` | playwright-base | 1 |
| `@types/chrome` | playwright-base | 1 |
| `@types/codemirror` | playwright-base | 1 |
| `@types/d3-geo` | packages/stats/app | 1 |
| `@types/d3-scale` | packages/stats/app | 1 |
| `@types/debug` | playwright-base | 1 |
| `@types/diff` | playwright-base | 1 |
| `@types/formidable` | playwright-base | 1 |
| `@types/geojson` | packages/stats/app | 1 |
| `@types/ini` | playwright-base | 1 |
| `@types/mocha` | sdks/vscode | 1 |
| `@types/pacote` | packages/util | 1 |
| `@types/pngjs` | playwright-base | 1 |
| `@types/progress` | playwright-base | 1 |
| `@types/proxy-from-env` | playwright-base | 1 |
| `@types/retry` | playwright-base | 1 |
| `@types/source-map-support` | playwright-base | 1 |
| `@types/topojson-client` | packages/stats/app | 1 |
| `@types/topojson-specification` | packages/stats/app | 1 |
| `@types/vscode` | sdks/vscode | 1 |
| `@types/which` | packages/core | 1 |
| `@types/xml2js` | playwright-base | 1 |
| `@types/yargs` | packages/zyraxon | 1 |
| `@types/yauzl` | playwright-base | 1 |
| `@types/yazl` | playwright-base | 1 |
| `@typescript-eslint/utils` | playwright-base | 1 |
| `@valibot/to-json-schema` | packages/desktop | 1 |
| `@vitejs/plugin-basic-ssl` | playwright-base | 1 |
| `@vitejs/plugin-react` | playwright-base | 1 |
| `@vscode/test-cli` | sdks/vscode | 1 |
| `@vscode/test-electron` | sdks/vscode | 1 |
| `acorn` | packages/codemode | 1 |
| `astro` | packages/web | 1 |
| `commonmark` | packages/patchmark | 1 |
| `commonmark-spec` | packages/patchmark | 1 |
| `cross-env` | playwright-base | 1 |
| `eslint-plugin-import` | playwright-base | 1 |
| `eslint-plugin-notice` | playwright-base | 1 |
| `eslint-plugin-react` | playwright-base | 1 |
| `eslint-plugin-react-hooks` | playwright-base | 1 |
| `husky` | . | 1 |
| `ini` | playwright-base | 1 |
| `javascript-obfuscator` | . | 1 |
| `jest-matcher-utils` | playwright-base | 1 |
| `jest-message-util` | playwright-base | 1 |
| `json5` | playwright-base | 1 |
| `micromark` | packages/patchmark | 1 |
| `micromark-extension-gfm` | packages/patchmark | 1 |
| `oxlint` | . | 1 |
| `oxlint-tsgolint` | . | 1 |
| `rehype-autolink-headings` | packages/web | 1 |
| `storybook` | packages/storybook | 1 |
| `storybook-solidjs-vite` | packages/storybook | 1 |
| `terser` | . | 1 |
| `turbo` | . | 1 |
| `vite-plugin-javascript-obfuscator` | . | 1 |
| `vite-plugin-static-copy` | playwright-base | 1 |
| `vscode-jsonrpc` | packages/zyraxon | 1 |
| `zod-openapi` | packages/desktop | 1 |
| `zod-to-json-schema` | playwright-base | 1 |

## Complete inventory

| Package | Category | Priority | Count |
|---|---|---|---|
| `@actions/artifact` | Services / infra | P2-2 | 2 |
| `@actions/core` | Services / infra | P2-2 | 3 |
| `@actions/github` | Services / infra | P2-2 | 3 |
| `@agentclientprotocol/sdk` | Services / infra | P2-2 | 1 |
| `@ai-sdk/alibaba` | AI / providers | P0-1 | 2 |
| `@ai-sdk/amazon-bedrock` | AI / providers | P0-1 | 2 |
| `@ai-sdk/anthropic` | AI / providers | P0-1 | 3 |
| `@ai-sdk/azure` | AI / providers | P0-1 | 2 |
| `@ai-sdk/cerebras` | AI / providers | P0-1 | 2 |
| `@ai-sdk/cohere` | AI / providers | P0-1 | 2 |
| `@ai-sdk/deepinfra` | AI / providers | P0-1 | 2 |
| `@ai-sdk/gateway` | AI / providers | P0-1 | 2 |
| `@ai-sdk/google` | AI / providers | P0-1 | 2 |
| `@ai-sdk/google-vertex` | AI / providers | P0-1 | 2 |
| `@ai-sdk/groq` | AI / providers | P0-1 | 2 |
| `@ai-sdk/mistral` | AI / providers | P0-1 | 2 |
| `@ai-sdk/openai` | AI / providers | P0-1 | 3 |
| `@ai-sdk/openai-compatible` | AI / providers | P0-1 | 3 |
| `@ai-sdk/perplexity` | AI / providers | P0-1 | 2 |
| `@ai-sdk/provider` | AI / providers | P0-1 | 3 |
| `@ai-sdk/provider-utils` | AI / providers | P0-1 | 1 |
| `@ai-sdk/togetherai` | AI / providers | P0-1 | 2 |
| `@ai-sdk/vercel` | AI / providers | P0-1 | 2 |
| `@ai-sdk/xai` | AI / providers | P0-1 | 2 |
| `@astrojs/check` | Build / dev / docs | KEEP | 1 |
| `@astrojs/cloudflare` | Build / dev / docs | KEEP | 1 |
| `@astrojs/markdown-remark` | Build / dev / docs | KEEP | 1 |
| `@astrojs/solid-js` | Build / dev / docs | KEEP | 1 |
| `@astrojs/starlight` | Build / dev / docs | KEEP | 1 |
| `@aws-sdk/client-athena` | Services / infra | P2-2 | 1 |
| `@aws-sdk/client-firehose` | Services / infra | P2-2 | 1 |
| `@aws-sdk/client-s3` | Services / infra | P2-2 | 1 |
| `@aws-sdk/client-sts` | Services / infra | P2-2 | 1 |
| `@aws-sdk/credential-providers` | AI / providers | P0-1 | 3 |
| `@azure/identity` | Services / infra | P2-2 | 1 |
| `@azure/storage-blob` | Services / infra | P2-2 | 1 |
| `@babel/code-frame` | Build / dev / docs | KEEP | 1 |
| `@babel/core` | Build / dev / docs | KEEP | 2 |
| `@babel/helper-plugin-utils` | Build / dev / docs | KEEP | 1 |
| `@babel/parser` | Build / dev / docs | KEEP | 1 |
| `@babel/plugin-proposal-decorators` | Build / dev / docs | KEEP | 1 |
| `@babel/plugin-syntax-async-generators` | Build / dev / docs | KEEP | 1 |
| `@babel/plugin-syntax-import-attributes` | Build / dev / docs | KEEP | 1 |
| `@babel/plugin-syntax-json-strings` | Build / dev / docs | KEEP | 1 |
| `@babel/plugin-syntax-object-rest-spread` | Build / dev / docs | KEEP | 1 |
| `@babel/plugin-syntax-optional-catch-binding` | Build / dev / docs | KEEP | 1 |
| `@babel/plugin-transform-class-properties` | Build / dev / docs | KEEP | 1 |
| `@babel/plugin-transform-class-static-block` | Build / dev / docs | KEEP | 1 |
| `@babel/plugin-transform-explicit-resource-management` | Build / dev / docs | KEEP | 1 |
| `@babel/plugin-transform-export-namespace-from` | Build / dev / docs | KEEP | 1 |
| `@babel/plugin-transform-logical-assignment-operators` | Build / dev / docs | KEEP | 1 |
| `@babel/plugin-transform-modules-commonjs` | Build / dev / docs | KEEP | 1 |
| `@babel/plugin-transform-nullish-coalescing-operator` | Build / dev / docs | KEEP | 1 |
| `@babel/plugin-transform-numeric-separator` | Build / dev / docs | KEEP | 1 |
| `@babel/plugin-transform-optional-chaining` | Build / dev / docs | KEEP | 1 |
| `@babel/plugin-transform-private-methods` | Build / dev / docs | KEEP | 1 |
| `@babel/plugin-transform-private-property-in-object` | Build / dev / docs | KEEP | 1 |
| `@babel/plugin-transform-react-jsx` | Build / dev / docs | KEEP | 1 |
| `@babel/preset-typescript` | Build / dev / docs | KEEP | 1 |
| `@browser-logos/chrome` | UI / editor | P1-1 | 1 |
| `@browser-logos/chrome-beta` | UI / editor | P1-1 | 1 |
| `@browser-logos/chrome-canary` | UI / editor | P1-1 | 1 |
| `@browser-logos/chrome-dev` | UI / editor | P1-1 | 1 |
| `@browser-logos/chromium` | UI / editor | P1-1 | 1 |
| `@browser-logos/edge` | UI / editor | P1-1 | 1 |
| `@browser-logos/firefox` | UI / editor | P1-1 | 1 |
| `@browser-logos/firefox-beta` | UI / editor | P1-1 | 1 |
| `@browser-logos/firefox-nightly` | UI / editor | P1-1 | 1 |
| `@browser-logos/safari` | UI / editor | P1-1 | 1 |
| `@clack/prompts` | Utilities | P3 | 3 |
| `@cloudflare/vite-plugin` | Services / infra | P2-2 | 2 |
| `@cloudflare/workers-types` | Services / infra | P2-2 | 7 |
| `@corvu/drawer` | UI / editor | P1-1 | 1 |
| `@dnd-kit/abstract` | UI / editor | P1-1 | 1 |
| `@dnd-kit/dom` | UI / editor | P1-1 | 1 |
| `@dnd-kit/helpers` | UI / editor | P1-1 | 1 |
| `@dnd-kit/solid` | UI / editor | P1-1 | 1 |
| `@duckdb/node-api` | Persistence | P0-2 | 1 |
| `@effect/opentelemetry` | Effect runtime | P1-0 | 3 |
| `@effect/platform-node` | Effect runtime | P1-0 | 9 |
| `@effect/platform-node-shared` | Effect runtime | P1-0 | 2 |
| `@effect/sql-sqlite-bun` | Effect runtime | P1-0 | 2 |
| `@electron/fuses` | Desktop | P1-3 | 1 |
| `@eslint/compat` | Build / dev / docs | KEEP | 1 |
| `@eslint/eslintrc` | Build / dev / docs | KEEP | 1 |
| `@eslint/js` | Build / dev / docs | KEEP | 1 |
| `@ff-labs/fff-bun` | Native runtime | P0-5 | 2 |
| `@fontsource/ibm-plex-mono` | UI / editor | P1-1 | 1 |
| `@happy-dom/global-registrator` | Build / dev / docs | KEEP | 1 |
| `@hey-api/openapi-ts` | Build / dev / docs | KEEP | 1 |
| `@hono/standard-validator` | Utilities | P3 | 1 |
| `@ibm/plex` | UI / editor | P1-1 | 2 |
| `@jarvis-browser/test` | Browser automation | P0-3 | 7 |
| `@jest/expect-utils` | Build / dev / docs | KEEP | 1 |
| `@jsx-email/all` | UI / editor | P1-1 | 1 |
| `@jsx-email/cli` | UI / editor | P1-1 | 1 |
| `@jsx-email/render` | UI / editor | P1-1 | 2 |
| `@kobalte/core` | UI / editor | P1-1 | 5 |
| `@lydell/node-pty` | Native runtime | P0-5 | 2 |
| `@lydell/node-pty-darwin-arm64` | Native runtime | P0-5 | 1 |
| `@lydell/node-pty-darwin-x64` | Native runtime | P0-5 | 1 |
| `@lydell/node-pty-linux-arm64` | Native runtime | P0-5 | 1 |
| `@lydell/node-pty-linux-x64` | Native runtime | P0-5 | 1 |
| `@lydell/node-pty-win32-arm64` | Native runtime | P0-5 | 1 |
| `@lydell/node-pty-win32-x64` | Native runtime | P0-5 | 1 |
| `@modelcontextprotocol/sdk` | Services / infra | P2-2 | 4 |
| `@npmcli/arborist` | npm tooling | P0-4 | 2 |
| `@npmcli/config` | npm tooling | P0-4 | 2 |
| `@octokit/auth-app` | Services / infra | P2-2 | 1 |
| `@octokit/auth-oauth-device` | Services / infra | P2-2 | 1 |
| `@octokit/graphql` | Services / infra | P2-2 | 2 |
| `@octokit/rest` | Services / infra | P2-2 | 3 |
| `@octokit/webhooks-types` | Services / infra | P2-2 | 1 |
| `@openauthjs/openauth` | Services / infra | P2-2 | 3 |
| `@openrouter/ai-sdk-provider` | AI / providers | P0-1 | 2 |
| `@opentelemetry/api` | Observability | P2-1 | 3 |
| `@opentelemetry/api-logs` | Observability | P2-1 | 1 |
| `@opentelemetry/context-async-hooks` | Observability | P2-1 | 3 |
| `@opentelemetry/exporter-trace-otlp-http` | Observability | P2-1 | 3 |
| `@opentelemetry/resources` | Observability | P2-1 | 1 |
| `@opentelemetry/sdk-logs` | Observability | P2-1 | 1 |
| `@opentelemetry/sdk-metrics` | Observability | P2-1 | 1 |
| `@opentelemetry/sdk-trace-base` | Observability | P2-1 | 3 |
| `@opentelemetry/sdk-trace-node` | Observability | P2-1 | 2 |
| `@opentui/core` | TUI | P1-2 | 9 |
| `@opentui/keymap` | TUI | P1-2 | 4 |
| `@opentui/solid` | TUI | P1-2 | 5 |
| `@parcel/watcher` | Native runtime | P0-5 | 3 |
| `@parcel/watcher-darwin-arm64` | Native runtime | P0-5 | 2 |
| `@parcel/watcher-darwin-x64` | Native runtime | P0-5 | 2 |
| `@parcel/watcher-linux-arm64-glibc` | Native runtime | P0-5 | 2 |
| `@parcel/watcher-linux-arm64-musl` | Native runtime | P0-5 | 2 |
| `@parcel/watcher-linux-x64-glibc` | Native runtime | P0-5 | 2 |
| `@parcel/watcher-linux-x64-musl` | Native runtime | P0-5 | 2 |
| `@parcel/watcher-win32-arm64` | Native runtime | P0-5 | 2 |
| `@parcel/watcher-win32-x64` | Native runtime | P0-5 | 2 |
| `@pierre/diffs` | UI / editor | P1-1 | 4 |
| `@pierre/trees` | UI / editor | P1-1 | 1 |
| `@planetscale/database` | Persistence | P0-2 | 2 |
| `@playwright/mcp` | Browser automation | P0-3 | 3 |
| `@playwright/test` | Browser automation | P0-3 | 2 |
| `@remotion/cli` | Utilities | P3 | 1 |
| `@sentry/solid` | Observability | P2-1 | 2 |
| `@sentry/vite-plugin` | Observability | P2-1 | 2 |
| `@shikijs/stream` | UI / editor | P1-1 | 2 |
| `@shikijs/transformers` | UI / editor | P1-1 | 4 |
| `@silvia-odwyer/photon-node` | Native runtime | P0-5 | 2 |
| `@slack/bolt` | Services / infra | P2-2 | 1 |
| `@smithy/eventstream-codec` | AI / providers | P0-1 | 3 |
| `@smithy/util-utf8` | AI / providers | P0-1 | 3 |
| `@solid-primitives/active-element` | UI / editor | P1-1 | 1 |
| `@solid-primitives/audio` | UI / editor | P1-1 | 1 |
| `@solid-primitives/bounds` | UI / editor | P1-1 | 2 |
| `@solid-primitives/event-bus` | UI / editor | P1-1 | 2 |
| `@solid-primitives/event-listener` | UI / editor | P1-1 | 3 |
| `@solid-primitives/i18n` | UI / editor | P1-1 | 2 |
| `@solid-primitives/media` | UI / editor | P1-1 | 3 |
| `@solid-primitives/resize-observer` | UI / editor | P1-1 | 4 |
| `@solid-primitives/scheduled` | UI / editor | P1-1 | 2 |
| `@solid-primitives/scroll` | UI / editor | P1-1 | 1 |
| `@solid-primitives/storage` | UI / editor | P1-1 | 2 |
| `@solid-primitives/timer` | UI / editor | P1-1 | 1 |
| `@solid-primitives/websocket` | UI / editor | P1-1 | 1 |
| `@solidjs/meta` | UI / editor | P1-1 | 10 |
| `@solidjs/router` | UI / editor | P1-1 | 7 |
| `@solidjs/start` | UI / editor | P1-1 | 4 |
| `@standard-schema/spec` | Build / dev / docs | KEEP | 2 |
| `@storybook/addon-a11y` | Build / dev / docs | KEEP | 1 |
| `@storybook/addon-docs` | Build / dev / docs | KEEP | 1 |
| `@storybook/addon-links` | Build / dev / docs | KEEP | 1 |
| `@storybook/addon-onboarding` | Build / dev / docs | KEEP | 1 |
| `@storybook/addon-vitest` | Build / dev / docs | KEEP | 1 |
| `@stripe/stripe-js` | Services / infra | P2-2 | 1 |
| `@stylistic/eslint-plugin` | Build / dev / docs | KEEP | 1 |
| `@tailwindcss/vite` | Utilities | P3 | 4 |
| `@tanstack/solid-query` | UI / editor | P1-1 | 1 |
| `@tanstack/solid-virtual` | UI / editor | P1-1 | 1 |
| `@thisbeyond/solid-dnd` | UI / editor | P1-1 | 1 |
| `@tsconfig/bun` | Build / dev / docs | KEEP | 24 |
| `@tsconfig/node22` | Build / dev / docs | KEEP | 12 |
| `@types/babel__code-frame` | Build / dev / docs | KEEP | 1 |
| `@types/babel__core` | Build / dev / docs | KEEP | 2 |
| `@types/babel__helper-plugin-utils` | Build / dev / docs | KEEP | 1 |
| `@types/babel__traverse` | Build / dev / docs | KEEP | 1 |
| `@types/bun` | Build / dev / docs | KEEP | 34 |
| `@types/chrome` | Build / dev / docs | KEEP | 1 |
| `@types/codemirror` | Build / dev / docs | KEEP | 1 |
| `@types/cross-spawn` | Build / dev / docs | KEEP | 4 |
| `@types/d3-geo` | Build / dev / docs | KEEP | 1 |
| `@types/d3-scale` | Build / dev / docs | KEEP | 1 |
| `@types/debug` | Build / dev / docs | KEEP | 1 |
| `@types/diff` | Build / dev / docs | KEEP | 1 |
| `@types/formidable` | Build / dev / docs | KEEP | 1 |
| `@types/geojson` | Build / dev / docs | KEEP | 1 |
| `@types/ini` | Build / dev / docs | KEEP | 1 |
| `@types/katex` | Build / dev / docs | KEEP | 2 |
| `@types/luxon` | Build / dev / docs | KEEP | 5 |
| `@types/mime-types` | Build / dev / docs | KEEP | 2 |
| `@types/mocha` | Build / dev / docs | KEEP | 1 |
| `@types/node` | Build / dev / docs | KEEP | 20 |
| `@types/npm-package-arg` | Build / dev / docs | KEEP | 3 |
| `@types/npmcli__arborist` | Build / dev / docs | KEEP | 2 |
| `@types/pacote` | Build / dev / docs | KEEP | 1 |
| `@types/pngjs` | Build / dev / docs | KEEP | 1 |
| `@types/progress` | Build / dev / docs | KEEP | 1 |
| `@types/proxy-from-env` | Build / dev / docs | KEEP | 1 |
| `@types/react` | Build / dev / docs | KEEP | 4 |
| `@types/react-dom` | Build / dev / docs | KEEP | 2 |
| `@types/retry` | Build / dev / docs | KEEP | 1 |
| `@types/semver` | Build / dev / docs | KEEP | 3 |
| `@types/source-map-support` | Build / dev / docs | KEEP | 1 |
| `@types/topojson-client` | Build / dev / docs | KEEP | 1 |
| `@types/topojson-specification` | Build / dev / docs | KEEP | 1 |
| `@types/turndown` | Build / dev / docs | KEEP | 2 |
| `@types/vscode` | Build / dev / docs | KEEP | 1 |
| `@types/which` | Build / dev / docs | KEEP | 1 |
| `@types/ws` | Build / dev / docs | KEEP | 3 |
| `@types/xml2js` | Build / dev / docs | KEEP | 1 |
| `@types/yargs` | Build / dev / docs | KEEP | 1 |
| `@types/yauzl` | Build / dev / docs | KEEP | 1 |
| `@types/yazl` | Build / dev / docs | KEEP | 1 |
| `@typescript-eslint/eslint-plugin` | Build / dev / docs | KEEP | 2 |
| `@typescript-eslint/parser` | Build / dev / docs | KEEP | 2 |
| `@typescript-eslint/utils` | Build / dev / docs | KEEP | 1 |
| `@typescript/native-preview` | Utilities | P3 | 30 |
| `@upstash/redis` | Persistence | P0-2 | 1 |
| `@valibot/to-json-schema` | Build / dev / docs | KEEP | 1 |
| `@vitejs/plugin-basic-ssl` | Build / dev / docs | KEEP | 1 |
| `@vitejs/plugin-react` | Build / dev / docs | KEEP | 1 |
| `@vscode/test-cli` | Build / dev / docs | KEEP | 1 |
| `@vscode/test-electron` | Build / dev / docs | KEEP | 1 |
| `@webgpu/types` | Utilities | P3 | 1 |
| `@wonderwhy-er/desktop-commander` | Browser automation | P0-3 | 1 |
| `@xenova/transformers` | UI / editor | P1-1 | 1 |
| `@xterm/addon-fit` | UI / editor | P1-1 | 1 |
| `@xterm/xterm` | UI / editor | P1-1 | 1 |
| `@zip.js/zip.js` | Utilities | P3 | 3 |
| `acorn` | Build / dev / docs | KEEP | 1 |
| `ai` | AI / providers | P0-1 | 3 |
| `ai-gateway-provider` | AI / providers | P0-1 | 2 |
| `astro` | Build / dev / docs | KEEP | 1 |
| `aws4fetch` | AI / providers | P0-1 | 4 |
| `bonjour-service` | Services / infra | P2-2 | 1 |
| `bun-pty` | Native runtime | P0-5 | 1 |
| `bytenode` | Utilities | P3 | 1 |
| `chart.js` | UI / editor | P1-1 | 1 |
| `chokidar` | Native runtime | P0-5 | 2 |
| `chromium-bidi` | Browser automation | P0-3 | 3 |
| `clipboardy` | Utilities | P3 | 1 |
| `cloudflare` | Services / infra | P2-2 | 1 |
| `codemirror` | UI / editor | P1-1 | 1 |
| `colors` | Utilities | P3 | 1 |
| `commander` | Utilities | P3 | 1 |
| `commonmark` | Build / dev / docs | KEEP | 1 |
| `commonmark-spec` | Build / dev / docs | KEEP | 1 |
| `cross-env` | Build / dev / docs | KEEP | 1 |
| `cross-spawn` | Utilities | P3 | 4 |
| `d3-geo` | UI / editor | P1-1 | 1 |
| `d3-scale` | UI / editor | P1-1 | 1 |
| `debug` | Utilities | P3 | 1 |
| `decimal.js` | Utilities | P3 | 1 |
| `diff` | UI / editor | P1-1 | 8 |
| `dompurify` | UI / editor | P1-1 | 2 |
| `dotenv` | Build / dev / docs | KEEP | 2 |
| `drizzle-kit` | Persistence | P0-2 | 3 |
| `drizzle-orm` | Persistence | P0-2 | 7 |
| `effect` | Effect runtime | P1-0 | 28 |
| `electron` | Desktop | P1-3 | 3 |
| `electron-builder` | Desktop | P1-3 | 1 |
| `electron-context-menu` | Desktop | P1-3 | 1 |
| `electron-log` | Desktop | P1-3 | 1 |
| `electron-store` | Desktop | P1-3 | 1 |
| `electron-updater` | Desktop | P1-3 | 1 |
| `electron-vite` | Desktop | P1-3 | 1 |
| `electron-window-state` | Desktop | P1-3 | 1 |
| `enquirer` | Utilities | P3 | 1 |
| `entities` | Utilities | P3 | 1 |
| `esbuild` | Build / dev / docs | KEEP | 2 |
| `eslint` | Build / dev / docs | KEEP | 2 |
| `eslint-plugin-import` | Build / dev / docs | KEEP | 1 |
| `eslint-plugin-notice` | Build / dev / docs | KEEP | 1 |
| `eslint-plugin-react` | Build / dev / docs | KEEP | 1 |
| `eslint-plugin-react-hooks` | Build / dev / docs | KEEP | 1 |
| `flag-icons` | UI / editor | P1-1 | 1 |
| `formidable` | Utilities | P3 | 1 |
| `fsevents` | Native runtime | P0-5 | 2 |
| `fuzzysort` | UI / editor | P1-1 | 6 |
| `get-east-asian-width` | Utilities | P3 | 1 |
| `get-stream` | Utilities | P3 | 1 |
| `ghostty-web` | Utilities | P3 | 1 |
| `gitlab-ai-provider` | AI / providers | P0-1 | 2 |
| `glob` | Utilities | P3 | 4 |
| `google-auth-library` | AI / providers | P0-1 | 3 |
| `graceful-fs` | Utilities | P3 | 1 |
| `gray-matter` | Build / dev / docs | KEEP | 2 |
| `heap-snapshot-toolkit` | Observability | P2-1 | 1 |
| `hono` | Utilities | P3 | 2 |
| `hono-openapi` | Utilities | P3 | 1 |
| `htmlparser2` | Utilities | P3 | 2 |
| `http-server` | Utilities | P3 | 2 |
| `https-proxy-agent` | Utilities | P3 | 1 |
| `husky` | Build / dev / docs | KEEP | 1 |
| `i18n-iso-countries` | Utilities | P3 | 1 |
| `ignore` | Utilities | P3 | 2 |
| `immer` | Utilities | P3 | 2 |
| `ini` | Build / dev / docs | KEEP | 1 |
| `jarvis` | Browser automation | P0-3 | 1 |
| `jarvis-browser-core` | Utilities | P3 | 13 |
| `javascript-obfuscator` | Build / dev / docs | KEEP | 1 |
| `jest-matcher-utils` | Build / dev / docs | KEEP | 1 |
| `jest-message-util` | Build / dev / docs | KEEP | 1 |
| `jose` | Services / infra | P2-2 | 1 |
| `jpeg-js` | UI / editor | P1-1 | 1 |
| `js-base64` | Utilities | P3 | 2 |
| `json5` | Build / dev / docs | KEEP | 1 |
| `jsonc-parser` | Utilities | P3 | 3 |
| `jsqr` | UI / editor | P1-1 | 1 |
| `katex` | UI / editor | P1-1 | 2 |
| `lang-map` | Utilities | P3 | 1 |
| `luxon` | UI / editor | P1-1 | 5 |
| `marked` | UI / editor | P1-1 | 5 |
| `marked-katex-extension` | UI / editor | P1-1 | 2 |
| `marked-shiki` | UI / editor | P1-1 | 4 |
| `micromark` | Build / dev / docs | KEEP | 1 |
| `micromark-extension-gfm` | Build / dev / docs | KEEP | 1 |
| `mime` | Utilities | P3 | 1 |
| `mime-types` | Utilities | P3 | 3 |
| `minimatch` | Utilities | P3 | 4 |
| `monaco-editor` | UI / editor | P1-1 | 2 |
| `morphdom` | UI / editor | P1-1 | 2 |
| `motion` | UI / editor | P1-1 | 2 |
| `motion-dom` | UI / editor | P1-1 | 1 |
| `motion-utils` | UI / editor | P1-1 | 1 |
| `msedge-tts` | Utilities | P3 | 1 |
| `mysql2` | Persistence | P0-2 | 1 |
| `nitro` | Services / infra | P2-2 | 4 |
| `npm-package-arg` | npm tooling | P0-4 | 3 |
| `open` | Utilities | P3 | 4 |
| `openai` | AI / providers | P0-1 | 1 |
| `opentui-spinner` | TUI | P1-2 | 2 |
| `oxlint` | Build / dev / docs | KEEP | 1 |
| `oxlint-tsgolint` | Build / dev / docs | KEEP | 1 |
| `pacote` | npm tooling | P0-4 | 1 |
| `partial-json` | Utilities | P3 | 1 |
| `peerjs` | UI / editor | P1-1 | 1 |
| `playwright` | Browser automation | P0-3 | 2 |
| `playwright-core` | Utilities | P3 | 4 |
| `pngjs` | UI / editor | P1-1 | 1 |
| `postgres` | Persistence | P0-2 | 1 |
| `prettier` | Build / dev / docs | KEEP | 3 |
| `progress` | Utilities | P3 | 1 |
| `proxy-from-env` | Utilities | P3 | 1 |
| `react` | UI / editor | P1-1 | 4 |
| `react-dom` | UI / editor | P1-1 | 3 |
| `rehype-autolink-headings` | Build / dev / docs | KEEP | 1 |
| `remeda` | UI / editor | P1-1 | 6 |
| `remend` | UI / editor | P1-1 | 2 |
| `remotion` | Utilities | P3 | 1 |
| `retry` | Utilities | P3 | 1 |
| `semver` | npm tooling | P0-4 | 4 |
| `shiki` | UI / editor | P1-1 | 4 |
| `signal-exit` | Utilities | P3 | 1 |
| `socks-proxy-agent` | Utilities | P3 | 1 |
| `solid-js` | UI / editor | P1-1 | 16 |
| `solid-list` | UI / editor | P1-1 | 4 |
| `solid-presence` | UI / editor | P1-1 | 1 |
| `solid-stripe` | Services / infra | P2-2 | 1 |
| `source-map-support` | Utilities | P3 | 1 |
| `sql.js` | Persistence | P0-2 | 1 |
| `ssim.js` | UI / editor | P1-1 | 1 |
| `sst` | Services / infra | P2-2 | 4 |
| `storybook` | Build / dev / docs | KEEP | 1 |
| `storybook-solidjs-vite` | Build / dev / docs | KEEP | 1 |
| `string-width` | Utilities | P3 | 2 |
| `strip-ansi` | UI / editor | P1-1 | 4 |
| `stripe` | Services / infra | P2-2 | 1 |
| `sury` | Utilities | P3 | 1 |
| `tailwindcss` | Utilities | P3 | 3 |
| `terser` | Build / dev / docs | KEEP | 1 |
| `toolbeam-docs-theme` | Utilities | P3 | 1 |
| `topojson-client` | UI / editor | P1-1 | 1 |
| `tree-sitter-bash` | UI / editor | P1-1 | 1 |
| `tree-sitter-powershell` | UI / editor | P1-1 | 1 |
| `turbo` | Build / dev / docs | KEEP | 1 |
| `turndown` | Utilities | P3 | 2 |
| `tw-animate-css` | UI / editor | P1-1 | 2 |
| `typescript` | Build / dev / docs | KEEP | 30 |
| `ulid` | Utilities | P3 | 2 |
| `venice-ai-sdk-provider` | AI / providers | P0-1 | 2 |
| `vite` | Build / dev / docs | KEEP | 10 |
| `vite-plugin-icons-spritesheet` | Build / dev / docs | KEEP | 2 |
| `vite-plugin-javascript-obfuscator` | Build / dev / docs | KEEP | 1 |
| `vite-plugin-solid` | Build / dev / docs | KEEP | 2 |
| `vite-plugin-static-copy` | Build / dev / docs | KEEP | 1 |
| `vscode-jsonrpc` | Build / dev / docs | KEEP | 1 |
| `vscode-languageserver-types` | Build / dev / docs | KEEP | 2 |
| `web-tree-sitter` | UI / editor | P1-1 | 1 |
| `which` | Utilities | P3 | 1 |
| `why-is-node-running` | Observability | P2-1 | 1 |
| `world-atlas` | UI / editor | P1-1 | 1 |
| `wrangler` | Services / infra | P2-2 | 2 |
| `ws` | Utilities | P3 | 4 |
| `xdg-basedir` | Utilities | P3 | 2 |
| `xml2js` | Utilities | P3 | 1 |
| `yaml` | Build / dev / docs | KEEP | 4 |
| `yargs` | Utilities | P3 | 1 |
| `yauzl` | Utilities | P3 | 1 |
| `yazl` | Utilities | P3 | 1 |
| `zod` | Build / dev / docs | KEEP | 8 |
| `zod-openapi` | Build / dev / docs | KEEP | 1 |
| `zod-to-json-schema` | Build / dev / docs | KEEP | 1 |
