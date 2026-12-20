# @zyraxon-ai/own-strip-ansi

Replacement for [`strip-ansi`](https://www.npmjs.com/package/strip-ansi).

**ANSI stripper.** ANSI/VT escape parsing, stripping, measuring and truncation with a hand-written scanner.

## Highlights

- Tokenizes CSI, OSC, DCS, SOS, PM, APC, single-character ESC and C1 sequences.
- `stripAnsi`, `hasAnsi`, `ansiLength` for text handling.
- `truncateAnsi` and `sliceAnsi` keep escape sequences balanced when cutting styled text.
- `AnsiStreamStripper` buffers sequences split across chunks; `ansiRegex()` for compatibility.
- `AnsiMetrics` for instrumentation.

## Usage

```ts
import { stripAnsi, ansiLength, truncateAnsi, AnsiStreamStripper } from "@zyraxon-ai/own-strip-ansi"

stripAnsi("\u001b[31mred\u001b[39m") // "red"
ansiLength("\u001b[1mbold\u001b[0m")  // 4
truncateAnsi("\u001b[31mhello world\u001b[0m", 5)

const stripper = new AnsiStreamStripper()
stripper.write("\u001b[3") // partial sequence is buffered
stripper.write("1mred")      // "red"
```

## API

| Export | Purpose |
| --- | --- |
| `stripAnsi`, `hasAnsi`, `ansiLength` | Text operations |
| `truncateAnsi`, `sliceAnsi` | Width-aware slicing |
| `tokenizeAnsi`, `ansiRegex` | Low-level parsing |
| `AnsiStreamStripper`, `AnsiMetrics` | Streaming and metrics |

## Guarantees

- **Zero third-party runtime dependencies.** Only Bun/Node built-ins and `@zyraxon-ai/*` packages.
- **TypeScript-first.** `strict` mode, exported types for every public surface, standalone `tsc --noEmit` typecheck.
- **Tested against real code paths.** `bun test` exercises the implementation, not mocks.

```bash
bun test        # run the package suite
bun run typecheck
```
