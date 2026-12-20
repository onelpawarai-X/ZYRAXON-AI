# @zyraxon-ai/own-opentui-keymap

> Own-stack replacement for `@opentui/keymap` · zero runtime dependencies · MIT

Keyboard bindings with layered scopes, chords and generated help.

## Highlights
- **Normalised combos** — `parseKeyCombo('ctrl+shift+k')`, `formatKeyCombo()`; `normalizeEvent()` maps terminal key events to combos (ctrl/alt/meta/shift, named keys).
- **Layers** — modal layers override base bindings; push/pop layers for dialogs.
- **Handlers** — returning `false` stops propagation; `HandleResult` reports whether a binding matched.
- **Help** — `help()` renders a sorted cheat sheet for the active layers.
- **Metrics** — `KeymapMetrics` counts lookups and hits for hot paths.

## Usage
```ts
import { createKeymap } from '@zyraxon-ai/own-opentui-keymap'

const keymap = createKeymap()
keymap.bind('ctrl+s', () => save(), { description: 'Save' })
keymap.bind('q', () => quit(), { description: 'Quit' })
keymap.handle({ name: 's', ctrl: true })
console.log(keymap.help())
```

## Testing

```bash
cd packages/own-9/own-opentui-keymap
bun test
tsc --noEmit -p tsconfig.json
```
