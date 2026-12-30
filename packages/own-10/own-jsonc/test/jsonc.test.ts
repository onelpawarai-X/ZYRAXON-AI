// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import {
  ParseErrorCode,
  applyEdits,
  findNodeAtLocation,
  findNodeAtOffset,
  format,
  getLocation,
  getNodePath,
  getNodeValue,
  getPointer,
  modify,
  parse,
  parseTree,
  printParseErrorCode,
  scan,
  stripComments,
  visit,
  type ParseError,
} from '../src/index.ts'

const DOC = `{
  // leading comment
  "name": "zyraxon",
  "nested": { "enabled": true, "list": [1, 2, 3,], },
  /* block */
  "trailing": null,
}`

describe('parse', () => {
  test('reads comments and trailing commas', () => {
    const errors: ParseError[] = []
    const value = parse(DOC, errors, { allowTrailingComma: true })
    expect(errors).toEqual([])
    expect(value).toEqual({ name: 'zyraxon', nested: { enabled: true, list: [1, 2, 3] }, trailing: null })
  })

  test('reports trailing commas when disallowed', () => {
    const errors: ParseError[] = []
    parse('{"a": 1,}', errors)
    expect(errors.length).toBeGreaterThan(0)
  })

  test('flags comments when disallowed', () => {
    const errors: ParseError[] = []
    parse('{ // nope\n "a": 1 }', errors, { disallowComments: true })
    expect(errors.some((error) => error.error === ParseErrorCode.InvalidCommentToken)).toBe(true)
  })

  test('parses escapes, unicode and single quotes', () => {
    expect(parse('"a\\nb\\u0041"')).toBe('a\nbA')
    expect(parse("'single'")).toBe('single')
    expect(parse('"bad\\q"', [])).toBe('badq')
  })

  test('parses numbers in all supported shapes', () => {
    expect(parse('-1.5e3')).toBe(-1500)
    expect(parse('0')).toBe(0)
    const errors: ParseError[] = []
    parse('01', errors)
    expect(errors.some((error) => error.error === ParseErrorCode.InvalidNumberFormat)).toBe(true)
  })

  test('recovers from a missing closing brace', () => {
    const errors: ParseError[] = []
    const value = parse('{"a": 1', errors)
    expect(value).toEqual({ a: 1 })
    expect(errors.some((error) => error.error === ParseErrorCode.CloseBraceExpected)).toBe(true)
  })

  test('reports a value error for empty content', () => {
    const errors: ParseError[] = []
    expect(parse('', errors)).toBeUndefined()
    expect(errors[0]?.error).toBe(ParseErrorCode.ValueExpected)
    expect(parse('', [], { allowEmptyContent: true })).toBeUndefined()
  })

  test('reports trailing content', () => {
    const errors: ParseError[] = []
    parse('{} {}', errors)
    expect(errors.some((error) => error.error === ParseErrorCode.EndOfFileExpected)).toBe(true)
  })

  test('prints error codes by name', () => {
    expect(printParseErrorCode(ParseErrorCode.CommaExpected)).toBe('CommaExpected')
    expect(printParseErrorCode(99 as ParseErrorCode)).toBe('ParseErrorCode(99)')
  })
})

describe('tree', () => {
  test('tracks offsets and comment nodes', () => {
    const root = parseTree(DOC, [], { allowTrailingComma: true })!
    expect(root.type).toBe('object')
    expect(root.offset).toBe(0)
    expect(root.length).toBe(DOC.length)
    const comments = root.children!.filter((child) => child.type === 'comment')
    expect(comments).toHaveLength(2)
    expect(comments[0]!.value).toContain('leading comment')
  })

  test('resolves paths and values', () => {
    const root = parseTree(DOC, [], { allowTrailingComma: true })!
    const list = findNodeAtLocation(root, ['nested', 'list', 1])!
    expect(getNodeValue(list)).toBe(2)
    expect(getNodePath(list)).toEqual(['nested', 'list', 1])
    expect(findNodeAtLocation(root, ['missing'])).toBeUndefined()
    expect(findNodeAtLocation(root, ['name', 'x'])).toBeUndefined()
  })

  test('finds nodes at offsets', () => {
    const root = parseTree(DOC, [], { allowTrailingComma: true })!
    const offset = DOC.indexOf('zyraxon')
    const node = findNodeAtOffset(root, offset)!
    expect(node.value).toBe('zyraxon')
    expect(findNodeAtOffset(root, DOC.length + 10)).toBeUndefined()
  })

  test('getLocation reports path and property key state', () => {
    const keyOffset = DOC.indexOf('"name"') + 2
    expect(getLocation(DOC, keyOffset)).toMatchObject({ path: ['name'], isAtPropertyKey: true })
    const valueOffset = DOC.indexOf('zyraxon') + 1
    expect(getLocation(DOC, valueOffset).path).toEqual(['name'])
  })

  test('visit walks properties, values and comments', () => {
    const root = parseTree(DOC, [], { allowTrailingComma: true })!
    const seen: string[] = []
    visit(root, (node, path) => {
      if (node.type === 'property') seen.push(path.join('.'))
    })
    expect(seen).toContain('name')
    expect(seen).toContain('nested.list')
  })
})

describe('stripComments', () => {
  test('removes comments but keeps comment-like strings', () => {
    const input = '{"url": "http://x/*y*/", // gone\n "n": 1}'
    const stripped = stripComments(input)
    expect(stripped).toContain('"http://x/*y*/"')
    expect(stripped).not.toContain('gone')
    expect(JSON.parse(stripped)).toEqual({ url: 'http://x/*y*/', n: 1 })
  })
})

describe('scan', () => {
  test('produces trivia, comments and punctuation tokens', () => {
    const tokens = scan('{ // c\n "a": 1 }')
    expect(tokens.map((token) => token.type)).toEqual([
      'punctuation',
      'trivia',
      'comment',
      'trivia',
      'string',
      'punctuation',
      'trivia',
      'number',
      'trivia',
      'punctuation',
      'eof',
    ])
    expect(tokens.at(-1)!.type).toBe('eof')
  })

  test('marks comments as errors when disallowed', () => {
    const tokens = scan('// c', { disallowComments: true })
    expect(tokens[0]!.type).toBe('error')
  })

  test('flags unknown characters', () => {
    expect(scan('@').some((token) => token.type === 'error')).toBe(true)
  })
})

describe('format', () => {
  test('normalises indentation and spacing while keeping comments', () => {
    const input = '{"a":1,"b":[1,2],"c":{ },"d":true}'
    const output = format(input, { tabSize: 2 })
    expect(output).toBe(['{', '  "a": 1,', '  "b": [', '    1,', '    2', '  ],', '  "c": {},', '  "d": true', '}'].join('\n'))
    expect(parse(output)).toEqual({ a: 1, b: [1, 2], c: {}, d: true })
  })

  test('preserves comments and custom EOL', () => {
    const output = format('{"a":1 // keep\n}', { eol: '\r\n' })
    expect(output).toContain('// keep')
    expect(output).toContain('\r\n')
  })

  test('honours tab indentation', () => {
    expect(format('{"a":1}', { insertSpaces: false })).toBe('{\n\t"a": 1\n}')
  })
})

describe('modify and applyEdits', () => {
  test('replaces an existing value', () => {
    const text = '{\n  "a": 1\n}'
    const edits = modify(text, ['a'], 2)
    expect(applyEdits(text, edits)).toBe('{\n  "a": 2\n}')
  })

  test('adds a new property', () => {
    const text = '{\n  "a": 1\n}'
    const updated = applyEdits(text, modify(text, ['b'], { deep: true }))
    expect(parse(updated)).toEqual({ a: 1, b: { deep: true } })
  })

  test('adds into an empty object and array', () => {
    expect(parse(applyEdits('{}', modify('{}', ['a'], 1)))).toEqual({ a: 1 })
    expect(parse(applyEdits('[]', modify('[]', [0], 'x')))).toEqual(['x'])
  })

  test('appends and replaces array items', () => {
    const text = '[1, 2]'
    expect(parse(applyEdits(text, modify(text, [2], 3)))).toEqual([1, 2, 3])
    expect(parse(applyEdits(text, modify(text, [0], 9)))).toEqual([9, 2])
  })

  test('replaces the whole document for an empty path', () => {
    expect(applyEdits('{"a":1}', modify('{"a":1}', [], { b: 2 }))).toBe('{\n  "b": 2\n}')
  })

  test('returns no edits for a missing parent', () => {
    expect(modify('{"a":1}', ['x', 'y'], 1)).toEqual([])
  })

  test('rejects overlapping edits', () => {
    expect(() => applyEdits('abcd', [{ offset: 0, length: 3, content: 'x' }, { offset: 1, length: 1, content: 'y' }])).toThrow(
      'overlapping',
    )
  })
})

describe('getPointer', () => {
  test('resolves nested values and escapes', () => {
    const text = '{"a/b": {"~key": [10, 20]}}'
    expect(getPointer(text, '')).toEqual({ 'a/b': { '~key': [10, 20] } })
    expect(getPointer(text, '/a~1b/~0key/1')).toBe(20)
    expect(getPointer(text, '/a~1b/missing')).toBeUndefined()
    expect(() => getPointer(text, 'bad')).toThrow(SyntaxError)
  })
})
