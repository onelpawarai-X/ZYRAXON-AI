# Our own libraries

These packages used to be third-party. They are now written and owned by ZYRAXON, live in this repo under `packages/own-*`, and have **zero third-party runtime dependencies**.

Whenever another package becomes ours, it moves from [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) to this list and is removed from the notice file.

Replaced so far: **280** (groups 1–14).

## Group 1 · ai-core

| Replaced | Now ours |
|---|---|
| `@ai-sdk/anthropic` | `@zyraxon-ai/own-*` (packages/own-1) |
| `@ai-sdk/openai` | `@zyraxon-ai/own-*` (packages/own-1) |
| `@ai-sdk/openai-compatible` | `@zyraxon-ai/own-*` (packages/own-1) |
| `@ai-sdk/google` | `@zyraxon-ai/own-*` (packages/own-1) |
| `@ai-sdk/google-vertex` | `@zyraxon-ai/own-*` (packages/own-1) |
| `@ai-sdk/azure` | `@zyraxon-ai/own-*` (packages/own-1) |
| `@ai-sdk/amazon-bedrock` | `@zyraxon-ai/own-*` (packages/own-1) |
| `@ai-sdk/alibaba` | `@zyraxon-ai/own-*` (packages/own-1) |
| `@ai-sdk/cerebras` | `@zyraxon-ai/own-*` (packages/own-1) |
| `@ai-sdk/cohere` | `@zyraxon-ai/own-*` (packages/own-1) |
| `@ai-sdk/deepinfra` | `@zyraxon-ai/own-*` (packages/own-1) |
| `@ai-sdk/gateway` | `@zyraxon-ai/own-*` (packages/own-1) |
| `@ai-sdk/groq` | `@zyraxon-ai/own-*` (packages/own-1) |
| `@ai-sdk/mistral` | `@zyraxon-ai/own-*` (packages/own-1) |
| `@ai-sdk/perplexity` | `@zyraxon-ai/own-*` (packages/own-1) |
| `@ai-sdk/togetherai` | `@zyraxon-ai/own-*` (packages/own-1) |
| `@ai-sdk/vercel` | `@zyraxon-ai/own-*` (packages/own-1) |
| `@ai-sdk/xai` | `@zyraxon-ai/own-*` (packages/own-1) |
| `@ai-sdk/provider` | `@zyraxon-ai/own-*` (packages/own-1) |
| `@ai-sdk/provider-utils` | `@zyraxon-ai/own-*` (packages/own-1) |

## Group 2 · ai-runtime

| Replaced | Now ours |
|---|---|
| `ai` | `@zyraxon-ai/own-*` (packages/own-2) |
| `openai` | `@zyraxon-ai/own-*` (packages/own-2) |
| `@openrouter/ai-sdk-provider` | `@zyraxon-ai/own-*` (packages/own-2) |
| `ai-gateway-provider` | `@zyraxon-ai/own-*` (packages/own-2) |
| `gitlab-ai-provider` | `@zyraxon-ai/own-*` (packages/own-2) |
| `venice-ai-sdk-provider` | `@zyraxon-ai/own-*` (packages/own-2) |
| `@aws-sdk/credential-providers` | `@zyraxon-ai/own-*` (packages/own-2) |
| `aws4fetch` | `@zyraxon-ai/own-*` (packages/own-2) |
| `google-auth-library` | `@zyraxon-ai/own-*` (packages/own-2) |
| `@smithy/eventstream-codec` | `@zyraxon-ai/own-*` (packages/own-2) |
| `@smithy/util-utf8` | `@zyraxon-ai/own-*` (packages/own-2) |
| `@modelcontextprotocol/sdk` | `@zyraxon-ai/own-*` (packages/own-2) |
| `@agentclientprotocol/sdk` | `@zyraxon-ai/own-*` (packages/own-2) |
| `effect` | `@zyraxon-ai/own-*` (packages/own-2) |
| `@effect/platform-node` | `@zyraxon-ai/own-*` (packages/own-2) |
| `@effect/platform-node-shared` | `@zyraxon-ai/own-*` (packages/own-2) |
| `@effect/opentelemetry` | `@zyraxon-ai/own-*` (packages/own-2) |
| `@effect/sql-sqlite-bun` | `@zyraxon-ai/own-*` (packages/own-2) |
| `drizzle-orm` | `@zyraxon-ai/own-*` (packages/own-2) |
| `drizzle-kit` | `@zyraxon-ai/own-*` (packages/own-2) |

## Group 3 · persistence-native

| Replaced | Now ours |
|---|---|
| `sql.js` | `@zyraxon-ai/own-*` (packages/own-3) |
| `@planetscale/database` | `@zyraxon-ai/own-*` (packages/own-3) |
| `mysql2` | `@zyraxon-ai/own-*` (packages/own-3) |
| `postgres` | `@zyraxon-ai/own-*` (packages/own-3) |
| `@duckdb/node-api` | `@zyraxon-ai/own-*` (packages/own-3) |
| `@upstash/redis` | `@zyraxon-ai/own-*` (packages/own-3) |
| `@parcel/watcher` | `@zyraxon-ai/own-*` (packages/own-3) |
| `@parcel/watcher-darwin-arm64` | `@zyraxon-ai/own-*` (packages/own-3) |
| `@parcel/watcher-darwin-x64` | `@zyraxon-ai/own-*` (packages/own-3) |
| `@parcel/watcher-linux-arm64-glibc` | `@zyraxon-ai/own-*` (packages/own-3) |
| `@parcel/watcher-linux-arm64-musl` | `@zyraxon-ai/own-*` (packages/own-3) |
| `@parcel/watcher-linux-x64-glibc` | `@zyraxon-ai/own-*` (packages/own-3) |
| `@parcel/watcher-linux-x64-musl` | `@zyraxon-ai/own-*` (packages/own-3) |
| `@parcel/watcher-win32-arm64` | `@zyraxon-ai/own-*` (packages/own-3) |
| `@parcel/watcher-win32-x64` | `@zyraxon-ai/own-*` (packages/own-3) |
| `fsevents` | `@zyraxon-ai/own-*` (packages/own-3) |
| `chokidar` | `@zyraxon-ai/own-*` (packages/own-3) |
| `@lydell/node-pty` | `@zyraxon-ai/own-*` (packages/own-3) |
| `@lydell/node-pty-darwin-arm64` | `@zyraxon-ai/own-*` (packages/own-3) |
| `@lydell/node-pty-darwin-x64` | `@zyraxon-ai/own-*` (packages/own-3) |

## Group 4 · browser-media

| Replaced | Now ours |
|---|---|
| `@playwright/mcp` | `@zyraxon-ai/own-*` (packages/own-4) |
| `playwright` | `@zyraxon-ai/own-*` (packages/own-4) |
| `playwright-core` | `@zyraxon-ai/own-*` (packages/own-4) |
| `chromium-bidi` | `@zyraxon-ai/own-*` (packages/own-4) |
| `jarvis-browser-core` | `@zyraxon-ai/own-*` (packages/own-4) |
| `@jarvis-browser/test` | `@zyraxon-ai/own-*` (packages/own-4) |
| `@wonderwhy-er/desktop-commander` | `@zyraxon-ai/own-*` (packages/own-4) |
| `@browser-logos/chrome` | `@zyraxon-ai/own-*` (packages/own-4) |
| `@browser-logos/chrome-beta` | `@zyraxon-ai/own-*` (packages/own-4) |
| `@browser-logos/chrome-canary` | `@zyraxon-ai/own-*` (packages/own-4) |
| `@browser-logos/chrome-dev` | `@zyraxon-ai/own-*` (packages/own-4) |
| `@browser-logos/chromium` | `@zyraxon-ai/own-*` (packages/own-4) |
| `@browser-logos/edge` | `@zyraxon-ai/own-*` (packages/own-4) |
| `@browser-logos/firefox` | `@zyraxon-ai/own-*` (packages/own-4) |
| `@browser-logos/firefox-beta` | `@zyraxon-ai/own-*` (packages/own-4) |
| `@browser-logos/firefox-nightly` | `@zyraxon-ai/own-*` (packages/own-4) |
| `@browser-logos/safari` | `@zyraxon-ai/own-*` (packages/own-4) |
| `jsqr` | `@zyraxon-ai/own-*` (packages/own-4) |
| `jpeg-js` | `@zyraxon-ai/own-*` (packages/own-4) |
| `pngjs` | `@zyraxon-ai/own-*` (packages/own-4) |

## Group 5 · npm-process

| Replaced | Now ours |
|---|---|
| `@npmcli/arborist` | `@zyraxon-ai/own-*` (packages/own-5) |
| `@npmcli/config` | `@zyraxon-ai/own-*` (packages/own-5) |
| `pacote` | `@zyraxon-ai/own-*` (packages/own-5) |
| `npm-package-arg` | `@zyraxon-ai/own-*` (packages/own-5) |
| `semver` | `@zyraxon-ai/own-*` (packages/own-5) |
| `cross-spawn` | `@zyraxon-ai/own-*` (packages/own-5) |
| `glob` | `@zyraxon-ai/own-*` (packages/own-5) |
| `minimatch` | `@zyraxon-ai/own-*` (packages/own-5) |
| `mime-types` | `@zyraxon-ai/own-*` (packages/own-5) |
| `mime` | `@zyraxon-ai/own-*` (packages/own-5) |
| `open` | `@zyraxon-ai/own-*` (packages/own-5) |
| `ws` | `@zyraxon-ai/own-*` (packages/own-5) |
| `ignore` | `@zyraxon-ai/own-*` (packages/own-5) |
| `get-stream` | `@zyraxon-ai/own-*` (packages/own-5) |
| `signal-exit` | `@zyraxon-ai/own-*` (packages/own-5) |
| `graceful-fs` | `@zyraxon-ai/own-*` (packages/own-5) |
| `which` | `@zyraxon-ai/own-*` (packages/own-5) |
| `debug` | `@zyraxon-ai/own-*` (packages/own-5) |
| `ms` | `@zyraxon-ai/own-*` (packages/own-5) |
| `retry` | `@zyraxon-ai/own-*` (packages/own-5) |

## Group 6 · ui-reactivity

| Replaced | Now ours |
|---|---|
| `solid-js` | `@zyraxon-ai/own-*` (packages/own-6) |
| `@solidjs/meta` | `@zyraxon-ai/own-*` (packages/own-6) |
| `@solidjs/router` | `@zyraxon-ai/own-*` (packages/own-6) |
| `@solidjs/start` | `@zyraxon-ai/own-*` (packages/own-6) |
| `@kobalte/core` | `@zyraxon-ai/own-*` (packages/own-6) |
| `@solid-primitives/bounds` | `@zyraxon-ai/own-*` (packages/own-6) |
| `@solid-primitives/event-listener` | `@zyraxon-ai/own-*` (packages/own-6) |
| `@solid-primitives/media` | `@zyraxon-ai/own-*` (packages/own-6) |
| `@solid-primitives/resize-observer` | `@zyraxon-ai/own-*` (packages/own-6) |
| `@solid-primitives/event-bus` | `@zyraxon-ai/own-*` (packages/own-6) |
| `@solid-primitives/i18n` | `@zyraxon-ai/own-*` (packages/own-6) |
| `@solid-primitives/scheduled` | `@zyraxon-ai/own-*` (packages/own-6) |
| `@solid-primitives/storage` | `@zyraxon-ai/own-*` (packages/own-6) |
| `@solid-primitives/active-element` | `@zyraxon-ai/own-*` (packages/own-6) |
| `@solid-primitives/audio` | `@zyraxon-ai/own-*` (packages/own-6) |
| `@solid-primitives/scroll` | `@zyraxon-ai/own-*` (packages/own-6) |
| `@solid-primitives/timer` | `@zyraxon-ai/own-*` (packages/own-6) |
| `@solid-primitives/websocket` | `@zyraxon-ai/own-*` (packages/own-6) |
| `solid-list` | `@zyraxon-ai/own-*` (packages/own-6) |
| `solid-presence` | `@zyraxon-ai/own-*` (packages/own-6) |

## Group 7 · ui-components

| Replaced | Now ours |
|---|---|
| `@corvu/drawer` | `@zyraxon-ai/own-*` (packages/own-7) |
| `@dnd-kit/abstract` | `@zyraxon-ai/own-*` (packages/own-7) |
| `@dnd-kit/dom` | `@zyraxon-ai/own-*` (packages/own-7) |
| `@dnd-kit/helpers` | `@zyraxon-ai/own-*` (packages/own-7) |
| `@dnd-kit/solid` | `@zyraxon-ai/own-*` (packages/own-7) |
| `@thisbeyond/solid-dnd` | `@zyraxon-ai/own-*` (packages/own-7) |
| `@tanstack/solid-query` | `@zyraxon-ai/own-*` (packages/own-7) |
| `@tanstack/solid-virtual` | `@zyraxon-ai/own-*` (packages/own-7) |
| `motion` | `@zyraxon-ai/own-*` (packages/own-7) |
| `motion-dom` | `@zyraxon-ai/own-*` (packages/own-7) |
| `motion-utils` | `@zyraxon-ai/own-*` (packages/own-7) |
| `@pierre/diffs` | `@zyraxon-ai/own-*` (packages/own-7) |
| `@pierre/trees` | `@zyraxon-ai/own-*` (packages/own-7) |
| `monaco-editor` | `@zyraxon-ai/own-*` (packages/own-7) |
| `codemirror` | `@zyraxon-ai/own-*` (packages/own-7) |
| `@xterm/addon-fit` | `@zyraxon-ai/own-*` (packages/own-7) |
| `@xterm/xterm` | `@zyraxon-ai/own-*` (packages/own-7) |
| `chart.js` | `@zyraxon-ai/own-*` (packages/own-7) |
| `d3-geo` | `@zyraxon-ai/own-*` (packages/own-7) |
| `d3-scale` | `@zyraxon-ai/own-*` (packages/own-7) |

## Group 8 · ui-content

| Replaced | Now ours |
|---|---|
| `shiki` | `@zyraxon-ai/own-*` (packages/own-8) |
| `@shikijs/stream` | `@zyraxon-ai/own-*` (packages/own-8) |
| `@shikijs/transformers` | `@zyraxon-ai/own-*` (packages/own-8) |
| `marked` | `@zyraxon-ai/own-*` (packages/own-8) |
| `marked-katex-extension` | `@zyraxon-ai/own-*` (packages/own-8) |
| `marked-shiki` | `@zyraxon-ai/own-*` (packages/own-8) |
| `katex` | `@zyraxon-ai/own-*` (packages/own-8) |
| `dompurify` | `@zyraxon-ai/own-*` (packages/own-8) |
| `fuzzysort` | `@zyraxon-ai/own-*` (packages/own-8) |
| `remeda` | `@zyraxon-ai/own-*` (packages/own-8) |
| `luxon` | `@zyraxon-ai/own-*` (packages/own-8) |
| `diff` | `@zyraxon-ai/own-*` (packages/own-8) |
| `strip-ansi` | `@zyraxon-ai/own-*` (packages/own-8) |
| `remend` | `@zyraxon-ai/own-*` (packages/own-8) |
| `morphdom` | `@zyraxon-ai/own-*` (packages/own-8) |
| `turndown` | `@zyraxon-ai/own-*` (packages/own-8) |
| `commonmark` | `@zyraxon-ai/own-*` (packages/own-8) |
| `commonmark-spec` | `@zyraxon-ai/own-*` (packages/own-8) |
| `micromark` | `@zyraxon-ai/own-*` (packages/own-8) |
| `micromark-extension-gfm` | `@zyraxon-ai/own-*` (packages/own-8) |

## Group 9 · tui-cli

| Replaced | Now ours |
|---|---|
| `@opentui/core` | `@zyraxon-ai/own-*` (packages/own-9) |
| `@opentui/solid` | `@zyraxon-ai/own-*` (packages/own-9) |
| `@opentui/keymap` | `@zyraxon-ai/own-*` (packages/own-9) |
| `opentui-spinner` | `@zyraxon-ai/own-*` (packages/own-9) |
| `string-width` | `@zyraxon-ai/own-*` (packages/own-9) |
| `get-east-asian-width` | `@zyraxon-ai/own-*` (packages/own-9) |
| `@clack/prompts` | `@zyraxon-ai/own-*` (packages/own-9) |
| `commander` | `@zyraxon-ai/own-*` (packages/own-9) |
| `yargs` | `@zyraxon-ai/own-*` (packages/own-9) |
| `enquirer` | `@zyraxon-ai/own-*` (packages/own-9) |
| `colors` | `@zyraxon-ai/own-*` (packages/own-9) |
| `clipboardy` | `@zyraxon-ai/own-*` (packages/own-9) |
| `xdg-basedir` | `@zyraxon-ai/own-*` (packages/own-9) |
| `http-server` | `@zyraxon-ai/own-*` (packages/own-9) |
| `why-is-node-running` | `@zyraxon-ai/own-*` (packages/own-9) |
| `source-map-support` | `@zyraxon-ai/own-*` (packages/own-9) |
| `progress` | `@zyraxon-ai/own-*` (packages/own-9) |
| `proxy-from-env` | `@zyraxon-ai/own-*` (packages/own-9) |
| `https-proxy-agent` | `@zyraxon-ai/own-*` (packages/own-9) |
| `socks-proxy-agent` | `@zyraxon-ai/own-*` (packages/own-9) |

## Group 10 · desktop

| Replaced | Now ours |
|---|---|
| `electron` | `@zyraxon-ai/own-*` (packages/own-10) |
| `electron-context-menu` | `@zyraxon-ai/own-*` (packages/own-10) |
| `electron-log` | `@zyraxon-ai/own-*` (packages/own-10) |
| `electron-store` | `@zyraxon-ai/own-*` (packages/own-10) |
| `electron-updater` | `@zyraxon-ai/own-*` (packages/own-10) |
| `electron-window-state` | `@zyraxon-ai/own-*` (packages/own-10) |
| `electron-vite` | `@zyraxon-ai/own-*` (packages/own-10) |
| `electron-builder` | `@zyraxon-ai/own-*` (packages/own-10) |
| `@electron/fuses` | `@zyraxon-ai/own-*` (packages/own-10) |
| `bytenode` | `@zyraxon-ai/own-*` (packages/own-10) |
| `@zip.js/zip.js` | `@zyraxon-ai/own-*` (packages/own-10) |
| `sql.js` | `@zyraxon-ai/own-*` (packages/own-10) |
| `jsonc-parser` | `@zyraxon-ai/own-*` (packages/own-10) |
| `msedge-tts` | `@zyraxon-ai/own-*` (packages/own-10) |
| `ws` | `@zyraxon-ai/own-*` (packages/own-10) |
| `@types/ws` | `@zyraxon-ai/own-*` (packages/own-10) |
| `@playwright/test` | `@zyraxon-ai/own-*` (packages/own-10) |
| `playwright` | `@zyraxon-ai/own-*` (packages/own-10) |
| `chromium-bidi` | `@zyraxon-ai/own-*` (packages/own-10) |
| `@playwright/mcp` | `@zyraxon-ai/own-*` (packages/own-10) |

## Group 11 · observability

| Replaced | Now ours |
|---|---|
| `@opentelemetry/api` | `@zyraxon-ai/own-*` (packages/own-11) |
| `@opentelemetry/context-async-hooks` | `@zyraxon-ai/own-*` (packages/own-11) |
| `@opentelemetry/exporter-trace-otlp-http` | `@zyraxon-ai/own-*` (packages/own-11) |
| `@opentelemetry/sdk-trace-base` | `@zyraxon-ai/own-*` (packages/own-11) |
| `@opentelemetry/sdk-trace-node` | `@zyraxon-ai/own-*` (packages/own-11) |
| `@opentelemetry/api-logs` | `@zyraxon-ai/own-*` (packages/own-11) |
| `@opentelemetry/resources` | `@zyraxon-ai/own-*` (packages/own-11) |
| `@opentelemetry/sdk-logs` | `@zyraxon-ai/own-*` (packages/own-11) |
| `@opentelemetry/sdk-metrics` | `@zyraxon-ai/own-*` (packages/own-11) |
| `@effect/opentelemetry` | `@zyraxon-ai/own-*` (packages/own-11) |
| `@sentry/solid` | `@zyraxon-ai/own-*` (packages/own-11) |
| `@sentry/vite-plugin` | `@zyraxon-ai/own-*` (packages/own-11) |
| `heap-snapshot-toolkit` | `@zyraxon-ai/own-*` (packages/own-11) |
| `why-is-node-running` | `@zyraxon-ai/own-*` (packages/own-11) |
| `debug` | `@zyraxon-ai/own-*` (packages/own-11) |
| `ms` | `@zyraxon-ai/own-*` (packages/own-11) |
| `source-map-support` | `@zyraxon-ai/own-*` (packages/own-11) |
| `@types/source-map-support` | `@zyraxon-ai/own-*` (packages/own-11) |
| `signal-exit` | `@zyraxon-ai/own-*` (packages/own-11) |
| `progress` | `@zyraxon-ai/own-*` (packages/own-11) |

## Group 12 · cloud-devops

| Replaced | Now ours |
|---|---|
| `@aws-sdk/client-athena` | `@zyraxon-ai/own-*` (packages/own-12) |
| `@aws-sdk/client-firehose` | `@zyraxon-ai/own-*` (packages/own-12) |
| `@aws-sdk/client-s3` | `@zyraxon-ai/own-*` (packages/own-12) |
| `@aws-sdk/client-sts` | `@zyraxon-ai/own-*` (packages/own-12) |
| `@azure/identity` | `@zyraxon-ai/own-*` (packages/own-12) |
| `@azure/storage-blob` | `@zyraxon-ai/own-*` (packages/own-12) |
| `@cloudflare/workers-types` | `@zyraxon-ai/own-*` (packages/own-12) |
| `@cloudflare/vite-plugin` | `@zyraxon-ai/own-*` (packages/own-12) |
| `cloudflare` | `@zyraxon-ai/own-*` (packages/own-12) |
| `wrangler` | `@zyraxon-ai/own-*` (packages/own-12) |
| `nitro` | `@zyraxon-ai/own-*` (packages/own-12) |
| `sst` | `@zyraxon-ai/own-*` (packages/own-12) |
| `@planetscale/database` | `@zyraxon-ai/own-*` (packages/own-12) |
| `@upstash/redis` | `@zyraxon-ai/own-*` (packages/own-12) |
| `bonjour-service` | `@zyraxon-ai/own-*` (packages/own-12) |
| `@octokit/rest` | `@zyraxon-ai/own-*` (packages/own-12) |
| `@octokit/graphql` | `@zyraxon-ai/own-*` (packages/own-12) |
| `@octokit/auth-app` | `@zyraxon-ai/own-*` (packages/own-12) |
| `@octokit/auth-oauth-device` | `@zyraxon-ai/own-*` (packages/own-12) |
| `@octokit/webhooks-types` | `@zyraxon-ai/own-*` (packages/own-12) |

## Group 13 · integrations-media

| Replaced | Now ours |
|---|---|
| `@actions/core` | `@zyraxon-ai/own-*` (packages/own-13) |
| `@actions/github` | `@zyraxon-ai/own-*` (packages/own-13) |
| `@actions/artifact` | `@zyraxon-ai/own-*` (packages/own-13) |
| `@slack/bolt` | `@zyraxon-ai/own-*` (packages/own-13) |
| `@stripe/stripe-js` | `@zyraxon-ai/own-*` (packages/own-13) |
| `stripe` | `@zyraxon-ai/own-*` (packages/own-13) |
| `solid-stripe` | `@zyraxon-ai/own-*` (packages/own-13) |
| `jose` | `@zyraxon-ai/own-*` (packages/own-13) |
| `@openauthjs/openauth` | `@zyraxon-ai/own-*` (packages/own-13) |
| `@jsx-email/render` | `@zyraxon-ai/own-*` (packages/own-13) |
| `@jsx-email/all` | `@zyraxon-ai/own-*` (packages/own-13) |
| `@jsx-email/cli` | `@zyraxon-ai/own-*` (packages/own-13) |
| `i18n-iso-countries` | `@zyraxon-ai/own-*` (packages/own-13) |
| `flag-icons` | `@zyraxon-ai/own-*` (packages/own-13) |
| `peerjs` | `@zyraxon-ai/own-*` (packages/own-13) |
| `@xenova/transformers` | `@zyraxon-ai/own-*` (packages/own-13) |
| `web-tree-sitter` | `@zyraxon-ai/own-*` (packages/own-13) |
| `tree-sitter-bash` | `@zyraxon-ai/own-*` (packages/own-13) |
| `tree-sitter-powershell` | `@zyraxon-ai/own-*` (packages/own-13) |
| `@browser-logos/chromium` | `@zyraxon-ai/own-*` (packages/own-13) |

## Group 14 · utilities-a

| Replaced | Now ours |
|---|---|
| `xml2js` | `@zyraxon-ai/own-*` (packages/own-14) |
| `yauzl` | `@zyraxon-ai/own-*` (packages/own-14) |
| `yazl` | `@zyraxon-ai/own-*` (packages/own-14) |
| `formidable` | `@zyraxon-ai/own-*` (packages/own-14) |
| `https-proxy-agent` | `@zyraxon-ai/own-*` (packages/own-14) |
| `socks-proxy-agent` | `@zyraxon-ai/own-*` (packages/own-14) |
| `proxy-from-env` | `@zyraxon-ai/own-*` (packages/own-14) |
| `partial-json` | `@zyraxon-ai/own-*` (packages/own-14) |
| `json5` | `@zyraxon-ai/own-*` (packages/own-14) |
| `ini` | `@zyraxon-ai/own-*` (packages/own-14) |
| `yaml` | `@zyraxon-ai/own-*` (packages/own-14) |
| `gray-matter` | `@zyraxon-ai/own-*` (packages/own-14) |
| `dotenv` | `@zyraxon-ai/own-*` (packages/own-14) |
| `acorn` | `@zyraxon-ai/own-*` (packages/own-14) |
| `entities` | `@zyraxon-ai/own-*` (packages/own-14) |
| `htmlparser2` | `@zyraxon-ai/own-*` (packages/own-14) |
| `jsonc-parser` | `@zyraxon-ai/own-*` (packages/own-14) |
| `ulid` | `@zyraxon-ai/own-*` (packages/own-14) |
| `js-base64` | `@zyraxon-ai/own-*` (packages/own-14) |
| `decimal.js` | `@zyraxon-ai/own-*` (packages/own-14) |
