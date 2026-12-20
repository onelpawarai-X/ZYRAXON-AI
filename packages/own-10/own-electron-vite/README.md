# @zyraxon-ai/own-electron-vite

**Desktop build tooling** — replaces `electron-vite`.

Config resolution, dependency externalisation, define/env injection, Bun-powered bundling and a restarting dev loop.

## Highlights

- `main`/`preload`/`renderer` targets with sensible formats (ESM/CJS) and targets
- Automatic externalisation of `package.json` dependencies
- `VITE_`/`ZYRAXON_` env injection into `import.meta.env` and `process.env`
- Dev server watches sources and restarts the host process with debouncing

## Usage

```ts
import { ElectronBuilder, defineConfig } from '@zyraxon-ai/own-electron-vite'

export default defineConfig({
  main: { entry: 'src/main.ts' },
  preload: { entry: 'src/preload.ts', format: 'cjs' },
})

await new ElectronBuilder().build(defineConfig({ main: { entry: 'src/main.ts' } }))
```

## API

`resolveConfig`, `defineConfig`, `ElectronBuilder`, `DevServer`, `createDevServer`, `externalPackages`, `envDefines`, `loadPackageJson`.

## Design notes

- A `package.json` with the right `type`/`main` is emitted next to the main bundle.
- Bundler failures surface as errors including the bundler logs; missing entries are warnings.

## Testing

```sh
bun test          # behavioural tests, real code paths (no mocks of this package)
bun run typecheck # tsc --noEmit
```

Zero external runtime dependencies. Typed end to end; every subsystem exposes counters through a `metrics` object for observability.
