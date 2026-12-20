# @zyraxon-ai/own-opentui-solid

> Own-stack replacement for `@opentui/solid` · zero runtime dependencies · MIT

Reactive primitives and compiler-free component helpers for terminal UIs.

## Highlights
- **Fine-grained reactivity** — `createSignal`, `createMemo`, `createEffect`, `createRenderEffect`, `createReaction`, `batch`, `untrack`, `createRoot` and `onCleanup` with dependency tracking (no virtual DOM).
- **Stores** — `createStore` with path-based setters and shallow-equality bailout.
- **Components** — `Box`, `Text`, `For`, `Show`, `Switch`/`Match`, `List`; `h()` builds renderable trees without a compiler.
- **Mounting** — `mount()` binds a reactive tree to a `Renderer` and re-renders on signal changes with frame coalescing.

## Usage
```ts
import { createSignal, createEffect, h, mount } from '@zyraxon-ai/own-opentui-solid'
import { Renderer, TextRenderable } from '@zyraxon-ai/own-opentui-core'

const [count, setCount] = createSignal(0)
createEffect(() => console.log('count', count()))
const app = mount(() => h(TextRenderable, {}, () => `count: ${count()}`), new Renderer())
setCount(1)
app.dispose()
```

## Testing

```bash
cd packages/own-9/own-opentui-solid
bun test
tsc --noEmit -p tsconfig.json
```
