# @zyraxon-ai/own-store

**Typed persistent store** — replaces `electron-store`.

JSONC-backed configuration store with schema validation, AES-256-GCM encryption, migrations and atomic writes.

## Highlights

- Schema validation on load and before every write
- AES-256-GCM encryption with scrypt key derivation and auth-tag verification
- Atomic `write → rename` persistence with 0600 permissions
- Dot-path access, migrations, change events and `clearInvalidConfig` recovery

## Usage

```ts
import { createStore } from '@zyraxon-ai/own-store'

const store = createStore({
  name: 'config.json',
  defaults: { theme: 'dark', window: { width: 1024, height: 768 } },
  schema: { type: 'object', properties: { theme: { type: 'string', enum: ['light', 'dark'] } } },
})
store.set('window.width', 1440)
store.onDidChange(({ key, value }) => console.log(key, value))
```

## API

`Store` (`get`, `set`, `has`, `delete`, `clear`, `reload`, `onDidChange`, `onDidAnyChange`), `createStore`, `validate`, `getPath`/`setPath`/`deletePath`.

## Design notes

- Encrypted files are `{ encrypted: "aes-256-gcm", salt, iv, tag, data }`; a wrong key fails authentication.
- Reading tolerates comments and trailing commas; corrupt files throw `StoreError` unless `clearInvalidConfig` is set.

## Testing

```sh
bun test          # behavioural tests, real code paths (no mocks of this package)
bun run typecheck # tsc --noEmit
```

Zero external runtime dependencies. Typed end to end; every subsystem exposes counters through a `metrics` object for observability.
