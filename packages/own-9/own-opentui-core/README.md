# @zyraxon-ai/own-opentui-core

> Own-stack replacement for `@opentui/core` · zero runtime dependencies · MIT

Terminal UI renderer: cell buffer, diff-based frame output, layout engine, styles and input parsing.

## Highlights
- **Diff rendering** — `Renderer` keeps a `CellBuffer` and writes only changed cells with cursor moves, so a 200x60 frame costs a handful of bytes instead of a full repaint. `frame()` returns `FrameStats` (`cells`, `changed`, `bytes`, `durationMs`).
- **Layout engine** — flex-style `layout()` with direction, grow, percentage and fixed sizing, gap, padding, margin, align and justify. Sizes resolve deterministically (`exact` for pixel-perfect children).
- **Styles** — `createStyle`, `mergeStyle`, `styleToSgr`; truecolor, 256-colour and 16-colour downgrades via `rgbToAnsi16` / `rgbToAnsi256`; attributes are a bitmask (`Attribute`).
- **Input** — `InputParser` decodes raw terminal bytes into key, mouse and paste events, including CSI/SS3 sequences, modifiers and bracketed paste.
- **Terminal** — `detectTerminal()` reports size, colour level and capabilities; `enableTerminalModes()` / `disableTerminalModes()` handle alt-screen, cursor and mouse modes.
- **Renderables** — `TextRenderable`, `BoxRenderable`, `ListRenderable` with measure/layout/paint, focus handling and hit testing.

## Usage
```ts
import { Renderer, createStyle, rgb } from '@zyraxon-ai/own-opentui-core'

const renderer = new Renderer({ width: 80, height: 24 })
renderer.write(0, 0, 'hello', createStyle({ fg: rgb(0, 209, 255), bold: true }))
const { output, stats } = renderer.frame()
process.stdout.write(output)
```

## Testing

```bash
cd packages/own-9/own-opentui-core
bun test
tsc --noEmit -p tsconfig.json
```
