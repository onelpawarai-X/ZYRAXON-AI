# @zyraxon-ai/own-eventstream-codec

Replaces `@smithy/eventstream-codec`. Encoder/decoder for the AWS `vnd.amazon.eventstream`
wire format with CRC32 framing, header codecs and a marshaller.

## Features

- `EventStreamCodec` — encode/decode messages, incremental feed with partial-frame buffering, CRC32 validation.
- `encodeHeaders`/`decodeHeaders` — string, byte-array, boolean, integer, long and UUID header types.
- `EventStreamMarshaller` — event-stream over `ReadableStream`, JSON/unchecked payload (de)serialisation.
- Typed `EventStreamCodecError` with codes (`INVALID_LENGTH`, `INVALID_CRC`, `INVALID_FRAME`).

## Usage

```ts
import { EventStreamCodec } from "@zyraxon-ai/own-eventstream-codec"

const codec = new EventStreamCodec()
const encoded = codec.encode({
  headers: { ":event-type": { type: "string", value: "chunk" } },
  body: new TextEncoder().encode('{"text":"hi"}'),
})

const message = codec.decode(encoded)
console.log(new TextDecoder().decode(message.body))
```

## API

| Export | Purpose |
|---|---|
| `EventStreamCodec`, `Encoder`, `Decoder` | Frame codec |
| `encodeHeaders`, `decodeHeaders`, `HeaderType`, `MessageHeader` | Header codecs |
| `EventStreamMarshaller` | Stream marshalling |
| `crc32`, `EventStreamCodecError`, `EventStreamErrorCode` | Framing/errors |

## Testing

```bash
bun test                                                    # Bun
node --import ../../../scripts/node-test/loader.mjs \
  --experimental-transform-types --test --test-force-exit "test/**/*.test.ts"   # Node
```

Round-trips every header type, splits frames across chunk boundaries and rejects corrupted CRCs.
