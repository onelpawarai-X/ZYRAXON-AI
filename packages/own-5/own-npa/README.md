# @zyraxon-ai/own-npa

Replaces [`npm-package-arg`](https://npmjs.com/npm-package-arg). Parses every npm dependency spec into a
typed, normalised result.

## Features

- Registry specs: bare names, exact versions, ranges, tags and `*`.
- Scoped names with `escapedName` (`@scope%2fname`) for registry URLs.
- Git: `github:`/`gitlab:`/`bitbucket:`/`gist:` shorthands, `user/repo`, `git+ssh://`, `git+https://`,
  `git://`, `ssh://`, `#committish` and `#from..to` ranges, plus hosted metadata (default SSH URL,
  archive tarball, HTTPS URL).
- Remote tarballs (`.tgz`/`.tar.gz`), files, directories (with `file:` save specs relative to `where`).
- `npm:` aliases with a fully parsed `subSpec`, and `workspace:` protocol specs.
- Typed discriminated union (`type`), plus `resolve(name, spec, where)` for split inputs.

## Usage

```ts
import npa from "@zyraxon-ai/own-npa"

const dep = npa("pkg@^1.2.3")
// { type: "range", name: "pkg", fetchSpec: "^1.2.3", saveSpec: "^1.2.3", registry: true }

const git = npa("github:user/repo#main")
// { type: "git", gitCommittish: "main", hosted: { type: "github", ... } }

const alias = npa("alias@npm:real@^2")
// { type: "alias", subSpec: { name: "real", type: "range" } }
```

## API

| Export | Purpose |
|---|---|
| `default` / `npa(spec, where?)` | Parse a full spec |
| `resolve(name, spec, where?)` | Parse a name + spec pair |
| `escapeName` / `unescapeName` | Scoped-name escaping |
| `NpaError` | Invalid spec errors (`code: EINVALIDSPEC`) |

## Notes

Specs beginning with a protocol, URL, path or `npm:`/`workspace:` never carry a name prefix, so
`git+ssh://git@github.com/u/r.git` is not mistaken for a package called `git+ssh://git`. Directory
detection uses the filesystem when the path exists and falls back to extension heuristics.
