# @zyraxon-ai/own-testkit

Runtime-agnostic test utilities for the `own-2` packages. Private (not published); it exists so the
same suites pass under `bun test` **and** `node --test` (through the repository `bun:test` shim).

No third-party dependencies — `node:*` built-ins only.

## Why

The suites are written against `bun:test`, but CI also runs them on Node, where the shim only
provides the basic matchers and none of Bun's globals (`Bun.serve`, `Bun.spawn`, `Bun.sleep`,
`Bun.write`, `Bun.file`). This package supplies the missing pieces so tests exercise **real code
paths** — real sockets, real child processes, real files — on both runtimes.

## `expect`

Jest/Bun-compatible matchers with `.not`, `.resolves` and `.rejects`:

| Group | Matchers |
|---|---|
| Equality | `toBe`, `toEqual`, `toStrictEqual`, `toMatchObject` |
| Truthiness | `toBeTruthy`, `toBeFalsy`, `toBeNull`, `toBeUndefined`, `toBeDefined`, `toBeNaN` |
| Numbers | `toBeGreaterThan`, `toBeGreaterThanOrEqual`, `toBeLessThan`, `toBeLessThanOrEqual`, `toBeCloseTo` |
| Strings / regex | `toContain`, `toMatch`, `toStartWith`, `toEndWith` |
| Collections | `toHaveLength`, `toHaveProperty`, `toContainEqual` |
| Types | `toBeInstanceOf`, `toBeTypeOf` |
| Functions | `toThrow` (message / class / regex), `toHaveBeenCalled`, `toHaveBeenCalledTimes`, `toHaveBeenCalledWith` |
| Asymmetric | `expect.stringContaining`, `expect.stringMatching`, `expect.any`, `expect.anything`, `expect.objectContaining`, `expect.arrayContaining`, `expect.closeTo` |

```ts
import { expect } from "../../testkit/src/index.ts"

expect(value).toBeCloseTo(0.3, 5)
expect(rows).toHaveLength(2)
await expect(client.json("/missing")).rejects.toMatchObject({ status: 404 })
expect(payload).toMatchObject({ access_token: expect.stringContaining("token-") })
```

## `startTestServer`

Real HTTP server on `node:http` (works on Node and Bun), with request recording:

```ts
import { startTestServer } from "../../testkit/src/index.ts"

const server = await startTestServer(async (request) => {
  if (new URL(request.url).pathname === "/v1/chat/completions") return Response.json({ ok: true })
  return new Response("missing", { status: 404 })
})
// server.url  → http://127.0.0.1:<port>
// server.requests / server.seen("/v1") → recorded method, url, headers, parsed body
await server.close()
```

Also exported: `mockApi(handler, { basePath })` (server + `baseURL` + recorded requests), `sseResponse`,
`jsonResponse`, `freePort`, `waitForPort`.

## Process, file and timing helpers

```ts
import { makeTempDir, readFile, runProcess, runtimePath, sleep, waitFor, writeFile } from "../../testkit/src/index.ts"

const dir = makeTempDir("own-example-")
await writeFile(`${dir}/app.ts`, source)
const result = await runProcess(runtimePath, ["app.ts"], { cwd: dir, input: "stdin", timeoutMs: 5_000 })
await waitFor(() => server.requests.length > 0, { timeoutMs: 2_000 })
await sleep(10)
```

`runtimePath` is the runtime executing the suite, so child-process tests spawn `node` under Node and
`bun` under Bun. Tests that execute TypeScript entrypoints build their arguments from the runtime
(`[script]` on Bun, `--experimental-transform-types --import <loader> <script>` on Node).

## Testing

```bash
bun test                                                    # Bun
node --import ../../../scripts/node-test/loader.mjs \
  --experimental-transform-types --test --test-force-exit "test/**/*.test.ts"   # Node
```
