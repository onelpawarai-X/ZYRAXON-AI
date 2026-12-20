# @zyraxon-ai/own-test-runner

**Test runner** — replaces `@playwright/test`.

Registry-based runner with hooks, retries, timeouts, sharding, reporters and browser-aware assertions.

## Highlights

- `test`/`describe`/`beforeEach`/`afterEach` with nested suite hooks
- Retries with flaky reporting, per-test timeouts and `bail`
- Grep, tag filtering and deterministic sharding
- JSON and list reporters; locator/page matchers (`toBeVisible`, `toHaveText`, `toHaveURL`)

## Usage

```ts
import { test, expect, run } from '@zyraxon-ai/own-test-runner'

test('home page renders', async () => {
  await expect(page).toHaveURL(/example\.com/)
  await expect(page.locator('h1')).toHaveText('Welcome')
})

const summary = await run({ retries: 1, shard: { index: 1, total: 2 }, reporter: jsonReporter('results.json') })
if (!summary.ok) process.exit(1)
```

## API

`test`, `describe`, `beforeEach`, `afterEach`, `run`, `expect`, `jsonReporter`, `listReporter`, `registry`, `resetRegistry`.

## Design notes

- Hook failures fail the test and are retried like test failures.
- `expect(...).not` inverts matchers, including async locator matchers.

## Testing

```sh
bun test          # behavioural tests, real code paths (no mocks of this package)
bun run typecheck # tsc --noEmit
```

Zero external runtime dependencies. Typed end to end; every subsystem exposes counters through a `metrics` object for observability.
