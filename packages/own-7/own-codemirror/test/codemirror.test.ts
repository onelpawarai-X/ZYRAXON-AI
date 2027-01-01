// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import {
  ChangeSet,
  Compartment,
  EditorSelection,
  EditorState,
  EditorStateFacets,
  EditorViewport,
  Facet,
  StateEffect,
  StateField,
  Text,
  Transaction,
  bracketField,
  bracketMatching,
  computeSearchMatches,
  cursorLineEnd,
  cursorLineStart,
  defaultKeymap,
  deleteCharBackward,
  deleteLineCommand,
  editorBundle,
  executeKey,
  findNext,
  findNextCommand,
  history,
  historyField,
  highlightField,
  indentLess,
  indentMore,
  insertNewline,
  keymap,
  lineNumbers,
  moveLineDown,
  moveLineUp,
  readOnly,
  redo,
  replaceAllCommand,
  runKeymap,
  search,
  searchField,
  selectAllCommand,
  syntaxHighlight,
  tabSize,
  toggleComment,
  tokenizeLineText,
  undo,
} from "../src/index.ts"

const dispatchInto = (state: EditorState) => {
  const transactions: Transaction[] = []
  return {
    dispatch: (spec: Parameters<typeof state.update>[0]) => {
      const transaction = state.update(spec)
      transactions.push(transaction)
      return transaction
    },
    transactions,
  }
}

describe("ChangeSet", () => {
  test("applies, maps and inverts", () => {
    const doc = "hello world"
    const changes = ChangeSet.of([
      { from: 0, to: 5, insert: "HI" },
      { from: 6, insert: "there " },
    ])
    expect(changes.apply(doc)).toBe("HI there world")
    expect(changes.mapPos(0, -1)).toBe(0)
    expect(changes.mapPos(0, 1)).toBe(2)
    expect(changes.mapPos(7, 1)).toBe(10)
    expect(changes.mapPos(10, 1)).toBe(13)
    expect(changes.invert(doc).apply(changes.apply(doc))).toBe(doc)
    expect(changes.delta).toBe(3)
    expect(changes.applyLength(doc.length)).toBe(14)
  })

  test("composes sequential changes", () => {
    const doc = "abcdef"
    const first = ChangeSet.of({ from: 1, to: 3, insert: "X" })
    const second = ChangeSet.of({ from: 0, insert: ">" })
    const composed = first.compose(second, doc.length)
    expect(composed.apply(doc)).toBe(second.apply(first.apply(doc)))
    expect(composed.apply(doc)).toBe(">aXdef")
    expect(ChangeSet.empty.compose(first, doc.length).apply(doc)).toBe("aXdef")
  })

  test("merges overlapping specs and rejects invalid ranges", () => {
    const merged = ChangeSet.of([
      { from: 0, to: 2, insert: "a" },
      { from: 1, to: 3, insert: "b" },
    ])
    expect(merged.changes.length).toBe(1)
    expect(merged.apply("xxxx")).toBe("abx")
    expect(() => ChangeSet.of({ from: 3, to: 1 })).toThrow()
    expect(ChangeSet.of([]).empty).toBe(true)
  })

  test("iterChanges reports coordinates in both docs", () => {
    const seen: string[] = []
    ChangeSet.of([{ from: 2, to: 4, insert: "zz" }]).iterChanges((fromA, toA, fromB, toB, inserted) =>
      seen.push(`${fromA}-${toA}:${fromB}-${toB}:${inserted}`),
    )
    expect(seen).toEqual(["2-4:2-4:zz"])
  })
})

describe("Text and selections", () => {
  test("line access", () => {
    const text = new Text("one\ntwo\nthree")
    expect(text.lines).toBe(3)
    expect(text.line(2)).toEqual({ number: 2, from: 4, to: 7, text: "two" })
    expect(text.lineAt(5).number).toBe(2)
    expect(text.slice(4, 7)).toBe("two")
    expect(text.replace(4, 7, "TWO").toString()).toBe("one\nTWO\nthree")
  })

  test("selection mapping", () => {
    const selection = EditorSelection.single(2, 5)
    const mapped = selection.map(ChangeSet.of({ from: 0, insert: "xx" }))
    expect(mapped.main.from).toBe(4)
    expect(mapped.main.to).toBe(7)
    expect(EditorSelection.cursor(3).main.empty).toBe(true)
    expect(EditorSelection.create([{ anchor: 0, head: 1 }]).ranges.length).toBe(1)
  })
})

describe("EditorState transactions", () => {
  const docField = StateField.define<number>({
    create: (state) => state.doc.length,
    update: (value, tr) => (tr.docChanged ? tr.newDoc.length : value),
  })

  test("applies changes and maps selection", () => {
    const state = EditorState.create({ doc: "abc", selection: EditorSelection.cursor(3) })
    const transaction = state.update({ changes: { from: 3, insert: "d" } })
    expect(transaction.docChanged).toBe(true)
    expect(transaction.state.doc.toString()).toBe("abcd")
    expect(transaction.state.selection.main.head).toBe(4)
  })

  test("state fields track updates", () => {
    const state = EditorState.create({ doc: "abc", extensions: [docField] })
    expect(state.field(docField)).toBe(3)
    const next = state.update({ changes: { from: 0, insert: "xy" } })
    expect(next.state.field(docField)).toBe(5)
    expect(state.field(docField)).toBe(3)
    expect(() => state.field(StateField.define({ create: () => 0, update: (value) => value }))).toThrow()
  })

  test("facets combine values", () => {
    const state = EditorState.create({ doc: "", extensions: [tabSize(8), tabSize(2)] })
    expect(state.tabSize).toBe(8)
    expect(state.readOnly).toBe(false)
    const readOnlyState = EditorState.create({ doc: "", extensions: [readOnly()] })
    expect(readOnlyState.readOnly).toBe(true)
    const listFacet = Facet.define<string, readonly string[]>({ combine: (values) => values })
    const combined = EditorState.create({ doc: "", extensions: [listFacet.of("a"), listFacet.of("b")] })
    expect(combined.facet(listFacet)).toEqual(["a", "b"])
  })

  test("transaction filters and extenders run", () => {
    const filter = { filter: (tr: Transaction) => (tr.docChanged && tr.newDoc.length > 5 ? { changes: [] } : null) }
    const state = EditorState.create({ doc: "abc", extensions: [filter] })
    expect(state.update({ changes: { from: 3, insert: "defgh" } }).state.doc.length).toBe(3)
    expect(state.update({ changes: { from: 3, insert: "d" } }).state.doc.length).toBe(4)
    const extender = { extender: (tr: Transaction) => (tr.docChanged ? { scrollIntoView: true } : null) }
    const extended = EditorState.create({ doc: "a", extensions: [extender] }).update({
      changes: { from: 1, insert: "b" },
    })
    expect(extended.scrollIntoView).toBe(true)
  })

  test("compartments can be reconfigured", () => {
    const compartment = new Compartment()
    const readOnlyCompartment = compartment.of(readOnly(true))
    const state = EditorState.create({ doc: "", extensions: [readOnlyCompartment] })
    expect(state.readOnly).toBe(true)
    const reconfigured = state.update({ effects: compartment.reconfigure(readOnly(false)) })
    expect(reconfigured.state.readOnly).toBe(false)
  })

  test("update listeners see transactions", () => {
    const updates: number[] = []
    const listener = EditorStateFacets.updateListener.of((update) => updates.push(update.transactions.length))
    const state = EditorState.create({ doc: "a", extensions: [listener] })
    state.update({ changes: { from: 1, insert: "b" } }, { changes: { from: 2, insert: "c" } })
    expect(updates).toEqual([2])
  })
})

describe("history", () => {
  const createState = () => EditorState.create({ doc: "abc", extensions: [history()] })

  test("undo and redo restore text", () => {
    const state = createState()
    const after = state.update({ changes: { from: 3, insert: "d" } }).state
    expect(after.doc.toString()).toBe("abcd")
    expect(after.field(historyField)!.undo.length).toBe(1)
    const target = dispatchInto(after)
    expect(undo({ state: after, dispatch: target.dispatch })).toBe(true)
    const undone = target.transactions[0]!.state
    expect(undone.doc.toString()).toBe("abc")
    const redoTarget = dispatchInto(undone)
    expect(redo({ state: undone, dispatch: redoTarget.dispatch })).toBe(true)
    expect(redoTarget.transactions[0]!.state.doc.toString()).toBe("abcd")
  })

  test("undo is a no-op without history", () => {
    const state = EditorState.create({ doc: "abc" })
    expect(undo({ state, dispatch: () => undefined })).toBe(false)
    expect(redo({ state, dispatch: () => undefined })).toBe(false)
  })

  test("changes marked not to be recorded are skipped", () => {
    const state = createState()
    const next = state.update({
      changes: { from: 0, insert: "x" },
      annotations: Transaction.addToHistory.of(false),
    }).state
    expect(next.field(historyField)!.undo.length).toBe(0)
  })
})

describe("commands and keymap", () => {
  test("editing commands", () => {
    let state = EditorState.create({ doc: "abc\ndef", extensions: [history(), keymap(defaultKeymap())] })
    const run = (command: typeof insertNewline, current = state) => {
      const target = dispatchInto(current)
      const handled = command({ state: current, dispatch: target.dispatch })
      return { handled, state: target.transactions[0]?.state ?? current }
    }
    let result = run(
      insertNewline,
      EditorState.create({
        doc: "abc",
        selection: EditorSelection.cursor(3),
        extensions: [history(), keymap(defaultKeymap())],
      }),
    )
    expect(result.handled).toBe(true)
    expect(result.state.doc.toString()).toBe("abc\n")
    result = run(deleteCharBackward, result.state)
    expect(result.state.doc.toString()).toBe("abc")
    result = run(selectAllCommand, result.state)
    expect(result.state.selection.main.to).toBe(3)
    result = run(indentMore, result.state)
    expect(result.state.doc.toString()).toBe("  abc")
    result = run(indentLess, result.state)
    expect(result.state.doc.toString()).toBe("abc")
    result = run(toggleComment, result.state)
    expect(result.state.doc.toString()).toBe("// abc")
    state = result.state
    expect(state.doc.toString()).toBe("// abc")
  })

  test("line movement and deletion", () => {
    const state = EditorState.create({ doc: "one\ntwo", selection: EditorSelection.cursor(1) })
    const up = dispatchInto(state)
    expect(moveLineUp({ state, dispatch: up.dispatch })).toBe(false)
    const down = dispatchInto(state)
    expect(moveLineDown({ state, dispatch: down.dispatch })).toBe(true)
    expect(down.transactions[0]!.state.doc.toString()).toBe("two\none")
    const removed = dispatchInto(state)
    expect(deleteLineCommand({ state, dispatch: removed.dispatch })).toBe(true)
    expect(removed.transactions[0]!.state.doc.toString()).toBe("two")
  })

  test("keymap lookup and execution", () => {
    const state = EditorState.create({
      doc: "abc",
      selection: EditorSelection.cursor(3),
      extensions: [keymap(defaultKeymap())],
    })
    expect(runKeymap(state, "Enter")?.key).toBe("Enter")
    expect(runKeymap(state, "F9")).toBeUndefined()
    const target = dispatchInto(state)
    expect(executeKey(state, target.dispatch, "Enter")).toBe(true)
    expect(target.transactions[0]!.state.doc.toString()).toBe("abc\n")
    expect(executeKey(state, target.dispatch, "Unknown")).toBe(false)
    expect(cursorLineStart({ state, dispatch: target.dispatch })).toBe(true)
    expect(cursorLineEnd({ state, dispatch: target.dispatch })).toBe(true)
  })
})

describe("search, highlight and brackets", () => {
  test("search matches update with the document", () => {
    const state = EditorState.create({ doc: "foo bar foo", extensions: [search({ query: "foo" })] })
    expect(state.field(searchField)!.length).toBe(2)
    expect(findNext(state)!.from).toBe(0)
    const moved = state.update({ selection: EditorSelection.cursor(1) }).state
    expect(findNext(moved)!.from).toBe(8)
    const replaced = state.update({ changes: { from: 0, to: 3, insert: "baz" } }).state
    expect(replaced.field(searchField)!.length).toBe(1)
    const target = dispatchInto(moved)
    expect(findNextCommand({ state: moved, dispatch: target.dispatch })).toBe(true)
    expect(target.transactions[0]!.state.selection.main.from).toBe(8)
    const replaceTarget = dispatchInto(state)
    expect(replaceAllCommand("qux")({ state, dispatch: replaceTarget.dispatch })).toBe(true)
    expect(replaceTarget.transactions[0]!.state.doc.toString()).toBe("qux bar qux")
    expect(computeSearchMatches("aAa", { query: "a", caseSensitive: true })).toEqual([
      { from: 0, to: 1 },
      { from: 2, to: 3 },
    ])
  })

  test("highlighting produces tokens", () => {
    const state = EditorState.create({ doc: "const a = 1 // note", extensions: [syntaxHighlight()] })
    const tokens = state.field(highlightField)!.get(1)!
    expect(tokens.find((token) => token.type === "keyword")!.text).toBe("const")
    expect(tokens.find((token) => token.type === "comment")!.text).toBe("// note")
    const updated = state.update({ changes: { from: 0, to: 5, insert: "let" } }).state
    expect(
      updated
        .field(highlightField)!
        .get(1)!
        .some((token) => token.text === "let"),
    ).toBe(true)
    expect(tokenizeLineText('"hi"', 0)[0]).toMatchObject({ type: "string" })
  })

  test("bracket matching", () => {
    const state = EditorState.create({
      doc: "f(a[1])",
      selection: EditorSelection.cursor(1),
      extensions: [bracketMatching()],
    })
    const moved = state.update({ selection: EditorSelection.cursor(2) }).state
    expect(moved.field(bracketField)).toEqual({ open: 1, close: 6 })
    const inner = state.update({ selection: EditorSelection.cursor(4) }).state
    expect(inner.field(bracketField)).toEqual({ open: 3, close: 5 })
  })
})

describe("viewport", () => {
  test("visible rows and coordinates", () => {
    const doc = Array.from({ length: 50 }, (_, index) => `line ${index}`).join("\n")
    const state = EditorState.create({ doc, extensions: [syntaxHighlight(), lineNumbers()] })
    const viewport = new EditorViewport(state, { lineHeight: 10, viewportHeight: 50 })
    expect(viewport.contentHeight).toBe(500)
    expect(viewport.visibleRange).toEqual({ firstLine: 1, lastLine: 5 })
    const rows = viewport.getVisibleRows()
    expect(rows.length).toBe(5)
    expect(rows[0]!.gutter).toBe("1")
    viewport.setScroll(100, 50)
    expect(viewport.visibleRange.firstLine).toBe(11)
    expect(viewport.coordsAt(viewport.currentState.doc.line(3).from)).toEqual({ top: 20, left: 0, line: 3, column: 0 })
    expect(viewport.posAtCoords({ top: 20, left: 16 })).toBe(viewport.currentState.doc.line(3).from + 2)
    expect(viewport.reveal(viewport.currentState.doc.line(30).from)).toBe(250)
    expect(viewport.scrollTop).toBe(250)
  })

  test("selection decorations per row", () => {
    const state = EditorState.create({ doc: "abcdef", selection: EditorSelection.single(1, 4) })
    const rows = new EditorViewport(state, { lineHeight: 10 }).getVisibleRows()
    expect(rows[0]!.selection).toEqual([{ from: 1, to: 4 }])
  })

  test("editor bundle wires all extensions", () => {
    const state = EditorState.create({ doc: "const a = 1", extensions: editorBundle() })
    expect(state.field(highlightField)).toBeDefined()
    expect(state.field(bracketField)).toBeNull()
    expect(state.keymaps.length).toBeGreaterThan(5)
  })
})
