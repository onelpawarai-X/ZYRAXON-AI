# @zyraxon-ai/own-clipboardy

> Own-stack replacement for `clipboardy` · zero runtime dependencies · MIT

Clipboard read/write with native backends, OSC 52 fallback and injectable exec.

## Highlights
- **Backends** — `pbcopy`/`pbpaste` (macOS), `wl-copy`/`xclip`/`xsel` (Linux, Wayland-aware ordering), `clip`/PowerShell (Windows). Failing backends fall through and the working one is cached.
- **OSC 52 fallback** — `osc52(text)` writes through the terminal when no native tool exists (SSH, containers); disable with `oscFallback: false`.
- **Testability** — inject `exec` and `stdout`; `Clipboard.metrics` tracks `reads`, `writes`, `fallbacks` and `failures`.

## Usage
```ts
import { createClipboard } from '@zyraxon-ai/own-clipboardy'

const clipboard = createClipboard()
await clipboard.write('copied text')
console.log(await clipboard.read())
```

## Testing

```bash
cd packages/own-9/own-clipboardy
bun test
tsc --noEmit -p tsconfig.json
```
