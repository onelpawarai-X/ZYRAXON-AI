# @zyraxon-ai/own-ignore

Replaces [`ignore`](https://npmjs.com/ignore). A complete `.gitignore` engine with no dependencies.

## Features

- Full git semantics: negation (`!`), anchoring (`/x`, `a/b`), `**`, `*`, `?`, character classes
  (`[0-9]`, `[!a]`), escaped magic (`\!`, `\#`, `\*`) and unescaped trailing-space trimming.
- Directory-only rules (`build/`) and correct parent-directory exclusion: a negated file cannot be
  resurrected while its parent directory is ignored.
- `test()` distinguishes "ignored" from "re-included", `checkIgnore()` reports the responsible patterns.
- `filter()`, `createFilter()`, `unignore()`, `clear()` and `patterns` introspection.
- `ignorecase` (like `core.ignorecase`) and `allowRelativePaths` options; absolute paths raise a typed
  `IgnoreError` by default.
- Windows separators and `./` prefixes are normalised.

## Usage

```ts
import ignore from "@zyraxon-ai/own-ignore"

const ig = ignore().add(["node_modules/", "*.log", "!important.log", "docs/**/*.md"])
ig.ignores("node_modules/react/index.js") // true
ig.filter(walkedPaths)                    // only non-ignored paths
```

## API

| Export | Purpose |
|---|---|
| `ignore(options?)` / `new Ignore(options?)` | Create a matcher |
| `.add(patterns)` / `.unignore(patterns)` / `.clear()` | Manage rules |
| `.ignores(path)` | Boolean decision |
| `.test(path)` | `{ ignored, unignored }` |
| `.checkIgnore(path)` | Matching patterns or `null` |
| `.filter(paths)` / `.createFilter()` | Bulk filtering |
| `IgnoreError` | Invalid pattern/path errors |

## Notes

Paths are relative to the ignore root and must not be absolute unless `allowRelativePaths` is enabled.
Because the matcher never touches the filesystem, pass a trailing slash (`build/`) when asking about a
directory that is matched by a directory-only rule.
