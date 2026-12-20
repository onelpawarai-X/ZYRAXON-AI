# @zyraxon-ai/own-jpeg

Baseline JPEG codec — the self-owned replacement for `jpeg-js`.

## Usage

```ts
import { decode, encode, jpeg } from "@zyraxon-ai/own-jpeg"

const image = decode(jpegBytes)                  // { width, height, data: RGBA, components, comments }
const bytes = encode({ width, height, data }, { quality: 90, sampling: "420" })

jpeg.encode({ width, height, data }, 85)         // jpeg-js shaped facade
```

## Decoder

* Baseline / extended sequential (SOF0, SOF1): Huffman DC/AC, restart markers
  (`DRI`/`RSTn`), 1/3/4-component scans, 4:4:4 / 4:2:2 / 4:2:0 sampling,
  nearest-neighbour chroma upsampling, YCbCr→RGB and CMYK/YCCK (Adobe `APP14`).
* Metadata: JFIF density, comments, component count.
* Progressive (SOF2) files are **rejected with a clear error** instead of being
  decoded incorrectly.

## Encoder

* Float DCT (separable, precomputed cosine matrix), standard luminance and
  chrominance quantisation tables scaled by quality (1-100), Annex K Huffman
  tables, byte stuffing, 4:2:0 or 4:4:4 sampling, optional grayscale.

## API

* `decode(buffer, { formatAsRGBA? }): JpegImage`
* `encode({ width, height, data }, { quality?, grayscale?, sampling? }): Uint8Array`
* `jpeg.decode` / `jpeg.encode` (jpeg-js compatible)
* `ZIGZAG`, `STD_LUMINANCE_QUANT`, `STD_CHROMINANCE_QUANT`

## Tests

`bun test` — RGB/4:2:0/grayscale round-trips within lossy tolerance, flat-colour
accuracy, progressive/corrupt-input rejection, the jpeg-js facade, and decoding a
real Chromium JPEG screenshot (colour and dimensions verified).
