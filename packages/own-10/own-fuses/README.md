# @zyraxon-ai/own-fuses

**Electron fuse tooling** — replaces `@electron/fuses`.

Reads, plans and patches Electron fuses with verification, plus a default hardening profile for packaged builds.

## Highlights

- Locates the fuse wire by magic marker and validates the fuse count
- Decodes enable/disable/removed/invalid states for every known fuse
- Copies-on-write patching that re-reads and verifies each change
- `hardeningProfile()` disables privileged fuses and enables asar integrity

## Usage

```ts
import { flipFuses, hardeningProfile, readFuses } from '@zyraxon-ai/own-fuses'

const binary = new Uint8Array(await Bun.file('electron').arrayBuffer())
const { fuses } = readFuses(binary)
const profile = hardeningProfile({ RunAsNode: 'disable' })
const patched = flipFuses(binary, Object.entries(profile).map(([fuse, state]) => ({ fuse, state })))
await Bun.write('electron', patched.binary)
```

## API

`findFuseWire`, `readFuses`, `planFuseChanges`, `flipFuses`, `verifyFuses`, `hardeningProfile`, `patchFusesFile`, `FuseV1Options`, `FuseV2Options`.

## Design notes

- Flipping never mutates the input buffer and throws `FuseError` when a fuse is absent.
- `patchFusesFile` is idempotent: a second run reports zero changes.

## Testing

```sh
bun test          # behavioural tests, real code paths (no mocks of this package)
bun run typecheck # tsc --noEmit
```

Zero external runtime dependencies. Typed end to end; every subsystem exposes counters through a `metrics` object for observability.
