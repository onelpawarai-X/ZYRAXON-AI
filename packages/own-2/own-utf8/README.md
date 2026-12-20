# @zyraxon-ai/own-utf8

Replaces `@smithy/util-utf8`. UTF-8 encode/decode helpers, byte length, base64/hex codecs,
byte concatenation and a streaming decoder.

## Features

- `toUtf8` / `fromUtf8` (BOM-stripping), `toUint8Array`, `utf8Length`, `isValidUtf8`.
- Base64 and base64url encode/decode (`toBase64`, `fromBase64`, `toBase64Url`, `fromBase64Url`).
- Hex codecs (`toHex`, `fromHex`) and byte helpers (`concatBytes`, `equalsBytes`).
- `Utf8StreamDecoder` for chunked decoding without splitting multi-byte sequences.

## Usage

```ts
import { fromBase64, toBase64, toUtf8, utf8Length } from "@zyraxon-ai/own-utf8"

const bytes = toUtf8("héllo")
console.log(utf8Length("héllo")) // 6
console.log(fromBase64(toBase64(bytes))) // "héllo"
```

## API

| Export | Purpose |
|---|---|
| `toUtf8`, `fromUtf8`, `toUint8Array`, `utf8Length`, `isValidUtf8` | UTF-8 helpers |
| `toBase64`, `fromBase64`, `toBase64Url`, `fromBase64Url` | Base64 codecs |
| `toHex`, `fromHex`, `concatBytes`, `equalsBytes` | Byte helpers |
| `Utf8StreamDecoder`, `Utf8Error`, `ByteSource` | Streaming decode and errors |

## Testing

```bash
bun test                                                    # Bun
node --import ../../../scripts/node-test/loader.mjs \
  --experimental-transform-types --test --test-force-exit "test/**/*.test.ts"   # Node
```

Covers BOM handling, multi-byte boundaries, round trips and invalid input.
