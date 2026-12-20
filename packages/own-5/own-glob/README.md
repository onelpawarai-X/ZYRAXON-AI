# @zyraxon-ai/own-glob

Replaces [`glob`](https://npmjs.com/glob). Async, sync and streaming filesystem globbing built on
`@zyraxon-ai/own-minimatch`.

## Features

- `glob`, `globSync`, `globStream`/`globIterate` and the `Glob` class (`walk`, `walkSync`, `stream`, `hasMagic`).
- `**`, braces, character classes, extglobs and negation via `own-minimatch`.
- Options: `cwd`, `ignore`, `dot`, `nodir`, `follow`, `absolute`, `mark`, `maxDepth`, `signal`,
  `withFileTypes`/`stat` (returns `GlobEntry` with `isFile`/`isDirectory`/`isSymbolicLink`/`relative`),
  `nocase`, `matchBase`, `nounique`, `nosort`.
- Symlink following with realpath cycle detection, directory pruning through partial matching,
  `AbortSignal` cancellation (`GlobAbortError`) and sorted, de-duplicated output.

## Usage

```ts
import glob from "@zyraxon-ai/own-glob"

const files = await glob("src/**/*.ts", { ignore: ["**/*.test.ts"] })
for await (const file of glob.stream("**/*.md")) console.log(file)
const entries = await glob("*", { withFileTypes: true })
```

## API

| Export | Purpose |
|---|---|
| `default` / `glob(pattern, options)` | Async walk |
| `globSync` / `globStream` / `globIterate` | Sync and streaming variants |
| `Glob` | Class with `walk`, `walkSync`, `stream`, `hasMagic` |
| `GlobEntry` | Rich result object |
| `GlobError` / `GlobAbortError` | Structured errors |

## Notes

Results are relative to `cwd` unless `absolute: true`. Dotfiles are skipped unless `dot: true`, ignored
directories are pruned early, and symlinked directories are never traversed unless `follow: true`.
