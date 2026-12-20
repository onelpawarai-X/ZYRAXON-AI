# @zyraxon-ai/own-commander

> Own-stack replacement for `commander` · zero runtime dependencies · MIT

Command-line framework: options, variadic arguments, subcommands, hooks and help.

## Highlights
- **Options** — short/long/negated flags, required and optional values, variadic options, defaults, choices, custom parsers, `--no-*` negation and combined short groups (`-abc`).
- **Arguments** — `ArgumentSpec` with required/optional/variadic forms and defaults; `ArgumentDefinition` is introspectable.
- **Subcommands** — nested `Command` trees with independent options, aliases, and dispatch that runs before the parent action.
- **Hooks** — `preAction`, `postAction`, `preSubcommand`.
- **Errors** — `CommanderError` carries `code`, `exitCode` and the offending option so callers can handle failures instead of exiting; help/version output is configurable.

## Usage
```ts
import { Command } from '@zyraxon-ai/own-commander'

const program = new Command('build')
  .option('-o, --out <dir>', 'output directory', 'dist')
  .option('--no-minify', 'disable minification')
  .argument('<entry>', 'entry file')
  .action((entry, options) => build(entry, options))

program.command('clean').action(() => clean())
program.parse(['node', 'cli', 'src/index.ts', '--out', 'build'])
```

## Testing

```bash
cd packages/own-9/own-commander
bun test
tsc --noEmit -p tsconfig.json
```
