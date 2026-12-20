# @zyraxon-ai/own-minimatch

Replaces [`minimatch`](https://npmjs.com/minimatch). A glob matcher with `**`, braces, extglobs, character
classes, negation and partial matching.

## Features

- `*`, `?`, `**`, character classes (`[a-z]`, `[!a-z]`), escapes and `{a,b}` / `{1..9}` brace expansion.
- Full extglob family: `@(…)`, `?(…)`, `*(…)`, `+(…)`, `!(…)` — including the tricky negation case, which
  excludes the entire remaining segment rather than just the group.
- Gitignore-style negation (`!pattern`, `!!pattern`) without confusing a leading `!(…)` extglob for negation.
- Options: `dot`, `nocase`, `matchBase`, `partial`, `nocomment`, `nonegate`, `noglobstar`, `nobrace`,
  `noext`, `windowsPathsNoEscape`, `preserveMultipleSlashes`.
- `Minimatch` class (`match`, `matchOne`, `makeRe`, `hasMagic`, `set`, `negate`), plus `match`, `filter`,
  `makeRe`, `hasMagic`, `braceExpand`, `escape`, `unescape` and the `GLOBSTAR` symbol.

## Usage

```ts
import { Minimatch, braceExpand } from "@zyraxon-ai/own-minimatch"

new Minimatch("src/**/!(*.test).ts").match("src/lib/util.ts") // true
braceExpand("file{1..3}.txt")                                  // ["file1.txt", "file2.txt", "file3.txt"]
new Minimatch("a/b/c", { partial: true }).match("a/b")         // true
```

## API

| Export | Purpose |
|---|---|
| `Minimatch` | Compiled pattern (`match`, `matchOne`, `makeRe`, `hasMagic`) |
| `match(list, pattern, opts)` / `filter(pattern, opts)` | Bulk helpers |
| `makeRe(pattern, opts)` | Full-path regex (or `false`) |
| `hasMagic(pattern)` | Whether the pattern contains magic |
| `braceExpand(pattern, opts)` | Brace/range expansion |
| `escape` / `unescape` | Metacharacter escaping |
| `GLOBSTAR` | Segment marker used in `set` |

## Notes

Matching is segment-based (`matchOne`), so `**` and `partial` behave exactly like the walking logic in
`@zyraxon-ai/own-glob`. Dotfiles are excluded unless `dot: true`, and `!` is only treated as negation when
it is not immediately followed by `(`.
