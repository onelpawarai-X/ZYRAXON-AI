# @zyraxon-ai/own-codemirror

Replaces `codemirror`. Transactional editor state: change sets, state fields, facets, history, keymaps, search and a headless viewport.

## Features

- **Change sets** — `ChangeSet` with merge/normalise, `apply`, assoc-aware `mapPos`, `invert`, `compose` (piece tables), `slice`, `map` and `iterChanges`.
- **State** — immutable `EditorState`/`Text` with `EditorSelection`/`SelectionRange`, `StateField`, `StateEffect`, typed `Facet`, `Compartment` reconfiguration, transaction filters and extenders.
- **Transactions** — `Transaction` with annotations (`addToHistory`, `time`, `userEvent`), effects, selection mapping and sequential multi-spec updates.
- **History** — `history()`, `undo`/`redo` with redo stack, annotation-aware recording and a bounded 200-event depth.
- **Keymaps & commands** — `keymap`, `runKeymap`, `executeKey`, `defaultKeymap` and commands for newlines, deletion, indentation, comments, line moves, copies, deletions and cursor motions.
- **Search & syntax** — `search()`/`searchField`, `findNext`/`findPrevious`, `replaceAllCommand`, regex/case/whole-word options, `syntaxHighlight()` token stream and `bracketMatching()`.
- **Viewport** — `EditorViewport` computes visible rows, selection rectangles, token spans, gutter numbers and `reveal`/`coordsAt`/`posAtCoords` math without a DOM.

## API

| Area         | Exports                                                                                          |
| ------------ | ------------------------------------------------------------------------------------------------ |
| Changes      | `ChangeSet`, `Change`, `ChangeSpec`, `ChangeSet.compose`, `ChangeSet.mapPos`                     |
| State        | `EditorState`, `Text`, `EditorSelection`, `SelectionRange`, `StateField`, `StateEffect`, `Facet` |
| Transactions | `Transaction`, `TransactionSpec`, `transactionFilter`, `transactionExtender`, `Compartment`      |
| History      | `history`, `undo`, `redo`, `historyField`                                                        |
| Commands     | `defaultKeymap`, `keymap`, `executeKey`, `indentMore`, `toggleComment`, `moveLineDown`           |
| Search       | `search`, `searchField`, `findNext`, `findPrevious`, `replaceAllCommand`                         |
| Highlight    | `syntaxHighlight`, `highlightField`, `tokenizeLineText`, `bracketMatching`, `bracketField`       |
| View         | `EditorViewport`, `createViewport`, `lineNumbers`                                                |

## Usage

```ts
import { EditorState, EditorViewport, history, keymap, defaultKeymap, search } from "@zyraxon-ai/own-codemirror"

let state = EditorState.create({
  doc: "const a = 1",
  extensions: [history(), keymap(defaultKeymap()), search({ query: "a" })],
})
const transaction = state.update({ changes: { from: 10, insert: "\nconst b = 2" } })
state = transaction.state
const viewport = new EditorViewport(state, { lineHeight: 20, viewportHeight: 400 })
```

## Design notes

- Composition is piece-table based, so sequential edits collapse into one minimal change set.
- Facets are typed on both the provided value and the combined result.
- Compartment reconfiguration rebuilds only the affected configuration slice.

## Guarantees

- **Zero third-party runtime dependencies** — only Bun/Node built-ins and other `@zyraxon-ai/*` packages.
- **Strictly typed** — `tsgo --noEmit -p tsconfig.json` passes against the shared `@tsconfig/bun` base.
- **Real tests** — `bun test` exercises real code paths; the module under test is never mocked.
- **Behaviour coverage** — 24 tests / 99 assertions in this package.

## Commands

```bash
bun test
tsgo --noEmit -p tsconfig.json
```
