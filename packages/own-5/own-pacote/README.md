# @zyraxon-ai/own-pacote

Replaces [`pacote`](https://npmjs.com/pacote). Registry fetching with integrity verification, caching,
offline mode, retries and metrics.

## Features

- `Fetcher.packument(name)` with ETag/Last-Modified revalidation, `preferOffline`/`preferOnline`,
  offline reads and `ENOTCACHED` errors.
- `Fetcher.manifest(spec)` resolving versions/ranges/tags through `own-npa` + `own-semver`
  (`ETARGET` when nothing satisfies), plus file/directory manifests.
- `Fetcher.tarball(url, { integrity })` with SRI verification (`sha512`/`sha256`/`sha1`, base64 or hex),
  content-addressed cache and `EINTEGRITY` on mismatch.
- `Fetcher.fetch(spec)` returning manifest + tarball, `clearCache()`, and per-fetcher `metrics`
  (requests, hits, misses, revalidations, bytes, retries, errors).
- Tarball tooling: `createTarball`, `readTarball`, `extractTarball` (with `strip`, symlink handling and
  zip-slip protection), `readManifest`, `pack`, `integrityOf`, `shasumOf`, `verifyIntegrity`.
- Exponential-backoff retries for 5xx/network failures and `AbortSignal` support.

## Usage

```ts
import { Fetcher, extractTarball } from "@zyraxon-ai/own-pacote"

const fetcher = new Fetcher({ registry: "https://registry.npmjs.org/", cache: "/tmp/zcache" })
const { manifest, tarball } = await fetcher.fetch("lodash@^4.17.0")
extractTarball(tarball, "/tmp/lodash", { strip: 1 })
console.log(manifest.version, fetcher.metrics)
```

## API

| Export | Purpose |
|---|---|
| `Fetcher` | `packument`, `manifest`, `tarball`, `fetch`, `clearCache`, `metrics` |
| `extractTarball` / `readTarball` / `createTarball` | Tar + gzip handling |
| `readManifest` / `pack` | Manifest and packing helpers |
| `pickVersion` | Range/tag resolution |
| `verifyIntegrity` / `integrityOf` / `shasumOf` | Integrity helpers |
| `PacoteError` | Structured errors (`E404`, `ETARGET`, `EINTEGRITY`, `ENOTCACHED`, …) |

## Notes

Cached packuments are written atomically (temp file + rename) and tarballs are cached by URL hash after
integrity checks, so an offline install only needs a warm cache. Extraction rejects absolute paths and
`..` segments.
