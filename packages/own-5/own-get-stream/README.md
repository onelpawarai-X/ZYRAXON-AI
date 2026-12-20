# @zyraxon-ai/own-get-stream

Replaces [`get-stream`](https://npmjs.com/get-stream). Drain any readable stream into a buffer, string,
array, array buffer or parsed JSON.

## Features

- Node streams, async iterables **and** web `ReadableStream`s through one API.
- `maxBuffer` enforcement with `MaxBufferError` (reports the offending size).
- `AbortSignal` support that destroys the source and rejects with `AbortError`.
- Premature-close detection (`ERR_STREAM_PREMATURE_CLOSE`) instead of silently truncated output.
- JSON and JSON-lines helpers with explicit `SyntaxError` on malformed payloads.
- Listener cleanup on every path, including errors and aborts.

## Usage

```ts
import { getStreamAsString, getStreamAsJson } from "@zyraxon-ai/own-get-stream"

const text = await getStreamAsString(response.body!, { maxBuffer: 5_000_000 })
const data = await getStreamAsJson(fetch(url).then((r) => r.body!))
```

## API

| Export | Result |
|---|---|
| `getStream(stream, { encoding })` | `Buffer`, or `string` when `encoding` is set |
| `getStreamAsBuffer` / `getStreamAsArrayBuffer` | `Buffer` / `ArrayBuffer` |
| `getStreamAsString` | `string` (default UTF-8) |
| `getStreamAsArray` | Raw chunk array |
| `getStreamAsJson` / `getStreamAsJsonLines` | Parsed JSON / JSON lines |
| `MaxBufferError`, `AbortError`, `PrematureCloseError` | Typed failures |

## Notes

`maxBuffer` counts decoded bytes for string chunks, so limits stay meaningful regardless of encoding.
