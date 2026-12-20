# @zyraxon-ai/own-updater

**Auto-updater** — replaces `electron-updater`.

Feed-driven updater with semver gating, staged rollouts, resumable downloads, SHA-512 and Ed25519 verification, install and rollback.

## Highlights

- `latest.yml`/`latest.json` manifests with legacy `path`/`sha512` support
- Deterministic staged rollout bucketing per machine identifier
- Resumable downloads via HTTP Range with progress events
- Checksum plus detached Ed25519 signature verification before install
- Atomic install with previous-version tracking and rollback

## Usage

```ts
import { Updater } from '@zyraxon-ai/own-updater'

const updater = new Updater({
  currentVersion: '1.0.0',
  feedURL: 'https://updates.zyraxon.ai/latest.yml',
  cacheDir: '/var/cache/zyraxon',
  publicKey: process.env.UPDATE_PUBLIC_KEY,
  rolloutId: machineId,
})
if (await updater.checkForUpdates()) {
  const artifact = await updater.download()
  updater.install(artifact, '/opt/zyraxon')
}
```

## API

`Updater` (`checkForUpdates`, `download`, `cancel`, `install`, `rollback`, `getMetrics`), `parseUpdateYaml`, `parseUpdateJson`, `compareSemver`, `satisfies`, `githubFeedURL`, `isRolledOut`.

## Design notes

- Relative artifact URLs resolve against the feed URL.
- Without a configured public key, signed manifests are rejected rather than trusted.
- Downloads are staged as `.part` files and only renamed after verification succeeds.

## Testing

```sh
bun test          # behavioural tests, real code paths (no mocks of this package)
bun run typecheck # tsc --noEmit
```

Zero external runtime dependencies. Typed end to end; every subsystem exposes counters through a `metrics` object for observability.
