# Our own libraries

Every package in this file is written and owned by ZYRAXON, lives under `packages/own-*`, and has no third-party runtime dependency of its own.

**Writing a replacement is not the same as running on it.** A package counts as adopted only when another workspace package declares it as a dependency, and the build stops shipping the package it replaces. The two numbers below are counted from the manifests, not from intention.

| | Count |
|---|---|
| Own packages written | **257** |
| Adopted by the build | **4** |
| Written, not yet adopted | **253** |

`THIRD_PARTY_NOTICES.md` lists what the build still ships from npm. A package moves off that list the moment a swap lands here.

Generate this file with `bun scripts/own-libraries.ts`.

## Adopted by the build

| Ours | Replaces | Import sites left | Group | What it is |
|---|---|---|---|---|
| `own-open` | `open` | 0 | own-5 | Open URLs/files/apps in the platform handler (macOS, Linux, Windows, WSL) with wait/background modes and app discovery |
| `own-strip-ansi` | `strip-ansi` | 0 | own-8 | ANSI/VT escape sequence stripping, measuring and truncation |
| `own-string-width` | `string-width` | 0 | own-9 | Terminal display width with ANSI awareness, grapheme clusters, emoji, width-aware slicing, padding and wrapping |
| `own-ulid` | `ulid` | 0 | own-14 | ULID generation/parsing: Crockford base32, monotonic factory, secure randomness, comparisons |

## Written, not yet adopted

Sorted by how much of the codebase still imports the package each one replaces, so the top of the table is where a swap buys the most.

| Ours | Replaces | Import sites to move | Group | What it is |
|---|---|---|---|---|
| `own-effect` | `effect` | 1630 | own-2 | Effect-style runtime: Effect/Fiber/Scope, Context+Layer, Stream, Queue, Ref, Deferred, Semaphore, Schema, Schedule, metrics and tracing |
| `own-reactive` | `solid-js` | 820 | own-6 | Fine-grained reactive runtime: signals, memos, effects, owners, batching, stores, resources, selectors, array reconciliation, observability metrics |
| `own-drizzle` | `drizzle-orm` | 260 | own-2 | Typed schema, SQL expression builders and query builder for SQLite/Postgres dialects with relations queries and migrations DDL |
| `own-opentui-core` | `@opentui/core` | 121 | own-9 | Terminal UI core: cell buffers, ANSI diff rendering, flex layout, renderables, key/mouse input parsing and renderer loop |
| `own-router` | `@solidjs/router` | 108 | own-6 | Typed router: path matcher with params/wildcards/optional segments, nested layouts, loaders/actions, history adapters, blocking, scroll restoration, preload |
| `own-start` | `@solidjs/start` | 50 | own-6 | SSR/start layer: Web-standard request handler, streaming SSR, hydration payload, signed server functions, islands, middleware, cache headers |
| `own-opentui-solid` | `@opentui/solid` | 49 | own-9 | Reactive TUI bindings: signals, memos, effects, JSX-free h() factory and mounting Solid-style components into the cell renderer |
| `own-primitives` | `@kobalte/core` | 45 | own-6 | Accessible headless component primitives: dialog, popover, menu, listbox, combobox, tabs, accordion, tooltip, switch, slider, checkbox, radio-group, disclosure, toast, progress, focus management |
| `own-electron` | `electron` | 35 | own-10 | Desktop application runtime: lifecycle, windows, web contents, sessions, IPC, menus, tray, dialogs, shell and protocol handlers with a pluggable native driver |
| `own-meta` | `@solidjs/meta` | 34 | own-6 | SSR-safe document head manager: title templates, meta/link/script/style/base, dedupe, priority ordering, escaping, streaming serialization |
| `own-platform-node` | `@effect/platform-node` | 33 | own-2 | Node platform integration: signal-aware runtime, Bun HTTP server with routing/middleware and process/terminal management |
| `own-event-listener` | `@solid-primitives/event-listener` | 27 | own-6 | Typed, target-agnostic event listeners with automatic cleanup, abort-signal support and delegation |
| `own-opentui-keymap` | `@opentui/keymap` | 25 | own-9 | Keybinding engine: modes, layers, multi-key sequences, leaders, conflict detection and help generation |
| `own-mcp` | `@modelcontextprotocol/sdk` | 24 | own-2 | Model Context Protocol client and server: JSON-RPC 2 |
| `own-diffs` | `@pierre/diffs` | 24 | own-7 | Myers/patience diff engine, unified patch parser, word-level diffs and diff view rows |
| `own-query` | `@tanstack/solid-query` | 23 | own-7 | Async query cache with dedupe, retries, invalidation, optimistic mutations, infinite queries and hydration |
| `own-remeda` | `remeda` | 22 | own-8 | Typed functional utilities: pipe, collection, object, string and number helpers |
| `own-ai` | `ai` | 15 | own-2 | Streaming text/tool-call runtime, object generation, embeddings, middleware, provider registry, retries, metrics and caching |
| `own-sst` | `sst` | 15 | own-12 | Infrastructure orchestrator: resource graph with dependency ordering, JSON state with locking, plan/diff, deploy/remove with rollback and secrets |
| `own-yargs` | `yargs` | 15 | own-9 | Argument parser with command modules, positional typing, validation, middleware, strict mode and generated help |
| `own-acp` | `@agentclientprotocol/sdk` | 13 | own-2 | Agent Client Protocol: NDJSON JSON-RPC transport, agent/client roles, sessions, permissions, fs and terminal capabilities |
| `own-fuzzysort` | `fuzzysort` | 13 | own-8 | Fuzzy search with scoring, highlight ranges, keyed objects and caching |
| `own-sortable` | `@thisbeyond/solid-dnd` | 12 | own-7 | Sortable list engine with layout strategies, slot animation and nested sortables |
| `own-resize-observer` | `@solid-primitives/resize-observer` | 11 | own-6 | ResizeObserver primitive with SSR-safe fallback, shared observer registry and size caching |
| `own-diff` | `diff` | 11 | own-8 | Myers diff for chars, words and lines with patches, unified format and apply |
| `own-clack-prompts` | `@clack/prompts` | 10 | own-9 | Interactive prompt primitives: text, password, confirm, select, multiselect, spinner, log and grouping with a testable IO layer |
| `own-media` | `@solid-primitives/media` | 9 | own-6 | Media queries, breakpoint maps, dark-mode, reduced-motion and orientation primitives |
| `own-db` | `sql.js`, `@planetscale/database`, `mysql2`, `postgres`, `@duckdb/node-api`, `@upstash/redis` | 8 | own-3 | Unified persistence core: structured errors, pooling, retries, metrics, SQL utilities, query builder, migrator, query cache and a driver registry over the own persistence drivers |
| `own-shiki` | `shiki` | 8 | own-8 | Grammar-driven syntax highlighter with themes, transformers, incremental and diff highlighting |
| `own-luxon` | `luxon` | 7 | own-8 | Immutable DateTime/Duration/Interval with IANA zones, Intl formatting and parsing |
| `own-aws4fetch` | `aws4fetch` | 6 | own-2 | AWS Signature V4 signer and signed-fetch client with presigning, S3 helpers, retries and clock-skew handling |
| `own-dnd-solid` | `@dnd-kit/solid` | 6 | own-7 | Solid-facing drag-and-drop bindings: sortable lists, overlay state and accessibility props |
| `own-jsonc` | `jsonc-parser` | 6 | own-10 | JSONC parser, scanner, AST, error recovery, formatting, edit operations and JSON pointer queries |
| `own-planetscale` | `@planetscale/database` | 5 | own-3 | PlanetScale serverless HTTP driver: typed casting, prepared statements, transactions/sessions, retries with Retry-After, request timeouts, metrics and a pooled DatabaseDriver adapter |
| `own-motion` | `motion` | 5 | own-7 | High-level animation engine: keyframes, variants, timelines, gestures, layout FLIP and presence orchestration |
| `own-virtual` | `@tanstack/solid-virtual` | 5 | own-7 | Virtualizer core with variable sizes, Fenwick measurement tree, grids, sticky rows and scroll anchoring |
| `own-cloud-planetscale` | `@planetscale/database` | 5 | own-12 | PlanetScale serverless HTTP driver: typed casts, transactions, prepared statements, retries and row streaming |
| `own-cross-spawn` | `cross-spawn` | 5 | own-5 | Portable child-process spawning: shebang handling, PATHEXT resolution, Windows shim quoting and structured ENOENT errors |
| `own-marked` | `marked` | 5 | own-8 | Markdown lexer, parser and renderer with extension API, streaming renderer and metrics |
| `own-utf8` | `@smithy/util-utf8` | 4 | own-2 | UTF-8 encode/decode helpers, byte-length, base64/hex codecs and byte concatenation |
| `own-eventstream-codec` | `@smithy/eventstream-codec` | 4 | own-2 | AWS event-stream (vnd |
| `own-sentry-solid` | `@sentry/solid` | 4 | own-11 | Error tracking client with envelopes, scopes, breadcrumbs, sampling, rate limiting and a Solid-compatible integration layer |
| `own-dnd-dom` | `@dnd-kit/dom` | 4 | own-7 | DOM adapters for the drag engine: pointer/keyboard sensors, draggable bindings, transforms and scroll drivers |
| `own-nitro` | `nitro` | 4 | own-12 | Server toolkit: router, request events, response helpers, storage drivers, cached handlers and a Bun dev/production server |
| `own-storage` | `@solid-primitives/storage` | 3 | own-6 | Reactive storage over pluggable adapters with serialization, cross-tab sync, TTL and quota-safe writes |
| `own-list` | `solid-list` | 3 | own-6 | List controller: roving focus, typeahead, multi-select, wrapping, virtual windowing and aria wiring |
| `own-drizzle-kit` | `drizzle-kit` | 3 | own-2 | Schema diffing and migration toolkit: generate, migrate, push, introspect and check against real databases |
| `own-node-pty` | `@lydell/node-pty`, `bun-pty` | 3 | own-3 | Pseudo-terminal layer: pty allocation via script/winpty with pipe fallback, resize, signals, exit handling, scrollback sessions and output matching |
| `own-octokit-rest` | `@octokit/rest` | 3 | own-12 | GitHub REST client: routing, retries and secondary rate limits, ETag caching, Link pagination, hooks and typed endpoints |
| `own-workers-types` | `@cloudflare/workers-types` | 3 | own-12 | Workers runtime types plus typed helpers: env validation, JSON responses, execution context, cron parsing and queue consumers |
| `own-ws` | `ws` | 3 | own-5 | RFC 6455 WebSocket client and server: handshake, framing, fragmentation, ping/pong, close codes, max payload and deflate |
| `own-semver` | `semver` | 3 | own-5 | Semantic Versioning 2 |
| `own-log` | `electron-log` | 3 | own-10 | Structured logger with scopes, levels, file rotation, console/IPC/file transports, hooks, crash capture and redaction |
| `own-desktop-ws` | `ws` | 3 | own-10 | WebSocket implementation: RFC 6455 handshake, framing, fragmentation, permessage-deflate, backpressure, heartbeats and metrics |
| `own-i18n` | `@solid-primitives/i18n` | 2 | own-6 | Typed i18n: ICU-style interpolation, plural/gender/select rules, locale fallback, reactive dictionaries and formatting |
| `own-otel` | `@effect/opentelemetry` | 2 | own-2 | OpenTelemetry-compatible tracing and metrics: OTLP/HTTP JSON exporters, batching, sampling, W3C context propagation and Effect bridge |
| `own-effect-otel` | `@effect/opentelemetry` | 2 | own-11 | Effect-style telemetry services, layers, span wrappers and metric bridges over the own OTel SDK |
| `own-sentry-vite-plugin` | `@sentry/vite-plugin` | 2 | own-11 | Build plugin that injects release/debug IDs, uploads source maps with retries and reports telemetry |
| `own-sqljs` | `sql.js` | 2 | own-3 | sql |
| `own-watcher` | `@parcel/watcher` | 2 | own-3 | Cross-platform recursive file watcher with glob filtering, debounced batches, polling and fs |
| `own-scale` | `d3-scale` | 2 | own-7 | Continuous, band, point, quantile and threshold scales with own tick and time-interval math |
| `own-monaco` | `monaco-editor` | 2 | own-7 | Code editor core: text buffer, undo/redo, tokenizer, language features, cursors, snippets and view model |
| `own-geo` | `d3-geo` | 2 | own-7 | Geographic projections, stream clipping, graticules and SVG path generation |
| `own-drawer` | `@corvu/drawer` | 2 | own-7 | Headless drawer state machine: snap points, drag physics, focus trap, scroll lock and ARIA wiring |
| `own-dnd-core` | `@dnd-kit/abstract` | 2 | own-7 | Drag-and-drop engine: sensors, collision detection, modifiers, auto-scroll math and announcements |
| `own-npm-config` | `@npmcli/config` | 2 | own-5 | npm configuration loader: npmrc/ini parsing, env and argv precedence, typed definitions, validation and credential lookup |
| `own-glob` | `glob` | 2 | own-5 | Filesystem globbing: async/sync/streaming walks, ignore patterns, dotfiles, symlink following, depth limits and cancellation |
| `own-minimatch` | `minimatch` | 2 | own-5 | Glob matcher: `**`, braces, extglobs, character classes, partial matching, case folding and compiled regexes |
| `own-npa` | `npm-package-arg` | 2 | own-5 | Package spec parser: registry ranges/tags, git, remote tarballs, files, directories, aliases and workspace specs |
| `own-mime-types` | `mime-types` | 2 | own-5 | MIME lookup with charsets, compressibility, content-type and content-disposition header helpers |
| `own-micromark` | `micromark` | 2 | own-8 | Character-code tokenizer producing a markdown token/event stream with extensions |
| `own-turndown` | `turndown` | 2 | own-8 | HTML to Markdown converter with pluggable rules and GFM tables |
| `own-commonmark-spec` | `commonmark-spec` | 2 | own-8 | CommonMark spec example corpus and conformance runner |
| `own-marked-shiki` | `marked-shiki` | 2 | own-8 | Shiki-powered code fence rendering extension for own-marked |
| `own-opentui-spinner` | `opentui-spinner` | 2 | own-9 | Spinner frame engine: presets, deterministic ticker, colour and reduced-motion support |
| `own-stripe` | `stripe` | 2 | own-13 | Stripe API client: form-encoded requests, idempotency keys, retries, auto-pagination, typed resources and webhook signature verification |
| `own-sqlite` | `sql.js` | 2 | own-10 | Embedded SQL engine with a paged storage file, WAL, transactions, indexes, joins, aggregates and prepared statements |
| `own-gray-matter` | `gray-matter` | 2 | own-14 | Front-matter extraction for Markdown with YAML/JSON/TOML engines and stringify/read helpers |
| `own-event-bus` | `@solid-primitives/event-bus` | 1 | own-6 | Typed event bus with sync/async emit, reactive subscriptions, scoping and wildcard listeners |
| `own-presence` | `solid-presence` | 1 | own-6 | Presence state machine for enter/exit animations with injectable timing, stacking and reduced-motion support |
| `own-scheduled` | `@solid-primitives/scheduled` | 1 | own-6 | Debounce, throttle, schedule-once and idle scheduling with cancellation and flush semantics |
| `own-gitlab-ai` | `gitlab-ai-provider` | 1 | own-2 | GitLab Duo chat/agent provider with SSE streaming, workflow agent mode and instance-aware auth |
| `own-sql-sqlite` | `@effect/sql-sqlite-bun` | 1 | own-2 | SQLite SQL client over bun:sqlite/node:sqlite: tagged-template queries, transactions, savepoints, pooling, migrations and metrics |
| `own-google-auth` | `google-auth-library` | 1 | own-2 | Google service-account JWT, OAuth2 refresh, ID-token verification (JWKS), impersonation and authorized fetch |
| `own-redis` | `@upstash/redis` | 1 | own-3 | Redis client: RESP2/RESP3 codec, TCP pipelining, AUTH/HELLO/SELECT, pub/sub, MULTI/EXEC, blocking commands, reconnects, and an Upstash REST client with retries plus a Redis-backed cache adapter |
| `own-trees` | `@pierre/trees` | 1 | own-7 | File tree model: path building, virtual rows, search, selection, keyboard nav and change statuses |
| `own-chart` | `chart.js` | 1 | own-7 | Chart engine: controllers, decimation, hit testing, ticks, tooltips, layout and command-list renderers |
| `own-cloudflare-sdk` | `cloudflare` | 1 | own-12 | Cloudflare API v4 client: zones, DNS (including batch), Workers scripts/routes, KV, R2, Pages, accounts, pagination and rate-limit aware retries |
| `own-bonjour` | `bonjour-service` | 1 | own-12 | mDNS/DNS-SD: wire format codec, responder with probing/announce/goodbye, browser with TTL cache, resolver and service registry |
| `own-upstash-redis` | `@upstash/redis` | 1 | own-12 | Upstash Redis REST client: typed commands, pipelines, transactions, JSON, namespace prefixes and a sliding-window rate limiter |
| `own-octokit-auth-oauth-device` | `@octokit/auth-oauth-device` | 1 | own-12 | GitHub OAuth device flow: code request, polling with slow_down handling, token refresh and revocation |
| `own-octokit-webhooks-types` | `@octokit/webhooks-types` | 1 | own-12 | Webhook payload types plus signature verification, event dispatch, typed handlers and delivery helpers |
| `own-firehose` | `@aws-sdk/client-firehose` | 1 | own-12 | Firehose client: PutRecord/PutRecordBatch with partial-failure retries, stream management and a size/time record batcher |
| `own-octokit-graphql` | `@octokit/graphql` | 1 | own-12 | GitHub GraphQL client: template queries, variables, retries, partial-data errors, rate-limit metadata and cursor pagination |
| `own-athena` | `@aws-sdk/client-athena` | 1 | own-12 | Athena client: start/poll queries, paginated results, typed row mapping, work groups and catalogs over the JSON 1 |
| `own-octokit-auth-app` | `@octokit/auth-app` | 1 | own-12 | GitHub App auth: RS256 app JWTs, cached installation tokens, installation lookup and OAuth user tokens |
| `own-ignore` | `ignore` | 1 | own-5 | Full gitignore engine: negation, anchoring, `**`, character classes, directory-only rules, parent-directory semantics and case folding |
| `own-which` | `which` | 1 | own-5 | Cross-platform PATH resolution with PATHEXT support, executable checks, all-match lookup and caching |
| `own-remend` | `remend` | 1 | own-8 | Repairs incomplete streaming Markdown so partial model output renders safely |
| `own-morphdom` | `morphdom` | 1 | own-8 | Minimal DOM morphing with keyed children, lifecycle hooks and a built-in DOM |
| `own-dompurify` | `dompurify` | 1 | own-8 | HTML sanitizer with allowlists, URL scheme policy, CSS filtering and metrics |
| `own-micromark-extension-gfm` | `micromark-extension-gfm` | 1 | own-8 | GFM constructs (tables, task lists, strikethrough, autolinks, footnotes) for own-micromark |
| `own-katex` | `katex` | 1 | own-8 | TeX math parser and renderer producing HTML and MathML with strictness modes |
| `own-commonmark` | `commonmark` | 1 | own-8 | CommonMark AST parser and HTML/XML renderers with source positions |
| `own-shiki-stream` | `@shikijs/stream` | 1 | own-8 | Incremental streaming syntax highlighting with stable token output for LLM token streams |
| `own-xdg-basedir` | `xdg-basedir` | 1 | own-9 | XDG base directory resolution with platform-aware fallbacks, path helpers and directory creation |
| `own-solid-stripe` | `solid-stripe` | 1 | own-13 | Framework-agnostic Stripe bindings: signals, providers, element lifecycle, payment-intent and checkout-session resources with retry/loading state |
| `own-stripe-js` | `@stripe/stripe-js` | 1 | own-13 | Stripe |
| `own-jose` | `jose` | 1 | own-13 | JOSE/JWT toolkit: JWS (HS/RS/PS/ES/EdDSA), JWE (dir, RSA-OAEP, ECDH-ES, A256KW), JWK/JWKS with caching, claims validation and RFC 7638 thumbprints |
| `own-window-state` | `electron-window-state` | 1 | own-10 | Window bounds persistence with multi-display validation, debounced saves, maximised/fullscreen restore and display change recovery |
| `own-tts` | `msedge-tts` | 1 | own-10 | Edge neural text-to-speech client: token generation, SSML, voice catalogue, streaming audio, reconnects and metrics |
| `own-context-menu` | `electron-context-menu` | 1 | own-10 | Context menu builder for web contents: selection, link, image, editable and spelling actions with localisation and role dispatch |
| `own-store` | `electron-store` | 1 | own-10 | Typed JSON store with schema validation, AES-256-GCM encryption, atomic writes, migrations, dot paths and change watching |
| `own-electron-vite` | `electron-vite` | 1 | own-10 | Electron build tooling: config resolution for main/preload/renderer, dependency externalisation, define/env injection, dev orchestration and hot restart |
| `own-builder` | `electron-builder` | 1 | own-10 | Application packager: asar archives, app assembly, blockmaps, publish metadata, artifact naming and platform targets |
| `own-updater` | `electron-updater` | 1 | own-10 | Auto-updater: feed parsing, semver gating, staged rollout, resumable downloads, checksum and Ed25519 signature verification, rollback |
| `own-entities` | `entities` | 1 | own-14 | HTML/XML entity encode/decode with named map, strict/attribute modes and streaming decoder |
| `own-scroll` | `@solid-primitives/scroll` | 0 | own-6 | Scroll position, direction, progress and boundary detection over any scroll target |
| `own-audio` | `@solid-primitives/audio` | 0 | own-6 | Audio playback controller over an injectable media element: play/pause/seek/rate/volume, buffering and error states |
| `own-bounds` | `@solid-primitives/bounds` | 0 | own-6 | Element bounds tracking with a pluggable observer, derived helpers and change detection |
| `own-timer` | `@solid-primitives/timer` | 0 | own-6 | Interval/timeout primitives with pausing, drift correction and injectable clock |
| `own-websocket` | `@solid-primitives/websocket` | 0 | own-6 | WebSocket client with reconnect/backoff, heartbeats, message queues, backpressure and typed reactive state |
| `own-active-element` | `@solid-primitives/active-element` | 0 | own-6 | Active element tracking, focus-within helpers and focus history |
| `own-testkit` | — | 0 | own-2 | Runtime-agnostic test utilities for the own-2 packages: jest-style matchers, a node:http test server and process helpers |
| `own-platform-node-shared` | `@effect/platform-node-shared` | 0 | own-2 | Shared Node platform services: POSIX path helpers, filesystem, HTTP client (retries, SSE, NDJSON) and command execution |
| `own-aws-credentials` | `@aws-sdk/credential-providers` | 0 | own-2 | AWS credential provider chain: env, ini profiles, web identity, ECS/EC2 metadata, AssumeRole (SigV4-signed STS) with caching |
| `own-runtime-openai` | `openai` | 0 | own-2 | OpenAI (and OpenAI-compatible) API client with chat, responses, embeddings, images, moderation, SSE streaming, retries and error mapping |
| `own-venice-ai` | `venice-ai-sdk-provider` | 0 | own-2 | Venice AI provider: venice_parameters, private/anonymous models, model specs and web-search injection |
| `own-ai-gateway` | `ai-gateway-provider` | 0 | own-2 | Cloudflare AI Gateway provider: gateway URL building, dynamic routing, BYOK headers and universal endpoint |
| `own-openrouter` | `@openrouter/ai-sdk-provider` | 0 | own-2 | OpenRouter language-model provider: routing preferences, usage accounting, model/credit discovery and reasoning extraction |
| `own-cohere` | — | 0 | own-1 | Cohere v2 chat, embed and rerank provider |
| `own-perplexity` | — | 0 | own-1 | Perplexity Sonar provider with citations and search controls |
| `own-xai` | — | 0 | own-1 | xAI Grok provider with live search and reasoning controls |
| `own-vercel` | — | 0 | own-1 | Vercel v0 OpenAI-compatible provider |
| `own-azure` | — | 0 | own-1 | Azure OpenAI provider with deployment routing, api-version and Entra ID auth |
| `own-deepinfra` | — | 0 | own-1 | DeepInfra OpenAI-compatible provider |
| `own-google-vertex` | — | 0 | own-1 | Google Vertex AI provider with service-account OAuth2, regional endpoints and Gemini payloads |
| `own-provider` | — | 0 | own-1 | ZYRAXON own-stack provider specification: model interfaces, errors, registry |
| `own-alibaba` | — | 0 | own-1 | Alibaba DashScope (Qwen) OpenAI-compatible provider |
| `own-amazon-bedrock` | — | 0 | own-1 | Amazon Bedrock Converse/ConverseStream provider with SigV4 signing and event-stream decoding |
| `own-anthropic` | — | 0 | own-1 | Anthropic Messages API provider with tool use, thinking blocks and prompt caching |
| `own-gateway` | — | 0 | own-1 | ZYRAXON AI Gateway provider: provider routing, credits and unified model access |
| `own-openai-compatible` | — | 0 | own-1 | ZYRAXON own-stack OpenAI-compatible chat/embeddings runtime used by every OpenAI-style provider |
| `own-openai` | — | 0 | own-1 | OpenAI provider: Chat Completions, Responses API, embeddings, images, audio |
| `own-provider-utils` | — | 0 | own-1 | ZYRAXON own-stack provider runtime: HTTP with retries/backoff/timeouts, SSE, rate limits, caching, key rotation, token accounting, metrics, schema validation |
| `own-groq` | — | 0 | own-1 | Groq OpenAI-compatible provider with reasoning format and fast inference |
| `own-mistral` | — | 0 | own-1 | Mistral AI provider: chat, embeddings, FIM and model listing |
| `own-cerebras` | — | 0 | own-1 | Cerebras OpenAI-compatible provider |
| `own-google` | — | 0 | own-1 | Google Gemini Generative Language API provider (generateContent/streamGenerateContent, embeddings) |
| `own-togetherai` | — | 0 | own-1 | Together AI OpenAI-compatible provider |
| `own-otel-sdk-logs` | `@opentelemetry/sdk-logs` | 0 | own-11 | Logs SDK: logger provider, batch/simple processors, redaction, sampling and console exporters |
| `own-obs-source-map-types` | `@types/source-map-support` | 0 | own-11 | TypeScript types and runtime guards for source-map-support consumers |
| `own-otel-sdk-trace-node` | `@opentelemetry/sdk-trace-node` | 0 | own-11 | Node/Bun trace provider with auto context manager, default resource, span hooks and flush-on-exit |
| `own-otel-resources` | `@opentelemetry/resources` | 0 | own-11 | Immutable resources with environment, process, host and service detectors plus merge semantics |
| `own-otel-context` | `@opentelemetry/context-async-hooks` | 0 | own-11 | AsyncLocalStorage context manager, immutable context values and binding for async callbacks |
| `own-otel-api` | `@opentelemetry/api` | 0 | own-11 | OpenTelemetry-compatible API: spans, traces, meters, loggers, W3C propagation, baggage, trace state, context registry and no-op implementations |
| `own-obs-source-map-support` | `source-map-support` | 0 | own-11 | VLQ source map decoder, indexed maps, stack trace remapping, cached retrieval and install hook |
| `own-otel-sdk-metrics` | `@opentelemetry/sdk-metrics` | 0 | own-11 | Metrics SDK: meters, counters/gauges/histograms, delta and cumulative temporality, periodic readers and cardinality limits |
| `own-obs-progress` | `progress` | 0 | own-11 | Progress bars with compiled templates, smoothed ETA, throttled stream rendering, multi-bar and metrics |
| `own-obs-why-is-node-running` | `why-is-node-running` | 0 | own-11 | Async resource tracking that explains why a process stays alive, with creation stacks and grouped reports |
| `own-obs-signal-exit` | `signal-exit` | 0 | own-11 | Process exit/signal hook registry with ordering, per-signal filters, async drain and re-emit control |
| `own-otel-api-logs` | `@opentelemetry/api-logs` | 0 | own-11 | Logs API: severity numbers, log records, logger/logger-provider interfaces and no-op implementations |
| `own-obs-debug` | `debug` | 0 | own-11 | Namespaced debug logging with wildcard enable patterns, formatters, colouring, structured JSON, sampling, redaction and injectable sinks |
| `own-otel-sdk-trace` | `@opentelemetry/sdk-trace-base` | 0 | own-11 | Trace SDK: providers, spans, samplers, span limits, batch/simple processors and exporters |
| `own-obs-ms` | `ms` | 0 | own-11 | Duration parsing and formatting with long/short units, clock format, humanized composition and safe fallbacks |
| `own-heap-snapshot` | `heap-snapshot-toolkit` | 0 | own-11 | Heap snapshot capture, streaming analysis, retained-size estimation, leak diffing, thresholds and rotation |
| `own-otel-exporter-otlp` | `@opentelemetry/exporter-trace-otlp-http` | 0 | own-11 | OTLP/HTTP JSON exporter for traces, logs and metrics with gzip, retry, partial-success handling and metrics |
| `own-watcher-darwin-x64` | `@parcel/watcher-darwin-x64` | 0 | own-3 | Platform package for @zyraxon-ai/own-watcher on darwin-x64 |
| `own-watcher-linux-arm64-musl` | `@parcel/watcher-linux-arm64-musl` | 0 | own-3 | Platform package for @zyraxon-ai/own-watcher on linux-arm64-musl |
| `own-fsevents` | `fsevents` | 0 | own-3 | macOS FSEvents-compatible watcher surface with portable fallback: EventEmitter watchers, change flags, event ids and getInfo() |
| `own-node-pty-darwin-arm64` | `@lydell/node-pty-darwin-arm64` | 0 | own-3 | macOS arm64 native pty descriptor for @zyraxon-ai/own-node-pty (spawna/posix_spawna backend selection) |
| `own-watcher-linux-arm64-glibc` | `@parcel/watcher-linux-arm64-glibc` | 0 | own-3 | Platform package for @zyraxon-ai/own-watcher on linux-arm64-glibc |
| `own-watcher-darwin-arm64` | `@parcel/watcher-darwin-arm64` | 0 | own-3 | Platform package for @zyraxon-ai/own-watcher on darwin-arm64 |
| `own-watcher-win32-arm64` | `@parcel/watcher-win32-arm64` | 0 | own-3 | Platform package for @zyraxon-ai/own-watcher on win32-arm64 |
| `own-duckdb` | `@duckdb/node-api` | 0 | own-3 | Embedded analytical SQL engine with a DuckDB-compatible API: typed tables, a SQL parser/planner, WHERE/GROUP BY/HAVING/ORDER BY/LIMIT, aggregates, joins, parameter binding, MVCC-style transactions with savepoints, prepared statements, appenders, snapshots and metrics |
| `own-watcher-win32-x64` | `@parcel/watcher-win32-x64` | 0 | own-3 | Platform package for @zyraxon-ai/own-watcher on win32-x64 |
| `own-node-pty-darwin-x64` | `@lydell/node-pty-darwin-x64` | 0 | own-3 | macOS x64 native pty descriptor for @zyraxon-ai/own-node-pty (spawna/posix_spawna backend selection) |
| `own-watcher-linux-x64-glibc` | `@parcel/watcher-linux-x64-glibc` | 0 | own-3 | Platform package for @zyraxon-ai/own-watcher on linux-x64-glibc |
| `own-chokidar` | `chokidar` | 0 | own-3 | chokidar-compatible watcher: add/change/unlink/addDir/unlinkDir events, glob ignores, depth limits, awaitWriteFinish, atomic writes and ready semantics |
| `own-mysql` | `mysql2` | 0 | own-3 | MySQL/MariaDB wire-protocol client: handshake, mysql_native_password/caching_sha2_password (fast + RSA full auth), text and binary result sets, prepared statements, streaming, pooling, transactions with savepoints, retries and metrics |
| `own-watcher-linux-x64-musl` | `@parcel/watcher-linux-x64-musl` | 0 | own-3 | Platform package for @zyraxon-ai/own-watcher on linux-x64-musl |
| `own-postgres` | `postgres` | 0 | own-3 | PostgreSQL wire-protocol v3 client: startup/SSL, cleartext/MD5/SCRAM-SHA-256 auth, simple and extended queries, prepared statements, LISTEN/NOTIFY, pooling, transactions with savepoints, retries, metrics and tagged-template SQL |
| `own-xterm-fit` | `@xterm/addon-fit` | 0 | own-7 | Fit addon: cell metrics, container measurement and debounced cols/rows proposals |
| `own-dnd-helpers` | `@dnd-kit/helpers` | 0 | own-7 | Pure collection transforms for drag-and-drop: move, swap, insert, sortable index math and tree moves |
| `own-motion-dom` | `motion-dom` | 0 | own-7 | MotionValue, tween/spring/inertia animators, style builders and a single-loop animation scheduler |
| `own-xterm` | `@xterm/xterm` | 0 | own-7 | Terminal emulator core: VT parser, screen buffers, scrollback, SGR colors, wide chars, selection and input encoding |
| `own-codemirror` | `codemirror` | 0 | own-7 | Editor state and transactions: rope document, change sets, history, facets, decorations and commands |
| `own-motion-utils` | `motion-utils` | 0 | own-7 | Easing solvers, unit/color/transform math, clocks and frame schedulers shared by the motion stack |
| `own-azure-blob` | `@azure/storage-blob` | 0 | own-12 | Azure Blob Storage: SharedKey signing, account/service SAS, block blob upload (single and staged), streaming download, listing and metadata |
| `own-wrangler` | `wrangler` | 0 | own-12 | Wrangler replacement: TOML/JSONC config loading with environments, binding resolution, deploy/rollback, secret and KV/D1 commands, type generation |
| `own-sts` | `@aws-sdk/client-sts` | 0 | own-12 | AWS foundation: SigV4 signer/presigner, credential provider chain (env, INI profiles, IMDSv2, ECS, web identity, assume-role), retrying XML/JSON HTTP client and STS client |
| `own-azure-identity` | `@azure/identity` | 0 | own-12 | Azure identity: client secret/certificate, managed identity, Azure CLI, environment, device code and chained credentials with expiry-aware token caching |
| `own-s3` | `@aws-sdk/client-s3` | 0 | own-12 | S3 client: objects, buckets, paginated listing, multipart uploads, presigned URLs, tagging and conditional reads over SigV4 |
| `own-vite-cloudflare` | `@cloudflare/vite-plugin` | 0 | own-12 | Vite plugin that runs a Worker module in dev/preview with bindings, module reloading and asset serving |
| `own-arborist` | `@npmcli/arborist` | 0 | own-5 | Dependency manager: virtual/actual/ideal trees, hoisting and dedupe, lockfile read/write, reify, prune and diff |
| `own-ms` | `ms` | 0 | own-5 | Tiny millisecond conversion: parse and format durations with long/short units, strict validation and overflow safety |
| `own-debug` | `debug` | 0 | own-5 | Namespaced debug logging: DEBUG enable/disable patterns, ANSI colours, formatters, timers and structured JSON mode |
| `own-mime` | `mime` | 0 | own-5 | MIME type database and extension mapping with custom type definitions, charsets and a large built-in extension table |
| `own-get-stream` | `get-stream` | 0 | own-5 | Consume streams into buffers, strings, arrays, array buffers or JSON with max-buffer limits, abort signals and early cleanup |
| `own-signal-exit` | `signal-exit` | 0 | own-5 | Exit/signal hooks: run cleanup on process exit, SIGINT/SIGTERM/SIGHUP/SIGQUIT, uncaught exceptions and unhandled rejections |
| `own-retry` | `retry` | 0 | own-5 | Retry engine: exponential timeouts, forever/max-retry-time strategies, jitter, async-await helpers and abort support |
| `own-graceful-fs` | `graceful-fs` | 0 | own-5 | Retrying fs wrapper: EMFILE/ENFILE/EAGAIN/EBUSY queues, sync and promise APIs, queue metrics and opt-in global patching |
| `own-pacote` | `pacote` | 0 | own-5 | Package fetcher: packuments, manifest picking, tarball streaming, SRI integrity, disk cache with offline mode and tar extract/pack |
| `own-marked-katex` | `marked-katex-extension` | 0 | own-8 | KaTeX math extension for own-marked (inline $ |
| `own-shiki-transformers` | `@shikijs/transformers` | 0 | own-8 | Highlighter transformers: notations, focus, diff, line numbers, trimming, meta highlighting |
| `own-progress` | `progress` | 0 | own-9 | Progress bars with tokenised formats, ETA smoothing, multi-bar support and deterministic rendering |
| `own-socks-proxy-agent` | `socks-proxy-agent` | 0 | own-9 | SOCKS4/4a/5 client with username/password auth, IPv6 targets and tunnelling agent |
| `own-http-server` | `http-server` | 0 | own-9 | Static file server: MIME types, ranges, ETag/304, SPA fallback, CORS, basic auth and traversal protection |
| `own-source-map-support` | `source-map-support` | 0 | own-9 | Source map parsing (VLQ, indexed maps) and stack trace remapping with an installable prepareStackTrace hook |
| `own-commander` | `commander` | 0 | own-9 | Command line framework: typed options, variadic args, subcommands, hooks, help/version output and exit control |
| `own-proxy-from-env` | `proxy-from-env` | 0 | own-9 | Proxy resolution from environment variables including NO_PROXY matching, wildcards, ports and npm aliases |
| `own-https-proxy-agent` | `https-proxy-agent` | 0 | own-9 | HTTP CONNECT tunnelling agent with proxy auth, TLS upgrade and connection metrics |
| `own-enquirer` | `enquirer` | 0 | own-9 | Prompt engine: pluggable prompt types, key-driven state machines, cursor rendering, validation and result mapping |
| `own-why-is-node-running` | `why-is-node-running` | 0 | own-9 | Diagnostics for lingering handles and requests with stack attribution, grouping and human-readable reports |
| `own-clipboardy` | `clipboardy` | 0 | own-9 | Clipboard access across platforms with command backends, OSC 52 terminal fallback and injectable exec for tests |
| `own-colors` | `colors` | 0 | own-9 | ANSI colors with 16/256/truecolor levels, chainable styles, nesting-safe resets, themes and capability detection |
| `own-east-asian-width` | `get-east-asian-width` | 0 | own-9 | Unicode East Asian Width classification with range tables, binary search, fast paths and metrics |
| `own-logo-chrome-dev` | — | 0 | own-4 | Self-owned chrome-dev browser logo package: catalogue metadata, original stylised emblem as SVG and PNG (no third-party assets) |
| `own-desktop-commander` | — | 0 | own-4 | Self-owned desktop commander: sandboxed filesystem operations (atomic writes, paged reads, glob search) and supervised child processes with bounded output, exposed as MCP tools |
| `own-logo-firefox` | — | 0 | own-4 | Self-owned firefox browser logo package: catalogue metadata, original stylised emblem as SVG and PNG (no third-party assets) |
| `own-logo-chromium` | — | 0 | own-4 | Self-owned chromium browser logo package: catalogue metadata, original stylised emblem as SVG and PNG (no third-party assets) |
| `own-logo-chrome-canary` | — | 0 | own-4 | Self-owned chrome-canary browser logo package: catalogue metadata, original stylised emblem as SVG and PNG (no third-party assets) |
| `own-logo-chrome` | — | 0 | own-4 | Self-owned chrome browser logo package: catalogue metadata, original stylised emblem as SVG and PNG (no third-party assets) |
| `own-mcp-browser` | — | 0 | own-4 | Self-owned MCP browser server: JSON-RPC 2 |
| `own-logo-firefox-nightly` | — | 0 | own-4 | Self-owned firefox-nightly browser logo package: catalogue metadata, original stylised emblem as SVG and PNG (no third-party assets) |
| `own-browser` | — | 0 | own-4 | Self-owned browser automation: resilient selectors, actionability retries, parallel tabs, network capture, tracing and artifact collection over CDP |
| `own-logo-safari` | — | 0 | own-4 | Self-owned safari browser logo package: catalogue metadata, original stylised emblem as SVG and PNG (no third-party assets) |
| `own-png` | — | 0 | own-4 | Self-owned PNG codec: chunk parser, all color types/bit depths, Adam7 interlace, adaptive filters, and a from-scratch zlib (inflate + LZ77/fixed-Huffman deflate) |
| `own-logo-chrome-beta` | — | 0 | own-4 | Self-owned chrome-beta browser logo package: catalogue metadata, original stylised emblem as SVG and PNG (no third-party assets) |
| `own-qr` | — | 0 | own-4 | Self-owned QR code engine: spec-accurate encoder (versions 1-10, L/M/Q/H, mask penalty scoring, Reed-Solomon), PNG rendering, and a decoder with adaptive binarisation, finder detection, affine sampling and RS error correction |
| `own-browser-logos` | — | 0 | own-4 | Self-owned browser logo metadata and original stylised emblems: catalogue (vendor, engine, channel, protocols, binaries, ports), UA detection, supersampled RGBA rasteriser, SVG and PNG output |
| `own-jpeg` | — | 0 | own-4 | Self-owned baseline JPEG codec: Huffman decoder with chroma upsampling, restart markers, CMYK/YCCK, plus a float-DCT baseline encoder with quality scaling and 4:2:0/4:4:4 sampling |
| `own-logo-firefox-beta` | — | 0 | own-4 | Self-owned firefox-beta browser logo package: catalogue metadata, original stylised emblem as SVG and PNG (no third-party assets) |
| `own-browser-core` | — | 0 | own-4 | Self-owned browser transport core: RFC 6455 websocket client, Chrome DevTools Protocol client, browser launcher, URL sandbox and metrics |
| `own-playwright` | — | 0 | own-4 | Self-owned Playwright-compatible launcher: browser registry, executable resolution, device descriptors, channels and a real automation CLI |
| `own-browser-test` | — | 0 | own-4 | Self-owned browser testing toolkit: deterministic fixture server, retrying page assertions with diagnostics, scenario harness with failure artifacts and markdown reports, action recorder/replay and an accessibility battery |
| `own-bidi` | — | 0 | own-4 | Self-owned WebDriver BiDi client: session, browsingContext (incl |
| `own-logo-edge` | — | 0 | own-4 | Self-owned edge browser logo package: catalogue metadata, original stylised emblem as SVG and PNG (no third-party assets) |
| `own-desktop-mcp-browser` | `playwright/mcp` | 0 | own-10 | MCP server exposing browser tools over JSON-RPC: navigation, snapshots, clicks, typing, screenshots, tabs and cancellation |
| `own-zip` | `zip.js` | 0 | own-10 | ZIP reader and writer: store/deflate, ZIP64, data descriptors, CRC32, AES-256 and ZipCrypto encryption, streaming entries |
| `own-bytenode` | `bytenode` | 0 | own-10 | V8 code-cache bytecode compiler and loader with a versioned container format, integrity hashes and source-map support |
| `own-desktop-ws-types` | `types/ws` | 0 | own-10 | Type declarations for the WebSocket API surface with type-level conformance tests |
| `own-fuses` | `electron/fuses` | 0 | own-10 | Electron binary fuse reader and writer: header detection, wire decoding, patch planning and post-write verification |
| `own-desktop-playwright` | `playwright` | 0 | own-10 | Browser automation over CDP: browser/context/page/locator APIs, network interception, tracing, screenshots and storage state |
| `own-desktop-bidi` | `chromium-bidi` | 0 | own-10 | WebDriver BiDi client: session framing, module commands, event subscriptions, channel routing and CDP bridging |
| `own-test-runner` | `playwright/test` | 0 | own-10 | Test runner: fixtures, hooks, retries, sharding, workers, projects, reporters, expectations and snapshot assertions |
| `own-partial-json` | `partial-json` | 0 | own-14 | Incremental, tolerant JSON parser for streaming LLM output with best-effort partial results |
| `own-js-base64` | `js-base64` | 0 | own-14 | Base64 codec: UTF-8, URL-safe, unpadded, validation and streaming encoder/decoder |
| `own-dotenv` | `dotenv` | 0 | own-14 |  |
| `own-utilities-proxy-from-env` | `proxy-from-env` | 0 | own-14 | Proxy resolution from HTTP(S)_PROXY/ALL_PROXY/NO_PROXY environment variables |
| `own-yaml` | `yaml` | 0 | own-14 | YAML 1 |
| `own-ini` | `ini` | 0 | own-14 | INI parser/encoder: sections, comments, quoting, duplicate keys, arrays and alignment |
| `own-json5` | `json5` | 0 | own-14 | JSON5 parser/stringifier: comments, unquoted keys, single quotes, hex, Infinity/NaN, trailing commas |
