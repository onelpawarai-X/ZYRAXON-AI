# @zyraxon-ai/own-remeda

Replacement for [`remeda`](https://www.npmjs.com/package/remeda).

**Functional utilities.** Data-first functional utilities with full type inference.

## Highlights

- `pipe` with overloads up to ten functions, plus `identity`, `constant`, `tap`, `noop`.
- Array helpers: `map`, `filter`, `flatMap`, `groupBy`, `unique`, `uniqueBy`, `chunk`, `partition`, `sortBy`, `zip`, `range`, `first`, `last`, `sumBy`.
- Object helpers: `pick`, `omit`, `mapValues`, `mapKeys`, `merge`, `entries`.
- Predicates: `isTruthy`, `isNullish`, `isDefined`, `isString`, `isNumber`.
- Every helper accepts `readonly T[]` and never mutates its input.

## Usage

```ts
import { pipe, map, filter, groupBy, sumBy } from "@zyraxon-ai/own-remeda"

pipe(
  [1, 2, 3, 4, 5],
  (data) => filter(data, (n) => n % 2 === 1),
  (data) => map(data, (n) => n * 10),
) // [10, 30, 50]

groupBy([{ kind: "a" }, { kind: "b" }, { kind: "a" }], (item) => item.kind)
sumBy([{ n: 1 }, { n: 2 }], (item) => item.n) // 3
```

## API

| Export | Purpose |
| --- | --- |
| `pipe`, `identity`, `tap` | Composition |
| `map`, `filter`, `groupBy`, `unique`, `chunk`, `sortBy` | Collections |
| `pick`, `omit`, `mapValues`, `merge` | Objects |
| `isTruthy`, `isDefined`, `isString` | Predicates |

## Guarantees

- **Zero third-party runtime dependencies.** Only Bun/Node built-ins and `@zyraxon-ai/*` packages.
- **TypeScript-first.** `strict` mode, exported types for every public surface, standalone `tsc --noEmit` typecheck.
- **Tested against real code paths.** `bun test` exercises the implementation, not mocks.

```bash
bun test        # run the package suite
bun run typecheck
```
