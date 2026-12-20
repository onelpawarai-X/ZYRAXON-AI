# @zyraxon-ai/own-xterm

Replaces `@xterm/xterm`. Terminal emulator: VT100/xterm screen, ANSI parser, scrollback, alt screen, selection, links and input encoding.

## Features

- **Screen** — cell grid with attributes (bold/dim/italic/underline/blink/inverse/strikethrough, 16/256/truecolour), scrollback ring, scroll regions, insert/delete lines & chars, erase-in-display/line, saved cursor, alternate screen and wide/combining characters.
- **Parser** — incremental state machine (`ground`/`escape`/`csi`/`osc`/`dcs`) covering cursor movement, erase, SGR (256/RGB), modes (`?25`, `?7`, `?1049`, `?2004`, `?6`), OSC titles, device responses and BEL.
- **Terminal** — `write`, `resize` (optional reflow), `buffer()` snapshots, `getSelection`, `findLinks`, `serialize`/`deserialize` for reconnect, mode tracking and theming.
- **Input** — `encodeKey` (arrows with modifiers, function keys, ctrl/alt, application cursor mode), `encodeMouse` (SGR 1006/X10), `encodePaste` (bracketed paste) and `encodeFocus`.
- **Rendering helpers** — `rowToSpans`, `indexedColor` and `colorToCss` resolve the xterm palette.

## API

| Area      | Exports                                                                       |
| --------- | ----------------------------------------------------------------------------- |
| Screen    | `Screen`, `Cell`, `CellAttributes`, `CursorState`, `charWidth`, `isCombining` |
| Parser    | `Parser`, `ParserState`, `indexedColor`, `colorToCss`                         |
| Terminal  | `Terminal`, `TerminalBuffer`, `BufferLine`, `TerminalTheme`, `DEFAULT_THEME`  |
| Input     | `encodeKey`, `encodeMouse`, `encodePaste`, `encodeFocus`, `KeyModifiers`      |
| Rendering | `rowToSpans`, `blankCell`, `defaultAttributes`                                |

## Usage

```ts
import { Terminal, encodeKey } from "@zyraxon-ai/own-xterm"

const terminal = new Terminal({ rows: 24, cols: 80, scrollback: 5000, onTitleChange: (t) => setTitle(t) })
terminal.write("\x1b[32m$ \x1b[0mls\r\nREADME.md\r\n")
const { lines, cursor } = terminal.buffer()
pty.write(encodeKey("ArrowUp", { ctrl: true }))
```

## Design notes

- Parser state is resumable across chunk boundaries, so PTY chunks never split sequences.
- Buffer snapshots are immutable views — safe to diff in a renderer.
- Scrollback is capped and trimmed in O(1) amortised per line.

## Guarantees

- **Zero third-party runtime dependencies** — only Bun/Node built-ins and other `@zyraxon-ai/*` packages.
- **Strictly typed** — `tsgo --noEmit -p tsconfig.json` passes against the shared `@tsconfig/bun` base.
- **Real tests** — `bun test` exercises real code paths; the module under test is never mocked.
- **Behaviour coverage** — 25 tests / 96 assertions in this package.

## Commands

```bash
bun test
tsgo --noEmit -p tsconfig.json
```
