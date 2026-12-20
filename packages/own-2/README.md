# Group `2-ai-runtime` — self-owned AI runtime

This group replaces 20 third-party runtime packages with first-party `@zyraxon-ai/own-*` packages.
Every package is TypeScript-first, has **zero third-party runtime dependencies** (Bun/Node built-ins
and other `@zyraxon-ai/*` packages only), ships real tests that exercise real code paths, and
typechecks standalone.

## Package map

| # | Replaced package | Own package | Status |
|---|---|---|---|
| 1 | `ai` | [`own-ai`](./own-ai) | ✅ implemented + tested |
| 2 | `openai` | [`own-openai`](./own-openai) | ✅ implemented + tested |
| 3 | `@openrouter/ai-sdk-provider` | [`own-openrouter`](./own-openrouter) | ✅ implemented + tested |
| 4 | `ai-gateway-provider` | [`own-ai-gateway`](./own-ai-gateway) | ✅ implemented + tested |
| 5 | `gitlab-ai-provider` | [`own-gitlab-ai`](./own-gitlab-ai) | ✅ implemented + tested |
| 6 | `venice-ai-sdk-provider` | [`own-venice-ai`](./own-venice-ai) | ✅ implemented + tested |
| 7 | `@aws-sdk/credential-providers` | [`own-aws-credentials`](./own-aws-credentials) | ✅ implemented + tested |
| 8 | `aws4fetch` | [`own-aws4fetch`](./own-aws4fetch) | ✅ implemented + tested |
| 9 | `google-auth-library` | [`own-google-auth`](./own-google-auth) | ✅ implemented + tested |
| 10 | `@smithy/eventstream-codec` | [`own-eventstream-codec`](./own-eventstream-codec) | ✅ implemented + tested |
| 11 | `@smithy/util-utf8` | [`own-utf8`](./own-utf8) | ✅ implemented + tested |
| 12 | `@modelcontextprotocol/sdk` | [`own-mcp`](./own-mcp) | ✅ implemented + tested |
| 13 | `@agentclientprotocol/sdk` | [`own-acp`](./own-acp) | ✅ implemented + tested |
| 14 | `effect` | [`own-effect`](./own-effect) | ✅ implemented + tested |
| 15 | `@effect/platform-node` | [`own-platform-node`](./own-platform-node) | ✅ implemented + tested |
| 16 | `@effect/platform-node-shared` | [`own-platform-node-shared`](./own-platform-node-shared) | ✅ implemented + tested |
| 17 | `@effect/opentelemetry` | [`own-otel`](./own-otel) | ✅ implemented + tested |
| 18 | `@effect/sql-sqlite-bun` | [`own-sql-sqlite`](./own-sql-sqlite) | ✅ implemented + tested |
| 19 | `drizzle-orm` | [`own-drizzle`](./own-drizzle) | ✅ implemented + tested |
| 20 | `drizzle-kit` | [`own-drizzle-kit`](./own-drizzle-kit) | ✅ implemented + tested |
| — | _(test infrastructure)_ | [`testkit`](./testkit) | ✅ private helper package |

## Layering

```
own-utf8 ─┐
          ├─> own-eventstream-codec
          └─> own-ai (types, streaming, tools, middleware, cache, metrics)
                 ├─> own-openai ──> own-openrouter
                 │            └──> own-venice-ai
                 │            └──> own-ai-gateway
                 └─> own-gitlab-ai

own-aws4fetch ──> own-aws-credentials
own-google-auth (standalone)

own-effect ──> own-platform-node-shared ──> own-platform-node
          ├──> own-sql-sqlite ──> own-drizzle ──> own-drizzle-kit
          └──> own-otel

own-mcp, own-acp (standalone protocol stacks)
```

## What the stack covers

- **Streaming/tool-call runtime** — `own-ai` implements `LanguageModelV3` generation, multi-step tool
  loops, partial JSON object streaming, middleware and usage/cost accounting; `own-openai` and the
  three hosted providers implement that interface over real HTTP + SSE.
- **MCP** — full client/server with tools, resources, prompts, sampling, elicitation and three
  transports (memory, stdio child process, streamable HTTP).
- **Agent Client Protocol** — agent/client roles, sessions, streaming updates, permission prompts,
  cancellation and client-provided fs/terminal capabilities.
- **Effect-style runtime** — typed effects, fibers, scopes, layers, streams, queues, refs, deferreds,
  semaphores, schemas, schedules, metrics and tracing.
- **SQLite + Drizzle-compatible query layer** — tagged-template SQL client with transactions,
  savepoints, migrations and metrics; typed schema/query builder; migration generator/applier.
- **AWS/GCP auth signing** — SigV4 signer + signed fetch + S3 helper, credential provider chain with
  STS AssumeRole, Google service-account JWT/OAuth2/JWKS verification.
- **Cross-cutting** — structured errors everywhere, retries with backoff and `retry-after`, metrics
  hooks, caching (`ResponseCache`, gateway cache headers), and OpenTelemetry-compatible export.
- **Runtime portability** — no Bun-only APIs in `src/` (`Bun.serve`, `Bun.spawn`, `Bun.file`,
  `Bun.write`, `bun:sqlite`); the SQLite driver prefers `bun:sqlite` when present and falls back to
  `node:sqlite`. Every suite runs on both Bun and Node.

## Verify

One command typechecks and tests every package, under Bun or Node:

```bash
bun packages/own-2/run-tests.mjs    # Bun
node packages/own-2/run-tests.mjs   # Node (uses the bun:test shim in scripts/node-test)
```

A single package:

```bash
cd packages/own-2/own-ai
bun test
# or, on Node:
node --import ../../../scripts/node-test/loader.mjs \
  --experimental-transform-types --test --test-force-exit "test/**/*.test.ts"
```

Both runtimes are supported end to end: sources use `node:*` built-ins (`node:http`,
`node:child_process`, `node:sqlite`, `node:crypto`, …) rather than Bun globals, and the suites get
their matchers, HTTP servers, child processes and temp files from [`testkit`](./testkit). The same
matrix runs in CI via `.github/workflows/own-2-ai-runtime.yml` (typecheck job + test job).

## Conventions

- Source in `src/`, tests in `test/index.test.ts`, one `tsconfig.json` per package.
- No third-party runtime dependencies — enforced by `bun run check:deps` in the workflow.
- Every package exposes a README with features, usage and an API table.
- Tests must pass on both runtimes; `packages/own-2/run-tests.mjs` is the single source of truth.
