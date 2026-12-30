// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import {
  AUTO_CLOSING,
  BRACKET_PAIRS,
  EditorController,
  TextBuffer,
  TextModel,
  computeCompletions,
  computeIndentation,
  createEditor,
  createTextModel,
  detectEol,
  findMatches,
  findMatchingBracket,
  formatEdits,
  javascriptLanguage,
  jsonLanguage,
  languageForExtension,
  nextMatch,
  shouldAutoClose,
  tokenColor,
  tokenizeDocument,
  tokenizeLine,
  toggleCommentEdits,
  typescriptLanguage,
} from "../src/index.ts"

describe("TextBuffer", () => {
  test("line access and offsets", () => {
    const buffer = new TextBuffer("alpha\nbeta\ngamma")
    expect(buffer.lineCount).toBe(3)
    expect(buffer.getLine(2)).toBe("beta")
    expect(buffer.getLines(2, 3)).toEqual(["beta", "gamma"])
    expect(buffer.offsetAt({ line: 2, column: 3 })).toBe(8)
    expect(buffer.positionAt(8)).toEqual({ line: 2, column: 3 })
    expect(buffer.length).toBe(16)
  })

  test("insert and delete across lines", () => {
    const buffer = new TextBuffer("one\ntwo")
    buffer.insertAt({ line: 1, column: 4 }, "\nnew")
    expect(buffer.getText()).toBe("one\nnew\ntwo")
    const removed = buffer.delete({ start: { line: 2, column: 1 }, end: { line: 2, column: 4 } })
    expect(removed).toBe("new")
    expect(buffer.getText()).toBe("one\n\ntwo")
  })

  test("replace reports the resulting end position", () => {
    const buffer = new TextBuffer("hello world")
    const result = buffer.replace({ start: { line: 1, column: 7 }, end: { line: 1, column: 12 } }, "there\nfriend")
    expect(buffer.getText()).toBe("hello there\nfriend")
    expect(result.end).toEqual({ line: 2, column: 7 })
  })

  test("word extraction and range text", () => {
    const buffer = new TextBuffer("const value = 42")
    expect(buffer.getWordAt({ line: 1, column: 8 })).toEqual({
      word: "value",
      start: { line: 1, column: 7 },
      end: { line: 1, column: 12 },
    })
    expect(buffer.getText({ start: { line: 1, column: 1 }, end: { line: 1, column: 6 } })).toBe("const")
    expect(detectEol("a\r\nb")).toBe("\r\n")
    expect(detectEol("a\nb")).toBe("\n")
  })
})

describe("tokenizer", () => {
  test("tokenizes javascript", () => {
    const { tokens } = tokenizeLine("const x = 42 // note", javascriptLanguage)
    expect(tokens.find((token) => token.type === "keyword")!.text).toBe("const")
    expect(tokens.find((token) => token.type === "number")!.text).toBe("42")
    expect(tokens.find((token) => token.type === "comment")!.text).toBe("// note")
  })

  test("carries block comments across lines", () => {
    const first = tokenizeLine("/* start", javascriptLanguage)
    expect(first.state.block).toBe("comment")
    const second = tokenizeLine("still comment */ const a = 1", javascriptLanguage, first.state)
    expect(second.tokens[0]).toMatchObject({ type: "comment", text: "still comment */" })
    expect(second.state.block).toBeNull()
    expect(second.tokens.some((token) => token.text === "const")).toBe(true)
  })

  test("strings, functions and properties", () => {
    const { tokens } = tokenizeLine('function run() { return "ok" }', javascriptLanguage)
    expect(tokens.find((token) => token.type === "function")!.text).toBe("run")
    expect(tokens.find((token) => token.type === "string")!.text).toBe('"ok"')
    const json = tokenizeLine('{"name": true}', jsonLanguage)
    expect(json.tokens.find((token) => token.type === "property")!.text).toBe('"name"')
    expect(json.tokens.find((token) => token.type === "constant")!.text).toBe("true")
  })

  test("document tokenization and helpers", () => {
    const document = tokenizeDocument("let a = 1\nlet b = 2", typescriptLanguage)
    expect(document.lines.length).toBe(2)
    expect(document.finalState.block).toBeNull()
    expect(languageForExtension(".ts")).toBe(typescriptLanguage)
    expect(languageForExtension("json")).toBe(jsonLanguage)
    expect(languageForExtension("unknown")).toBeUndefined()
    expect(tokenColor("keyword", "light")).toContain("#")
  })
})

describe("TextModel", () => {
  test("tracks version and change events", () => {
    const model = createTextModel("hello", { language: "javascript" })
    const versions: number[] = []
    model.onDidChange((event) => versions.push(event.versionId))
    model.applyEdits([{ range: { start: { line: 1, column: 6 }, end: { line: 1, column: 6 } }, text: " world" }])
    expect(model.value).toBe("hello world")
    expect(versions).toEqual([2])
    expect(model.version).toBe(2)
  })

  test("undo and redo restore content", () => {
    const model = new TextModel("abc")
    model.applyEdits([{ range: { start: { line: 1, column: 4 }, end: { line: 1, column: 4 } }, text: "d" }])
    expect(model.value).toBe("abcd")
    model.undo()
    expect(model.value).toBe("abc")
    model.redo()
    expect(model.value).toBe("abcd")
    expect(model.canUndo).toBe(true)
    expect(model.canRedo).toBe(false)
  })

  test("decorations and markers", () => {
    const model = new TextModel("one\ntwo")
    const id = model.addDecoration(
      1,
      { start: { line: 1, column: 1 }, end: { line: 1, column: 4 } },
      { className: "error" },
    )
    expect(model.getDecorations().length).toBe(1)
    expect(model.getDecorations()[0]!.id).toBe(id)
    model.setMarkers(1, [
      { severity: "error", message: "bad", range: { start: { line: 2, column: 1 }, end: { line: 2, column: 4 } } },
    ])
    expect(model.getMarkers()[0]!.message).toBe("bad")
    model.removeDecorations(1)
    expect(model.getDecorations()).toEqual([])
  })

  test("tokens are cached per version", () => {
    const model = new TextModel("const a = 1", { language: "javascript" })
    const first = model.tokens()
    expect(model.tokens()).toBe(first)
    model.applyEdits([{ range: { start: { line: 1, column: 12 }, end: { line: 1, column: 13 } }, text: "2" }])
    expect(model.tokens()).not.toBe(first)
  })

  test("setValue resets history", () => {
    const model = new TextModel("old")
    model.setValue("new")
    expect(model.value).toBe("new")
    expect(model.canUndo).toBe(false)
  })
})

describe("language features", () => {
  test("bracket matching", () => {
    const model = new TextModel("function f(a) { return [a] }")
    expect(findMatchingBracket(model, { line: 1, column: 11 })).toEqual({ line: 1, column: 13 })
    expect(findMatchingBracket(model, { line: 1, column: 24 })).toEqual({ line: 1, column: 26 })
    expect(findMatchingBracket(model, { line: 1, column: 1 })).toBeNull()
    expect(BRACKET_PAIRS["{"]).toBe("}")
  })

  test("auto closing and indentation", () => {
    const model = new TextModel("call()")
    expect(shouldAutoClose(model, { line: 1, column: 6 }, "(")).toBe(true)
    expect(AUTO_CLOSING["("]).toBe(")")
    const block = new TextModel("if (x) {")
    expect(computeIndentation(block, { line: 1, column: 9 }, 2, true)).toBe("  ")
    const indented = new TextModel("  return 1")
    expect(computeIndentation(indented, { line: 1, column: 11 }, 2, true)).toBe("  ")
  })

  test("completions come from keywords and document words", () => {
    const model = new TextModel("const configuration = 1\nconf", { language: "javascript" })
    const completions = computeCompletions(model, { line: 2, column: 5 }, ["config", "configure"])
    expect(completions.map((completion) => completion.label)).toEqual(["config", "configure", "configuration"])
    expect(computeCompletions(model, { line: 2, column: 5 }, [], { minPrefix: 10 })).toEqual([])
  })

  test("find and replace", () => {
    const model = new TextModel("foo bar foo\nFOO")
    expect(findMatches(model, "foo").length).toBe(3)
    expect(findMatches(model, "foo", { caseSensitive: true }).length).toBe(2)
    expect(findMatches(model, "f.o", { regex: true }).length).toBe(3)
    expect(findMatches(model, "foo", { wholeWord: true }).length).toBe(3)
    const match = nextMatch(findMatches(model, "foo"), { line: 1, column: 1 })
    expect(match!.start).toEqual({ line: 1, column: 9 })
  })

  test("comment toggling and formatting", () => {
    const model = new TextModel("const a = 1\nconst b = 2")
    const edits = toggleCommentEdits(model, { start: { line: 1, column: 1 }, end: { line: 2, column: 12 } })
    expect(edits.length).toBe(2)
    expect(edits[0]!.text).toBe("// ")
    const commented = new TextModel("// const a = 1")
    const uncomment = toggleCommentEdits(commented, { start: { line: 1, column: 1 }, end: { line: 1, column: 15 } })
    expect(uncomment[0]!.text).toBe("")
    const messy = new TextModel("const a = 1   \n\tconst b = 2")
    const format = formatEdits(messy, { convertTabs: true, insertFinalNewline: true })
    expect(format.some((edit) => edit.text.includes("  const b"))).toBe(true)
  })
})

describe("EditorController", () => {
  test("typing, auto-close and undo", () => {
    const model = new TextModel("", { language: "javascript" })
    const editor = createEditor(model)
    editor.type("(")
    expect(model.value).toBe("()")
    editor.type("a")
    expect(model.value).toBe("(a)")
    editor.undo()
    expect(model.value).toBe("()")
    editor.handleKey("z", { meta: true, shift: true })
    expect(model.value).toBe("(a)")
  })

  test("newline keeps indentation", () => {
    const model = new TextModel("if (x) {", { language: "javascript" })
    const editor = new EditorController(model)
    editor.setPosition({ line: 1, column: 9 })
    editor.newline()
    expect(model.value).toBe("if (x) {\n  ")
  })

  test("cursor movement and selection", () => {
    const model = new TextModel("one two three")
    const editor = new EditorController(model)
    editor.moveCursor("wordRight")
    expect(editor.position.column).toBe(4)
    editor.moveCursor("lineEnd")
    expect(editor.position.column).toBe(14)
    editor.moveCursor("lineStart", { select: true })
    expect(editor.selection.anchor.column).toBe(14)
    expect(editor.selection.head.column).toBe(1)
    editor.moveCursor("left")
    expect(editor.position.column).toBe(1)
    editor.selectAll()
    expect(editor.selection.head).toEqual({ line: 1, column: 14 })
  })

  test("line commands", () => {
    const model = new TextModel("first\nsecond\nthird")
    const editor = new EditorController(model)
    editor.setPosition({ line: 2, column: 3 })
    editor.duplicateLine()
    expect(model.value).toBe("first\nsecond\nsecond\nthird")
    editor.moveLines(-1)
    expect(model.getLineContent(2)).toBe("second")
    editor.deleteLine()
    expect(model.lineCount).toBe(3)
  })

  test("indent and comment commands", () => {
    const model = new TextModel("a\nb", { language: "javascript" })
    const editor = new EditorController(model)
    editor.setSelection({ start: { line: 1, column: 1 }, end: { line: 2, column: 2 } })
    editor.indent()
    expect(model.value).toBe("  a\n  b")
    editor.outdent()
    expect(model.value).toBe("a\nb")
    editor.toggleComment()
    expect(model.value).toBe("// a\n// b")
  })

  test("search and replace", () => {
    const model = new TextModel("alpha beta alpha")
    const editor = new EditorController(model)
    expect(editor.find("alpha").length).toBe(2)
    expect(editor.findNext()!.start.column).toBe(12)
    editor.findPrevious()
    expect(editor.selection.anchor.column).toBe(1)
    expect(editor.replaceCurrent("gamma")).toBe(true)
    expect(model.value).toBe("gamma beta alpha")
    editor.find("alpha")
    expect(editor.replaceAll("delta")).toBe(1)
    expect(model.value).toBe("gamma beta delta")
  })

  test("folding hides lines", () => {
    const model = new TextModel("function f() {\n  const a = 1\n  return a\n}")
    const editor = new EditorController(model)
    expect(editor.computeFoldRanges()).toEqual([{ startLine: 1, endLine: 3 }])
    expect(editor.fold(1)).toBe(true)
    expect(editor.getVisibleLines().map((line) => line.line)).toEqual([1, 4])
    expect(editor.isLineVisible(2)).toBe(false)
    expect(editor.unfold(1)).toBe(true)
    expect(editor.getVisibleLines().length).toBe(4)
    expect(editor.toggleFold(1)).toBe(true)
  })

  test("viewport math and reveal", () => {
    const model = new TextModel(Array.from({ length: 100 }, (_, index) => `line ${index}`).join("\n"))
    const editor = new EditorController(model, { lineHeight: 10 })
    editor.setScroll(200, 100)
    expect(editor.getVisibleRange()).toEqual({ firstLine: 21, lastLine: 30 })
    expect(editor.getContentHeight()).toBe(1000)
    expect(editor.revealLine(50)).toBe(400)
    expect(editor.revealLine(1)).toBe(0)
  })

  test("read-only editors ignore edits", () => {
    const model = new TextModel("locked")
    const editor = new EditorController(model, { readOnly: true })
    editor.type("x")
    editor.backspace()
    expect(model.value).toBe("locked")
  })

  test("key handling covers shortcuts", () => {
    const model = new TextModel("abc")
    const editor = new EditorController(model)
    expect(editor.handleKey("ArrowRight")).toBe(true)
    expect(editor.position.column).toBe(2)
    expect(editor.handleKey("a", { meta: true })).toBe(true)
    expect(editor.selection.head.column).toBe(4)
    expect(editor.handleKey("d", { meta: true })).toBe(true)
    expect(model.lineCount).toBe(2)
    expect(editor.handleKey("F5")).toBe(false)
  })
})
