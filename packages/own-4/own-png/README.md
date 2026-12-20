# @zyraxon-ai/own-png

PNG codec plus a from-scratch zlib implementation — the self-owned replacement
for `pngjs`.

## Usage

```ts
import { decode, encode, PNG } from "@zyraxon-ai/own-png"

const image = decode(pngBytes)            // { width, height, data: RGBA, colorType, interlaced, text }
const png = encode(image, { filter: "adaptive", text: { Software: "zyraxon" } })

const legacy = PNG.sync.read(pngBytes)    // pngjs-compatible facade
const bytes = legacy.pack({ filter: "adaptive" })
```

## Coverage

| Feature | Support |
| --- | --- |
| Colour types | 0 (gray), 2 (RGB), 3 (palette + `tRNS`), 4 (gray+alpha), 6 (RGBA) |
| Bit depths | 1, 2, 4, 8, 16 (16-bit is scaled to 8-bit output) |
| Interlacing | Adam7 decode **and** encode |
| Filters | None/Sub/Up/Average/Paeth decode; adaptive filter selection on encode |
| Ancillary chunks | `tEXt`, `gAMA`, `PLTE`, `tRNS` |
| zlib | inflate (stored/fixed/dynamic Huffman) and deflate (LZ77 + fixed Huffman, stored fallback) |

## API

* `decode(buffer): PngImage` — validates signature, chunk CRCs, dimensions.
* `encode({ width, height, data }, options)` — options: `colorType`
  (`0|2|6`, auto-detected from alpha), `filter` (`"none"|"adaptive"`),
  `interlace`, `level`, `text`, `gamma`.
* `PNG` — class with `sync.read`/`sync.write` and callback-based `parse`.
* `zlibInflate`, `zlibDeflate`, `inflateRaw`, `deflateRaw`, `crc32`, `adler32`.

## Design notes

* The zlib implementation is ours end to end: canonical Huffman decoding,
  dynamic block headers with 16/17/18 repeat codes, and an LZ77 encoder with
  hash chains that falls back to stored blocks when compression does not pay off.
* Errors are explicit (`not a PNG file`, `CRC mismatch in PNG chunk IDAT`,
  `invalid PNG filter type`) so corrupt uploads fail loudly.

## Tests

`bun test` — known CRC-32/Adler-32 vectors, deflate/inflate round-trips
(including 90 KB dynamic-Huffman streams cross-checked against `node:zlib`),
RGBA/RGB/gray/interlaced round-trips, palette + `tRNS`, 16-bit and 1/2/4-bit
grayscale, corrupt-input errors, the pngjs facade, and a real Chromium
screenshot decode + lossless re-encode.
