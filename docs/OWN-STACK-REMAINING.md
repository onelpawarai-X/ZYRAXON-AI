# Own-stack status and remaining work

Last updated: 2026-12-20

## Done

Groups 1–14 are merged on `main`, with **283 self-owned packages** under
`packages/own-1` … `packages/own-14` (the count includes three extra packages
in groups 2, 3 and 4).

| Group | Area | Packages |
| --- | --- | --- |
| own-1 | AI core providers | 20 |
| own-2 | AI runtime | 21 |
| own-3 | Persistence + native | 21 |
| own-4 | Browser + media | 21 |
| own-5 | npm + process | 20 |
| own-6 | UI reactivity | 20 |
| own-7 | UI components | 20 |
| own-8 | UI content | 20 |
| own-9 | TUI + CLI | 20 |
| own-10 | Desktop | 20 |
| own-11 | Observability | 20 |
| own-12 | Cloud + DevOps | 20 |
| own-13 | Integrations + media | 20 |
| own-14 | Utilities A | 20 |

## Remaining — group 15 only

Group `15-utilities-b` has **20 packages**, none built yet. No worktree exists.

- [ ] `immer`
- [ ] `@standard-schema/spec`
- [ ] `zod`
- [ ] `zod-openapi`
- [ ] `zod-to-json-schema`
- [ ] `@valibot/to-json-schema`
- [ ] `jsqr`
- [ ] `pngjs`
- [ ] `jpeg-js`
- [ ] `ssim.js`
- [ ] `http-server`
- [ ] `which`
- [ ] `why-is-node-running`
- [ ] `source-map-support`
- [ ] `progress`
- [ ] `retry`
- [ ] `signal-exit`
- [ ] `get-stream`
- [ ] `graceful-fs`
- [ ] `mime`

Planned location: `packages/own-15/`, package names `@zyraxon-ai/own-*`,
branch `own-15-utilities-b`, with the same rules as groups 1–14 (zero external
runtime deps, real code, tests, per-package typecheck, README).

## Other pending work (not packages)

- WebSocket event transport (cloud-agent-style token streaming) — the V2 SSE
  projection is already merged; the WebSocket relay is still to do.
- Final production build of `packages/app`.
