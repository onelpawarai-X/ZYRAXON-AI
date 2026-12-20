# @zyraxon-ai/own-tts

**Text-to-speech client** — replaces `msedge-tts`.

Edge read-aloud client with voice catalog, SSML generation, chunking, streaming audio, word boundaries, retries and metrics.

## Highlights

- Voice catalog with locale/gender/name resolution and multilingual voices
- Sentence-aware chunking under a byte budget with word-boundary fallback
- SSML with prosody and `mstts:express-as` styles
- Streaming audio frames plus word-boundary metadata over our own WebSocket stack
- Retries with exponential backoff and timeout handling

## Usage

```ts
import { createTts } from '@zyraxon-ai/own-tts'

const tts = createTts()
const result = await tts.synthesize({
  text: 'Hello from ZYRAXON.',
  voice: 'en-US-AriaNeural',
  prosody: { rate: '+5%' },
})
await Bun.write('hello.mp3', result.audio)
console.log(result.boundaries, tts.metrics)
```

## API

`EdgeTts` (`synthesize`, `synthesizeToFile`, `metrics`), `createTts`, `listVoices`, `resolveVoice`, `buildSSML`, `chunkText`, `escapeXml`.

## Design notes

- The endpoint and socket factory are injectable, enabling offline tests against a local protocol-compatible server.
- Empty text, timeouts and early closes raise `TtsError` with stable codes.

## Testing

```sh
bun test          # behavioural tests, real code paths (no mocks of this package)
bun run typecheck # tsc --noEmit
```

Zero external runtime dependencies. Typed end to end; every subsystem exposes counters through a `metrics` object for observability.
