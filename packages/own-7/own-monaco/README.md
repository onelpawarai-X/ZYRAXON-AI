# @zyraxon-ai/own-monaco

Replaces `monaco-editor`. Code editor model: text buffer, edit operations, undo/redo, tokenizer, language features and headless editor controller.

## Features

- **Text buffer** — `TextBuffer` with `Position`/`Range`, `EditOperation`, line index, CRLF/LF detection (`detectEol`, `EOL_LF`/`EOL_CRLF`) and position comparison helpers.
- **Model** — `TextModel` with grouped undo/redo (`UndoEntry` forward/inverse edits), dirty state, EOL normalisation, versioning and `ModelChangeEvent`s.
- **Tokenizer** — incremental `tokenizeDocument`/`tokenizeLine` with `TokenizerState` (block comments, template strings) and per-language definitions (`typescriptLanguage`, `javascriptLanguage`, `jsonLanguage`, `pythonLanguage`, `cssLanguage`, `markdownLanguage`, `LANGUAGE_REGISTRY`, `languageForExtension`).
- **Language features** — `findMatchingBracket`, `shouldAutoClose`/`AUTO_CLOSING`/`BRACKET_PAIRS`, `computeIndentation`, `indentEdits`, `toggleCommentEdits`, `formatEdits`, `computeCompletions`, `findMatches`/`replaceAllEdits`/`nextMatch`.
- **Editor controller** — `createEditor`/`EditorController` with multi-cursor selection, `Decoration`, folding (`FoldRange`), search (`FindOptions`, `SearchState`), viewport math (`VisibleLine`), scrolling and `revealLine`.
- **Typing safety** — strictly typed, DOM-free and therefore SSR- and worker-safe.

## API

| Area      | Exports                                                                                                |
| --------- | ------------------------------------------------------------------------------------------------------ |
| Buffer    | `TextBuffer`, `Position`, `Range`, `EditOperation`, `detectEol`                                        |
| Model     | `TextModel`, `createTextModel`, `TextModelOptions`                                                     |
| Tokenizer | `tokenizeDocument`, `tokenizeLine`, `TokenizedDocument`, `LANGUAGE_REGISTRY`, `languageForExtension`   |
| Language  | `findMatchingBracket`, `computeCompletions`, `computeIndentation`, `formatEdits`, `toggleCommentEdits` |
| Editor    | `createEditor`, `EditorController`, `Decoration`, `FoldRange`, `FindOptions`, `VisibleLine`            |

## Usage

```ts
import { createEditor, createTextModel, languageForExtension } from "@zyraxon-ai/own-monaco"

const model = createTextModel("const answer = 42\n", { language: languageForExtension(".ts") })
const editor = createEditor(model, { lineHeight: 20, viewportHeight: 400 })
editor.setPosition({ line: 1, column: 14 })
editor.insert("  // deep thought")
editor.undo()
```

## Design notes

- Line indexing is precomputed per buffer, so `lineAt` is O(log n).
- Undo entries store inverse edits, making undo/redo allocation-free per operation.
- Tokenizer state carries across lines for block comments and template literals.

## Guarantees

- **Zero third-party runtime dependencies** — only Bun/Node built-ins and other `@zyraxon-ai/*` packages.
- **Strictly typed** — `tsgo --noEmit -p tsconfig.json` passes against the shared `@tsconfig/bun` base.
- **Real tests** — `bun test` exercises real code paths; the module under test is never mocked.
- **Behaviour coverage** — 28 tests / 110 assertions in this package.

## Commands

```bash
bun test
tsgo --noEmit -p tsconfig.json
```
