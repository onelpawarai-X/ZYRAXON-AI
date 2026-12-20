# @zyraxon-ai/own-semver

Replaces [`semver`](https://npmjs.com/semver). Full Semantic Versioning 2.0.0 implementation: versions,
comparators, ranges and the complete functional API.

## Features

- `SemVer` with `compare`, `compareMain`, `comparePre`, `compareBuild`, `inc` (all release types,
  `pre*` identifiers and `identifierBase`).
- `Range`/`Comparator` with caret, tilde, x-ranges, hyphen ranges, comparator sets, `||` unions,
  `includePrerelease`, `intersects`, `minVersion` and `partial`-free strict parsing.
- Functional API: `parse`, `valid`, `clean`, `inc`, `diff`, `major`/`minor`/`patch`/`prerelease`,
  `compare`/`rcompare`/`compareLoose`/`compareBuild`, `sort`/`rsort`, `gt`/`lt`/`eq`/`neq`/`gte`/`lte`,
  `cmp`, `coerce` (ltr/rtl), `satisfies`, `maxSatisfying`, `minSatisfying`, `minVersion`, `validRange`,
  `outside`/`gtr`/`ltr`, `intersects`, `subset`, `simplifyRange`, `parseRange`.
- Strict `MAX_LENGTH`/`MAX_SAFE_INTEGER` guards and correct prerelease precedence
  (`1.0.0-alpha < 1.0.0-alpha.1 < 1.0.0-alpha.beta < 1.0.0-beta.2 < 1.0.0-beta.11 < 1.0.0`).
- `loose` mode accepts `1.2`, `=v1.2.3` and leading zeros; build metadata is ignored for precedence.

## Usage

```ts
import semver from "@zyraxon-ai/own-semver"

semver.satisfies("1.5.0", "^1.2.0")            // true
semver.inc("1.2.3", "premajor", {}, "beta")    // "2.0.0-beta.0"
semver.maxSatisfying(["1.0.0", "1.9.0"], "^1")  // "1.9.0"
new semver.Range("1.2.3 - 2.3.4").format()     // ">=1.2.3 <=2.3.4"
```

## API

| Export | Purpose |
|---|---|
| `SemVer`, `Range`, `Comparator` | Core classes |
| `parse` / `valid` / `clean` / `validRange` | Parsing helpers |
| `inc` / `diff` | Version arithmetic |
| `satisfies` / `maxSatisfying` / `minSatisfying` / `minVersion` | Range matching |
| `intersects` / `subset` / `outside` / `gtr` / `ltr` | Range algebra |
| `coerce` / `simplifyRange` / `parseRange` | Normalisation helpers |
| `compareIdentifiers` / `rcompareIdentifiers` | Prerelease ordering |

## Notes

Invalid input throws `TypeError` in constructors (as the original does) while the functional helpers
return `null`/`false`. Range parsing rejects unknown comparator tokens instead of silently matching
everything, and `subset`/`intersects` are computed from interval bounds rather than sampling.
