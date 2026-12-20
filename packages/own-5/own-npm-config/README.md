# @zyraxon-ai/own-npm-config

Replaces [`@npmcli/config`](https://npmjs.com/@npmcli/config). Layered npm configuration with typed
definitions, validation and credential helpers.

## Features

- Loads defaults → global npmrc → user npmrc → project npmrc → `npm_config_*` env → argv (later wins).
- Full npmrc/ini parsing: comments, quoted values, `key[]=` arrays and `${ENV}` interpolation.
- Typed definitions (String, Number, Boolean, Path, URL, SemVer, List, Null) with coercion and
  warnings instead of silent corruption. `strict` mode promotes unknown keys to errors.
- Argv support: `--key=value`, `--key value`, `--no-key`, short flags.
- `flatten()`, `toJSON()`, `toIni()`, `save("user" | "project" | "global")`.
- Scoped registries (`@scope:registry`) via `registryFor(name)`.
- npm-compatible nerf-dart credentials: `getCredentialsByURI`, `setCredentialsByURI`,
  `clearCredentialsByURI` (tokens, `_auth`, username/password, email).

## Usage

```ts
import { createConfig, getCredentialsByURI } from "@zyraxon-ai/own-npm-config"

const config = createConfig({ argv: process.argv.slice(2) })
config.get("registry")            // "https://registry.npmjs.org/"
config.registryFor("@scope/pkg")  // scoped registry if configured
getCredentialsByURI(config, "https://registry.npmjs.org/")
```

## API

| Export | Purpose |
|---|---|
| `default` / `createConfig(options)` | Construct and load a `Config` |
| `Config` | `load`, `get`, `set`, `delete`, `flatten`, `toIni`, `save`, `registryFor` |
| `definitions` | Built-in typed definitions |
| `getCredentialsByURI` / `setCredentialsByURI` / `clearCredentialsByURI` | Registry credentials |
| `parseIni` / `stringifyIni` | npmrc codec |
| `ConfigError` | Configuration errors |

## Notes

Invalid values are reported in `warnings` and leave the previous (default or lower-layer) value intact,
so a typo never silently disables TLS or a retry policy. `sourceOf(key)` exposes which layer won.
