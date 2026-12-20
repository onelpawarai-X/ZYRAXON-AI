# Own-Stack Build Assignments — 15 sub-agents × 20 packages

> Each agent owns its group, works in its own git worktree/branch, and builds advanced replacements under `packages/own/<group>/`. Read `docs/OWN-STACK.md` first.

## Agent `1-ai-core` — 20 packages

1. `@ai-sdk/anthropic`
2. `@ai-sdk/openai`
3. `@ai-sdk/openai-compatible`
4. `@ai-sdk/google`
5. `@ai-sdk/google-vertex`
6. `@ai-sdk/azure`
7. `@ai-sdk/amazon-bedrock`
8. `@ai-sdk/alibaba`
9. `@ai-sdk/cerebras`
10. `@ai-sdk/cohere`
11. `@ai-sdk/deepinfra`
12. `@ai-sdk/gateway`
13. `@ai-sdk/groq`
14. `@ai-sdk/mistral`
15. `@ai-sdk/perplexity`
16. `@ai-sdk/togetherai`
17. `@ai-sdk/vercel`
18. `@ai-sdk/xai`
19. `@ai-sdk/provider`
20. `@ai-sdk/provider-utils`

## Agent `2-ai-runtime` — 20 packages

1. `ai`
2. `openai`
3. `@openrouter/ai-sdk-provider`
4. `ai-gateway-provider`
5. `gitlab-ai-provider`
6. `venice-ai-sdk-provider`
7. `@aws-sdk/credential-providers`
8. `aws4fetch`
9. `google-auth-library`
10. `@smithy/eventstream-codec`
11. `@smithy/util-utf8`
12. `@modelcontextprotocol/sdk`
13. `@agentclientprotocol/sdk`
14. `effect`
15. `@effect/platform-node`
16. `@effect/platform-node-shared`
17. `@effect/opentelemetry`
18. `@effect/sql-sqlite-bun`
19. `drizzle-orm`
20. `drizzle-kit`

## Agent `3-persistence-native` — 20 packages

1. `sql.js`
2. `@planetscale/database`
3. `mysql2`
4. `postgres`
5. `@duckdb/node-api`
6. `@upstash/redis`
7. `@parcel/watcher`
8. `@parcel/watcher-darwin-arm64`
9. `@parcel/watcher-darwin-x64`
10. `@parcel/watcher-linux-arm64-glibc`
11. `@parcel/watcher-linux-arm64-musl`
12. `@parcel/watcher-linux-x64-glibc`
13. `@parcel/watcher-linux-x64-musl`
14. `@parcel/watcher-win32-arm64`
15. `@parcel/watcher-win32-x64`
16. `fsevents`
17. `chokidar`
18. `@lydell/node-pty`
19. `@lydell/node-pty-darwin-arm64`
20. `@lydell/node-pty-darwin-x64`

## Agent `4-browser-media` — 20 packages

1. `@playwright/mcp`
2. `playwright`
3. `playwright-core`
4. `chromium-bidi`
5. `jarvis-browser-core`
6. `@jarvis-browser/test`
7. `@wonderwhy-er/desktop-commander`
8. `@browser-logos/chrome`
9. `@browser-logos/chrome-beta`
10. `@browser-logos/chrome-canary`
11. `@browser-logos/chrome-dev`
12. `@browser-logos/chromium`
13. `@browser-logos/edge`
14. `@browser-logos/firefox`
15. `@browser-logos/firefox-beta`
16. `@browser-logos/firefox-nightly`
17. `@browser-logos/safari`
18. `jsqr`
19. `jpeg-js`
20. `pngjs`

## Agent `5-npm-process` — 20 packages

1. `@npmcli/arborist`
2. `@npmcli/config`
3. `pacote`
4. `npm-package-arg`
5. `semver`
6. `cross-spawn`
7. `glob`
8. `minimatch`
9. `mime-types`
10. `mime`
11. `open`
12. `ws`
13. `ignore`
14. `get-stream`
15. `signal-exit`
16. `graceful-fs`
17. `which`
18. `debug`
19. `ms`
20. `retry`

## Agent `6-ui-reactivity` — 20 packages

1. `solid-js`
2. `@solidjs/meta`
3. `@solidjs/router`
4. `@solidjs/start`
5. `@kobalte/core`
6. `@solid-primitives/bounds`
7. `@solid-primitives/event-listener`
8. `@solid-primitives/media`
9. `@solid-primitives/resize-observer`
10. `@solid-primitives/event-bus`
11. `@solid-primitives/i18n`
12. `@solid-primitives/scheduled`
13. `@solid-primitives/storage`
14. `@solid-primitives/active-element`
15. `@solid-primitives/audio`
16. `@solid-primitives/scroll`
17. `@solid-primitives/timer`
18. `@solid-primitives/websocket`
19. `solid-list`
20. `solid-presence`

## Agent `7-ui-components` — 20 packages

1. `@corvu/drawer`
2. `@dnd-kit/abstract`
3. `@dnd-kit/dom`
4. `@dnd-kit/helpers`
5. `@dnd-kit/solid`
6. `@thisbeyond/solid-dnd`
7. `@tanstack/solid-query`
8. `@tanstack/solid-virtual`
9. `motion`
10. `motion-dom`
11. `motion-utils`
12. `@pierre/diffs`
13. `@pierre/trees`
14. `monaco-editor`
15. `codemirror`
16. `@xterm/addon-fit`
17. `@xterm/xterm`
18. `chart.js`
19. `d3-geo`
20. `d3-scale`

## Agent `8-ui-content` — 20 packages

1. `shiki`
2. `@shikijs/stream`
3. `@shikijs/transformers`
4. `marked`
5. `marked-katex-extension`
6. `marked-shiki`
7. `katex`
8. `dompurify`
9. `fuzzysort`
10. `remeda`
11. `luxon`
12. `diff`
13. `strip-ansi`
14. `remend`
15. `morphdom`
16. `turndown`
17. `commonmark`
18. `commonmark-spec`
19. `micromark`
20. `micromark-extension-gfm`

## Agent `9-tui-cli` — 20 packages

1. `@opentui/core`
2. `@opentui/solid`
3. `@opentui/keymap`
4. `opentui-spinner`
5. `string-width`
6. `get-east-asian-width`
7. `@clack/prompts`
8. `commander`
9. `yargs`
10. `enquirer`
11. `colors`
12. `clipboardy`
13. `xdg-basedir`
14. `http-server`
15. `why-is-node-running`
16. `source-map-support`
17. `progress`
18. `proxy-from-env`
19. `https-proxy-agent`
20. `socks-proxy-agent`

## Agent `10-desktop` — 20 packages

1. `electron`
2. `electron-context-menu`
3. `electron-log`
4. `electron-store`
5. `electron-updater`
6. `electron-window-state`
7. `electron-vite`
8. `electron-builder`
9. `@electron/fuses`
10. `bytenode`
11. `@zip.js/zip.js`
12. `sql.js`
13. `jsonc-parser`
14. `msedge-tts`
15. `ws`
16. `@types/ws`
17. `@playwright/test`
18. `playwright`
19. `chromium-bidi`
20. `@playwright/mcp`

## Agent `11-observability` — 20 packages

1. `@opentelemetry/api`
2. `@opentelemetry/context-async-hooks`
3. `@opentelemetry/exporter-trace-otlp-http`
4. `@opentelemetry/sdk-trace-base`
5. `@opentelemetry/sdk-trace-node`
6. `@opentelemetry/api-logs`
7. `@opentelemetry/resources`
8. `@opentelemetry/sdk-logs`
9. `@opentelemetry/sdk-metrics`
10. `@effect/opentelemetry`
11. `@sentry/solid`
12. `@sentry/vite-plugin`
13. `heap-snapshot-toolkit`
14. `why-is-node-running`
15. `debug`
16. `ms`
17. `source-map-support`
18. `@types/source-map-support`
19. `signal-exit`
20. `progress`

## Agent `12-cloud-devops` — 20 packages

1. `@aws-sdk/client-athena`
2. `@aws-sdk/client-firehose`
3. `@aws-sdk/client-s3`
4. `@aws-sdk/client-sts`
5. `@azure/identity`
6. `@azure/storage-blob`
7. `@cloudflare/workers-types`
8. `@cloudflare/vite-plugin`
9. `cloudflare`
10. `wrangler`
11. `nitro`
12. `sst`
13. `@planetscale/database`
14. `@upstash/redis`
15. `bonjour-service`
16. `@octokit/rest`
17. `@octokit/graphql`
18. `@octokit/auth-app`
19. `@octokit/auth-oauth-device`
20. `@octokit/webhooks-types`

## Agent `13-integrations-media` — 20 packages

1. `@actions/core`
2. `@actions/github`
3. `@actions/artifact`
4. `@slack/bolt`
5. `@stripe/stripe-js`
6. `stripe`
7. `solid-stripe`
8. `jose`
9. `@openauthjs/openauth`
10. `@jsx-email/render`
11. `@jsx-email/all`
12. `@jsx-email/cli`
13. `i18n-iso-countries`
14. `flag-icons`
15. `peerjs`
16. `@xenova/transformers`
17. `web-tree-sitter`
18. `tree-sitter-bash`
19. `tree-sitter-powershell`
20. `@browser-logos/chromium`

## Agent `14-utilities-a` — 20 packages

1. `xml2js`
2. `yauzl`
3. `yazl`
4. `formidable`
5. `https-proxy-agent`
6. `socks-proxy-agent`
7. `proxy-from-env`
8. `partial-json`
9. `json5`
10. `ini`
11. `yaml`
12. `gray-matter`
13. `dotenv`
14. `acorn`
15. `entities`
16. `htmlparser2`
17. `jsonc-parser`
18. `ulid`
19. `js-base64`
20. `decimal.js`

## Agent `15-utilities-b` — 20 packages

1. `immer`
2. `@standard-schema/spec`
3. `zod`
4. `zod-openapi`
5. `zod-to-json-schema`
6. `@valibot/to-json-schema`
7. `jsqr`
8. `pngjs`
9. `jpeg-js`
10. `ssim.js`
11. `http-server`
12. `which`
13. `why-is-node-running`
14. `source-map-support`
15. `progress`
16. `retry`
17. `signal-exit`
18. `get-stream`
19. `graceful-fs`
20. `mime`
