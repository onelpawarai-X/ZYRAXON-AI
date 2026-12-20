# @zyraxon-ai/own-yargs

> Own-stack replacement for `yargs` · zero runtime dependencies · MIT

Parser-first CLI builder with commands, validation, middleware and help.

## Highlights
- **Parsing** — options, positionals, aliases, arrays, counts, choices, coercion (`PrimitiveType`), `--no-` negation, `--` terminator and dot-notation keys.
- **Commands** — `CommandModule` with `builder`, `handler`, aliases, positional config and per-command options; `YargsExitError` instead of `process.exit`.
- **Validation** — `check()` functions, `demandOption`, `demandCommand` and `strict` mode.
- **Middleware** — ordered `Middleware` chain that can mutate argv or abort.
- **Help/version** — generated usage, grouped options and command list; `camelize`/`dasherize` for key styles.

## Usage
```ts
import { yargs } from '@zyraxon-ai/own-yargs'

const argv = yargs(['--port', '8080', 'serve'])
  .option('port', { type: 'number', default: 3000, alias: 'p' })
  .command('serve', 'start the server', (y) => y, (args) => start(args.port))
  .check((args) => (args.port > 0 ? true : 'port must be positive'))
  .parse()
```

## Testing

```bash
cd packages/own-9/own-yargs
bun test
tsc --noEmit -p tsconfig.json
```
