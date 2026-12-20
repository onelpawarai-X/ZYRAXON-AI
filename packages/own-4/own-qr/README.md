# @zyraxon-ai/own-qr

QR code engine — the self-owned replacement for `jsqr`. Encoder, renderer and a
decoder with Reed-Solomon error correction.

## Usage

```ts
import { encodeText, toPNG, decodePNG, decodeImage, jsQR } from "@zyraxon-ai/own-qr"

const code = encodeText("https://zyraxon.ai", { ecLevel: "Q" })
const png = toPNG(code, { scale: 8, margin: 4 })

const decoded = decodePNG(png)              // { data, version, ecLevel, mask, corrected, location }
jsQR(rgbaBytes, width, height)              // jsQR-compatible (null when not found)
```

## Encoder

* Byte mode, versions 1-10, EC levels L/M/Q/H, automatic smallest-version
  selection, optional forced version/mask, `boostEcc` placeholder.
* Spec-accurate module layout: finders + separators, timing, alignment patterns
  (derived, not tabulated), dark module, format info (BCH 0x537), version info
  for v7+ (BCH 0x1F25), all eight mask patterns with penalty scoring (rules 1-4).
* Reed-Solomon over GF(256) (primitive 0x11D) with interleaved data/EC blocks.
* Rendering: `toRGBA`, `toPNG` (own-png), ASCII `toString`.

## Decoder

* Otsu binarisation with inversion attempts, 1:1:3:1:1 run scanning plus a 7×7
  finder template verification, clustering, orientation classification.
* Version estimation from finder geometry, affine sampling (rotation/scale/shear)
  with a module-size-aware sampling radius, format/version BCH error tolerance.
* De-interleaving per the spec table, Reed-Solomon correction
  (Berlekamp-Massey → Chien → Forney), numeric/alphanumeric/byte/ECI payloads.
* `inspectImage()` exposes the detection pipeline for debugging failed scans.

## Guarantees

* The block table is validated at runtime against the module-derived codeword
  count, so an unsupported layout throws instead of emitting an invalid symbol.
* Encoder capacity checks throw `data too long` / `does not fit` rather than
  truncating payloads.

## Tests

`bun test` — spec table self-consistency (all versions × levels), RS
correction of 1-5 injected errors and rejection beyond capacity, round-trips
across levels/versions/scales/margins/colours, rotation and inversion, damaged
modules corrected via RS, diagnostics, error paths, and a QR rendered and scaled
by Chromium then decoded from the screenshot.
