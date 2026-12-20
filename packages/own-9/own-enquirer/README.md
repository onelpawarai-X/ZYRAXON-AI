# @zyraxon-ai/own-enquirer

> Own-stack replacement for `enquirer` · zero runtime dependencies · MIT

Pluggable prompt engine with key-driven state machines and scriptable keys.

## Highlights
- **Engine** — `Enquirer` sequences `Question`s honouring `when`, `skip`, `validate`, `format` and `result`; answers accumulate in `answers`.
- **Prompt types** — `InputPrompt`, `NumberPrompt`, `PasswordPrompt`, `ConfirmPrompt`, `SelectPrompt`, `MultiSelectPrompt`; add your own with `register(type, factory)`.
- **Testability** — `ScriptedKeys` replays key sequences and `BufferTarget` captures output, so no TTY is required.
- **Rendering** — frame erasing with ANSI cursor moves (`previousLines`), disabled-choice skipping and multi-select select-all.

## Usage
```ts
import { Enquirer, ScriptedKeys, BufferTarget } from '@zyraxon-ai/own-enquirer'

const engine = new Enquirer(new ScriptedKeys(['a', 'enter']), new BufferTarget())
const answers = await engine.prompt([
  { name: 'name', type: 'input', message: 'Name' },
  { name: 'ok', type: 'confirm', message: 'Continue?' },
])
```

## Testing

```bash
cd packages/own-9/own-enquirer
bun test
tsc --noEmit -p tsconfig.json
```
