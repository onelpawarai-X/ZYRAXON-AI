# @zyraxon-ai/own-builder

**Application packager** — replaces `electron-builder`.

asar archives with per-file integrity, app assembly, fuse patching, zip/dir targets, blockmaps and `latest.yml` publishing metadata.

## Highlights

- asar writer/reader with SHA-256 file and 4 MiB block integrity
- Deterministic artifact naming and `latest.yml` compatible with `@zyraxon-ai/own-updater`
- Blockmap generation for delta downloads
- Fuse patching of the bundled Electron binary during packaging

## Usage

```ts
import { Packager } from '@zyraxon-ai/own-builder'

const result = await new Packager().build({
  appDir: 'dist/app',
  outDir: 'release',
  name: 'ZYRAXON',
  version: '1.2.3',
  platform: 'linux',
  arch: 'x64',
  targets: ['zip'],
  fuses: { RunAsNode: 'disable', OnlyLoadAppFromAsar: 'enable' },
})
console.log(result.artifacts, result.latest)
```

## API

`Packager` (`build`), `createAsar`, `readAsarFile`, `listAsar`, `extractAsar`, `createBlockmap`, `serializeBlockmap`, `parseBlockmap`, `latestYaml`, `artifactName`.

## Design notes

- With asar enabled, files are also copied to `app.asar.unpacked` for native modules and executables.
- asar reads verify both the whole-file hash and every block hash.

## Testing

```sh
bun test          # behavioural tests, real code paths (no mocks of this package)
bun run typecheck # tsc --noEmit
```

Zero external runtime dependencies. Typed end to end; every subsystem exposes counters through a `metrics` object for observability.
