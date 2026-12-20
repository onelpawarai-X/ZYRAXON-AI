# @zyraxon-ai/own-octokit-webhooks-types

Replaces [`@octokit/webhooks-types`](https://www.npmjs.com/package/@octokit/webhooks-types) · zero runtime dependencies · 9 Bun tests

Typed GitHub webhook payloads plus signature verification and an event dispatcher that runs handlers by event, action or wildcard.

## Why this exists

`@octokit/webhooks-types` is part of the own-stack migration: every runtime dependency must be replaceable by code we control. This package implements the protocol directly (SigV4/Shared Key signing, REST/GraphQL semantics, DNS wire format, config parsing) instead of wrapping the upstream SDK.

## Features

- Payload types for `ping`, `push`, `issues`, `pull_request`, `installation`, `installation_repositories`, `release`, `workflow_run`, `check_run`
- `signPayload`/`verifySignature` implement `x-hub-signature-256` (and legacy sha1) with timing-safe comparison
- `Webhooks` dispatches `event`, `event.action`, `event.a,b` and `*` handlers, collecting handler errors instead of aborting
- `handler()` returns a fetch handler with 202/400/401 statuses; `detectEventName` covers deliveries without the header

## Usage

```ts
import { createWebhooks, verifySignature } from "@zyraxon-ai/own-octokit-webhooks-types";

const webhooks = createWebhooks({ secret: process.env.WEBHOOK_SECRET })
  .on("issues.opened", async ({ payload }) => console.log("new issue", payload.issue?.number))
  .on("*", ({ name }) => console.log("event", name));

Bun.serve({ port: 3000, fetch: webhooks.handler() });
```

## Testing

```bash
bun test        # 9 tests
bun run typecheck
```

Tests exercise real code paths against in-process servers (no mocking of our own modules).

## Notes and gaps

Only the payload types this workspace consumes are modelled; other event types fall back to `WebhookPayloadBase & Record<string, unknown>`.
