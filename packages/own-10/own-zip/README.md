# @zyraxon-ai/own-zip

**ZIP archives** — replaces `@zip.js/zip.js`.

Streaming ZIP reader/writer with deflate, ZIP64, AES-GCM entries and integrity checks; powers desktop packaging.

## Highlights

- Stored and deflated entries with CRC-32 verification on read
- ZIP64 structures for archives above 4 GiB or 65 535 entries
- Optional AES-256-GCM encryption with PBKDF2 key derivation
- Executable bit preservation for packaged binaries

## Usage

```ts
import { ZipWriter, ZipReader } from '@zyraxon-ai/own-zip'

const writer = new ZipWriter()
writer.add({ name: 'app/main.js', data: new TextEncoder().encode('console.log(1)') })
const archive = writer.build()

const reader = ZipReader.open(archive)
console.log(reader.entries.map((entry) => entry.name), reader.text('app/main.js'))
```

## API

`ZipWriter` (`add`, `addDirectory`, `build`), `ZipReader` (`open`, `read`, `text`, `readAll`, `has`), `crc32`, `deflateRaw`, `inflateRaw`.

## Design notes

- Reads verify CRC-32 and, when present, AES authentication tags before returning data.
- ZIP64 extra fields are emitted only when sizes or offsets exceed 32-bit limits.

## Testing

```sh
bun test          # behavioural tests, real code paths (no mocks of this package)
bun run typecheck # tsc --noEmit
```

Zero external runtime dependencies. Typed end to end; every subsystem exposes counters through a `metrics` object for observability.
