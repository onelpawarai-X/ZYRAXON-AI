# @zyraxon-ai/own-clack-prompts

> Own-stack replacement for `@clack/prompts` · zero runtime dependencies · MIT

Interactive prompts (text, confirm, select, multiselect, password) plus a CLI UI kit.

## Highlights
- **Prompts** — `text`, `confirm`, `select`, `multiselect`, `password`, `group`; each is a pure state machine (`applyTextKey`, `renderText`, `renderPassword`) that tests can drive through `MemoryIO`.
- **IO abstraction** — `PromptIO` with `StdioIO` for terminals and `MemoryIO` for tests; cursor-aware re-rendering.
- **UI kit** — `intro`, `outro`, `note`, `log`, `box`, `spinner` with `SpinnerHandle` (`start`/`stop`/`message`), `cancel`, `isCancel`.
- **Colour helpers** — `bold`, `dim`, `gray`, `red`, `green`, `cyan` on our own ANSI writer.

## Usage
```ts
import { text, select, intro, outro, isCancel } from '@zyraxon-ai/own-clack-prompts'

intro('zyraxon')
const name = await text({ message: 'Project name', placeholder: 'my-app' })
if (isCancel(name)) process.exit(1)
const target = await select({ message: 'Target', options: [{ value: 'node', label: 'Node' }] })
outro(`building ${name} for ${target}`)
```

## Testing

```bash
cd packages/own-9/own-clack-prompts
bun test
tsc --noEmit -p tsconfig.json
```
