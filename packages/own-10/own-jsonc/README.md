# @zyraxon-ai/own-jsonc

**JSON with comments** — replaces `jsonc-parser`.

Comment-preserving JSONC parser, scanner and editor used by the store, configuration files and packaging metadata.

## Highlights

- Scanner with precise offsets for keys, values and comments
- `parseTree`/`visit`/`findNodeAtLocation` for tooling and diagnostics
- Edits that preserve comments, indentation and trailing commas
- Error recovery reports every problem with an offset instead of throwing on the first

## Usage

```ts
import { parse, parseTree, modify, applyEdits } from '@zyraxon-ai/own-jsonc'

const errors: ParseError[] = []
const config = parse('{ /* theme */ "theme": "dark" }', errors)
const tree = parseTree('{ "a": 1 }')!
const edits = modify('{ "a": 1 }', ['a'], 2, { formattingOptions: { insertSpaces: true, tabSize: 2 } })
const updated = applyEdits('{ "a": 1 }', edits)
```

## API

`parse`, `parseTree`, `visit`, `findNodeAtLocation`, `getLocation`, `modify`, `applyEdits`, `format`, `printParseErrorCode`.

## Design notes

- Parsing never mutates input and tolerates comments plus trailing commas by default.

## Testing

```sh
bun test          # behavioural tests, real code paths (no mocks of this package)
bun run typecheck # tsc --noEmit
```

Zero external runtime dependencies. Typed end to end; every subsystem exposes counters through a `metrics` object for observability.
