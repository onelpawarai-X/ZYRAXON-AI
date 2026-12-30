// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * JSON with comments: parser, scanner, AST, error recovery, formatter and edit
 * operations.
 *
 * Replaces `jsonc-parser` with a dependency-free implementation that keeps the
 * familiar API (`parse`, `parseTree`, `modify`, `applyEdits`, `format`,
 * `findNodeAtLocation`, `getNodePath`, `visit`) and adds comment nodes in the
 * tree plus JSON Pointer queries.
 */

export enum ParseErrorCode {
  InvalidSymbol = 1,
  InvalidNumberFormat = 2,
  PropertyNameExpected = 3,
  ValueExpected = 4,
  ColonExpected = 5,
  CommaExpected = 6,
  CloseBraceExpected = 7,
  CloseBracketExpected = 8,
  EndOfFileExpected = 9,
  InvalidCommentToken = 10,
  UnexpectedEndOfComment = 11,
  UnexpectedEndOfString = 12,
  UnexpectedEndOfNumber = 13,
  InvalidUnicode = 14,
  InvalidEscapeCharacter = 15,
  InvalidCharacter = 16,
}

export interface ParseError {
  error: ParseErrorCode
  offset: number
  length: number
}

export type NodeType = 'object' | 'array' | 'property' | 'string' | 'number' | 'boolean' | 'null' | 'comment'

export interface Node {
  type: NodeType
  offset: number
  length: number
  value?: string | number | boolean | null
  children?: Node[]
  parent?: Node
  /** Offset of the `:` separating a property key and value. */
  colonOffset?: number
}

export interface ParseOptions {
  disallowComments?: boolean
  allowTrailingComma?: boolean
  allowEmptyContent?: boolean
}

export interface FormattingOptions {
  insertSpaces?: boolean
  tabSize?: number
  eol?: string
}

export interface Edit {
  offset: number
  length: number
  content: string
}

const WHITESPACE = new Set([' ', '\t', '\n', '\r', '\f', '\v', '\u00a0', '\ufeff'])

export function printParseErrorCode(code: ParseErrorCode): string {
  return ParseErrorCode[code] ?? `ParseErrorCode(${code})`
}

class Parser {
  private pos = 0
  private readonly length: number

  constructor(
    private readonly text: string,
    private readonly errors: ParseError[],
    private readonly options: ParseOptions,
  ) {
    this.length = text.length
  }

  private error(code: ParseErrorCode, offset: number, length = 1): void {
    this.errors.push({ error: code, offset, length })
  }

  /** Skip whitespace and comments, collecting comment nodes for `parent`. */
  private skipTrivia(parent?: Node): void {
    while (this.pos < this.length) {
      const ch = this.text[this.pos]!
      if (WHITESPACE.has(ch)) {
        this.pos++
        continue
      }
      if (ch !== '/') break
      const next = this.text[this.pos + 1]
      if (next !== '/' && next !== '*') break
      const start = this.pos
      if (next === '/') {
        while (this.pos < this.length && this.text[this.pos] !== '\n') this.pos++
      } else {
        this.pos += 2
        let closed = false
        while (this.pos < this.length) {
          if (this.text[this.pos] === '*' && this.text[this.pos + 1] === '/') {
            this.pos += 2
            closed = true
            break
          }
          this.pos++
        }
        if (!closed) this.error(ParseErrorCode.UnexpectedEndOfComment, start, this.pos - start)
      }
      if (this.options.disallowComments) this.error(ParseErrorCode.InvalidCommentToken, start, this.pos - start)
      parent?.children?.push({
        type: 'comment',
        offset: start,
        length: this.pos - start,
        value: this.text.slice(start, this.pos),
        parent,
      })
    }
  }

  parseDocument(): Node | undefined {
    this.skipTrivia()
    if (this.pos >= this.length) {
      if (!this.options.allowEmptyContent) this.error(ParseErrorCode.ValueExpected, this.pos, 0)
      return undefined
    }
    const root = this.parseValue()
    this.skipTrivia()
    if (this.pos < this.length) {
      this.error(ParseErrorCode.EndOfFileExpected, this.pos, this.length - this.pos)
    }
    return root
  }

  private parseValue(): Node | undefined {
    this.skipTrivia()
    const ch = this.text[this.pos]
    if (ch === undefined) {
      this.error(ParseErrorCode.ValueExpected, this.pos, 0)
      return undefined
    }
    if (ch === '{') return this.parseObject()
    if (ch === '[') return this.parseArray()
    if (ch === '"' || ch === "'") return this.parseString()
    if (ch === '-' || (ch >= '0' && ch <= '9')) return this.parseNumber()
    if (this.text.startsWith('true', this.pos)) return this.parseLiteral('true', true)
    if (this.text.startsWith('false', this.pos)) return this.parseLiteral('false', false)
    if (this.text.startsWith('null', this.pos)) return this.parseLiteral('null', null)
    this.error(ParseErrorCode.ValueExpected, this.pos, 1)
    this.pos++
    return undefined
  }

  private parseLiteral(literal: string, value: boolean | null): Node {
    const node: Node = {
      type: value === null ? 'null' : 'boolean',
      offset: this.pos,
      length: literal.length,
      value,
    }
    this.pos += literal.length
    return node
  }

  private parseObject(): Node {
    const node: Node = { type: 'object', offset: this.pos, length: 0, children: [] }
    this.pos++
    let expectingValue = false
    let needsComma = false
    for (;;) {
      this.skipTrivia(node)
      if (this.pos >= this.length) {
        this.error(ParseErrorCode.CloseBraceExpected, node.offset, 1)
        break
      }
      const ch = this.text[this.pos]!
      if (ch === '}') {
        this.pos++
        break
      }
      if (needsComma) {
        if (ch === ',') {
          this.pos++
          needsComma = false
          expectingValue = false
          this.skipTrivia(node)
          if (this.text[this.pos] === '}') {
            if (!this.options.allowTrailingComma) this.error(ParseErrorCode.PropertyNameExpected, this.pos - 1, 1)
            this.pos++
            break
          }
        } else {
          this.error(ParseErrorCode.CommaExpected, this.pos, 1)
          needsComma = false
        }
      }
      if (this.text[this.pos] === '}') {
        this.pos++
        break
      }
      const key = this.text[this.pos] === '"' || this.text[this.pos] === "'" ? this.parseString() : undefined
      if (!key) {
        this.error(ParseErrorCode.PropertyNameExpected, this.pos, 1)
        this.pos++
        continue
      }
      const property: Node = { type: 'property', offset: key.offset, length: 0, children: [key], parent: node }
      key.parent = property
      this.skipTrivia(property)
      if (this.text[this.pos] !== ':') {
        this.error(ParseErrorCode.ColonExpected, this.pos, 1)
      } else {
        property.colonOffset = this.pos
        this.pos++
      }
      const value = this.parseValue()
      if (value) {
        value.parent = property
        property.children!.push(value)
        property.length = value.offset + value.length - property.offset
      } else {
        property.length = Math.max(0, this.pos - property.offset)
      }
      node.children!.push(property)
      needsComma = true
      expectingValue = false
      void expectingValue
    }
    node.length = this.pos - node.offset
    return node
  }

  private parseArray(): Node {
    const node: Node = { type: 'array', offset: this.pos, length: 0, children: [] }
    this.pos++
    let needsComma = false
    for (;;) {
      this.skipTrivia(node)
      if (this.pos >= this.length) {
        this.error(ParseErrorCode.CloseBracketExpected, node.offset, 1)
        break
      }
      if (this.text[this.pos] === ']') {
        this.pos++
        break
      }
      if (needsComma) {
        if (this.text[this.pos] === ',') {
          this.pos++
          needsComma = false
          this.skipTrivia(node)
          if (this.text[this.pos] === ']') {
            if (!this.options.allowTrailingComma) this.error(ParseErrorCode.ValueExpected, this.pos - 1, 1)
            this.pos++
            break
          }
        } else {
          this.error(ParseErrorCode.CommaExpected, this.pos, 1)
          needsComma = false
        }
      }
      if (this.text[this.pos] === ']') {
        this.pos++
        break
      }
      const value = this.parseValue()
      if (value) {
        value.parent = node
        node.children!.push(value)
        needsComma = true
      } else if (this.pos < this.length && this.text[this.pos] !== ']') {
        this.pos++
      } else {
        break
      }
    }
    node.length = this.pos - node.offset
    return node
  }

  private parseString(): Node | undefined {
    const quote = this.text[this.pos]!
    const start = this.pos
    this.pos++
    let value = ''
    let closed = false
    while (this.pos < this.length) {
      const ch = this.text[this.pos]!
      if (ch === quote) {
        this.pos++
        closed = true
        break
      }
      if (ch === '\\') {
        const escapeStart = this.pos
        const next = this.text[this.pos + 1]
        this.pos += 2
        switch (next) {
          case '"':
          case "'":
          case '\\':
          case '/':
            value += next
            break
          case 'b':
            value += '\b'
            break
          case 'f':
            value += '\f'
            break
          case 'n':
            value += '\n'
            break
          case 'r':
            value += '\r'
            break
          case 't':
            value += '\t'
            break
          case 'u': {
            const hex = this.text.slice(this.pos, this.pos + 4)
            if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
              this.error(ParseErrorCode.InvalidUnicode, escapeStart, 6)
              this.pos += Math.min(4, this.length - this.pos)
            } else {
              value += String.fromCharCode(Number.parseInt(hex, 16))
              this.pos += 4
            }
            break
          }
          default:
            this.error(ParseErrorCode.InvalidEscapeCharacter, escapeStart, 2)
            value += next ?? ''
        }
        continue
      }
      if (ch === '\n' || ch === '\r') {
        this.error(ParseErrorCode.UnexpectedEndOfString, start, this.pos - start)
        break
      }
      value += ch
      this.pos++
    }
    if (!closed) this.error(ParseErrorCode.UnexpectedEndOfString, start, this.pos - start)
    return { type: 'string', offset: start, length: this.pos - start, value }
  }

  private parseNumber(): Node {
    const start = this.pos
    const rest = this.text.slice(start)
    const match = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(rest)
    if (!match) {
      this.error(ParseErrorCode.InvalidNumberFormat, start, 1)
      this.pos++
      return { type: 'number', offset: start, length: 1, value: Number.NaN }
    }
    const raw = match[0]
    const following = rest[raw.length]
    if (following !== undefined && !WHITESPACE.has(following) && !',}]/\n'.includes(following)) {
      this.error(ParseErrorCode.InvalidNumberFormat, start, raw.length + 1)
    }
    this.pos += raw.length
    const value = Number(raw)
    if (!Number.isFinite(value)) this.error(ParseErrorCode.InvalidNumberFormat, start, raw.length)
    return { type: 'number', offset: start, length: raw.length, value }
  }
}

export function parseTree(text: string, errors: ParseError[] = [], options: ParseOptions = {}): Node | undefined {
  return new Parser(text, errors, options).parseDocument()
}

export function parse(text: string, errors: ParseError[] = [], options: ParseOptions = {}): unknown {
  const root = parseTree(text, errors, options)
  return root ? getNodeValue(root) : undefined
}

export function getNodeValue(node: Node): unknown {
  switch (node.type) {
    case 'object': {
      const result: Record<string, unknown> = {}
      for (const child of node.children ?? []) {
        if (child.type !== 'property') continue
        const [key, value] = child.children ?? []
        if (key && value) result[String(key.value)] = getNodeValue(value)
      }
      return result
    }
    case 'array':
      return (node.children ?? []).filter((child) => child.type !== 'comment').map(getNodeValue)
    case 'property': {
      const value = node.children?.[1]
      return value ? getNodeValue(value) : undefined
    }
    case 'comment':
      return undefined
    default:
      return node.value
  }
}

export function getNodePath(node: Node): (string | number)[] {
  const path: (string | number)[] = []
  let current: Node | undefined = node
  while (current?.parent) {
    const parent: Node = current.parent
    if (parent.type === 'property' && current.type !== 'property') {
      path.unshift(String(parent.children?.[0]?.value ?? ''))
    } else if (parent.type === 'array') {
      const index = (parent.children ?? []).filter((child) => child.type !== 'comment').indexOf(current)
      path.unshift(index)
    }
    current = parent
  }
  return path
}

export function findNodeAtLocation(root: Node, path: readonly (string | number)[]): Node | undefined {
  let node: Node | undefined = root
  for (const segment of path) {
    if (!node) return undefined
    if (typeof segment === 'number') {
      if (node.type !== 'array') return undefined
      const items: Node[] = (node.children ?? []).filter((child) => child.type !== 'comment')
      node = items[segment]
    } else {
      if (node.type !== 'object') return undefined
      const property = (node.children ?? []).find(
        (child) => child.type === 'property' && String(child.children?.[0]?.value) === segment,
      )
      node = property?.children?.[1]
    }
  }
  return node
}

export function findNodeAtOffset(root: Node, offset: number, includeComments = false): Node | undefined {
  if (offset < root.offset || offset > root.offset + root.length) return undefined
  for (const child of root.children ?? []) {
    if (child.type === 'comment' && !includeComments) continue
    const found = findNodeAtOffset(child, offset, includeComments)
    if (found) return found
  }
  return root
}

export interface Location {
  path: (string | number)[]
  isAtPropertyKey: boolean
  previousNode?: Node
}

export function getLocation(text: string, offset: number): Location {
  const errors: ParseError[] = []
  const root = parseTree(text, errors, { allowTrailingComma: true })
  if (!root) return { path: [], isAtPropertyKey: false }
  const node = findNodeAtOffset(root, offset)
  if (!node) return { path: [], isAtPropertyKey: false }
  const path = getNodePath(node)
  const isAtPropertyKey =
    node.type === 'property' ||
    (node.parent?.type === 'property' && node.offset <= (node.parent.colonOffset ?? node.offset))
  return { path, isAtPropertyKey }
}

export type NodeVisitor = (node: Node, path: (string | number)[]) => void

export function visit(node: Node, visitor: NodeVisitor, path: (string | number)[] = []): void {
  if (node.type === 'property') {
    const [key, value] = node.children ?? []
    const keyPath = [...path, String(key?.value ?? '')]
    visitor(node, keyPath)
    if (key) visit(key, visitor, keyPath)
    if (value) visit(value, visitor, keyPath)
    return
  }
  visitor(node, path)
  if (node.type === 'array') {
    const comments = (node.children ?? []).filter((child) => child.type === 'comment')
    const items: Node[] = (node.children ?? []).filter((child) => child.type !== 'comment')
    for (const [index, child] of items.entries()) visit(child, visitor, [...path, index])
    for (const comment of comments) visit(comment, visitor, path)
    return
  }
  for (const child of node.children ?? []) visit(child, visitor, path)
}

/** Remove `//` and `/* *\/` comments while respecting string literals. */
export function stripComments(text: string): string {
  let result = ''
  let index = 0
  while (index < text.length) {
    const ch = text[index]!
    if (ch === '"' || ch === "'") {
      const start = index
      index++
      while (index < text.length) {
        if (text[index] === '\\') index += 2
        else if (text[index] === ch) {
          index++
          break
        } else index++
      }
      result += text.slice(start, index)
      continue
    }
    if (ch === '/' && text[index + 1] === '/') {
      while (index < text.length && text[index] !== '\n') index++
      continue
    }
    if (ch === '/' && text[index + 1] === '*') {
      index += 2
      while (index < text.length && !(text[index] === '*' && text[index + 1] === '/')) index++
      index = Math.min(text.length, index + 2)
      continue
    }
    result += ch
    index++
  }
  return result
}

export interface ScanToken {
  type: 'punctuation' | 'string' | 'number' | 'boolean' | 'null' | 'comment' | 'trivia' | 'eof' | 'error'
  value: string
  offset: number
  length: number
}

/** Tokenize JSONC, including comments and whitespace trivia. */
export function scan(text: string, options: ParseOptions = {}): ScanToken[] {
  const tokens: ScanToken[] = []
  let index = 0
  const push = (type: ScanToken['type'], start: number, end: number) =>
    tokens.push({ type, value: text.slice(start, end), offset: start, length: end - start })
  while (index < text.length) {
    const ch = text[index]!
    if (WHITESPACE.has(ch)) {
      const start = index
      while (index < text.length && WHITESPACE.has(text[index]!)) index++
      push('trivia', start, index)
      continue
    }
    if (ch === '/' && (text[index + 1] === '/' || text[index + 1] === '*')) {
      const start = index
      if (text[index + 1] === '/') {
        while (index < text.length && text[index] !== '\n') index++
      } else {
        index += 2
        while (index < text.length && !(text[index] === '*' && text[index + 1] === '/')) index++
        index = Math.min(text.length, index + 2)
      }
      push(options.disallowComments ? 'error' : 'comment', start, index)
      continue
    }
    if ('{}[],:'.includes(ch)) {
      push('punctuation', index, index + 1)
      index++
      continue
    }
    if (ch === '"' || ch === "'") {
      const start = index
      index++
      while (index < text.length) {
        if (text[index] === '\\') index += 2
        else if (text[index] === ch) {
          index++
          break
        } else index++
      }
      push('string', start, Math.min(index, text.length))
      continue
    }
    const literal = /^(?:true|false|null)/.exec(text.slice(index))?.[0]
    if (literal) {
      push(literal === 'null' ? 'null' : 'boolean', index, index + literal.length)
      index += literal.length
      continue
    }
    const number = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(text.slice(index))?.[0]
    if (number) {
      push('number', index, index + number.length)
      index += number.length
      continue
    }
    push('error', index, index + 1)
    index++
  }
  tokens.push({ type: 'eof', value: '', offset: text.length, length: 0 })
  return tokens
}

function detectIndent(text: string, options: FormattingOptions): string {
  const match = /\n([ \t]+)\S/.exec(text)
  if (match?.[1]) return match[1]
  return options.insertSpaces === false ? '\t' : ' '.repeat(options.tabSize ?? 2)
}

/** Re-format a JSONC document, preserving comments and string content. */
export function format(text: string, options: FormattingOptions = {}): string {
  const eol = options.eol ?? (text.includes('\r\n') ? '\r\n' : '\n')
  const indentUnit = detectIndent(text, options)
  const tokens = scan(text).filter((token) => token.type !== 'trivia')
  let depth = 0
  let out = ''
  let pendingSpace = false
  const newline = () => {
    out = out.replace(/[ \t]+$/, '')
    out += eol + indentUnit.repeat(depth)
  }
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!
    if (token.type === 'eof') break
    const next = tokens[i + 1]
    switch (token.value) {
      case '{':
      case '[': {
        const closer = token.value === '{' ? '}' : ']'
        if (next && next.value === closer) {
          out += token.value + closer
          i++
          break
        }
        out += token.value
        depth++
        newline()
        break
      }
      case '}':
      case ']':
        depth = Math.max(0, depth - 1)
        newline()
        out += token.value
        break
      case ',':
        out += ','
        newline()
        break
      case ':':
        out += ': '
        break
      default:
        if (pendingSpace) out += ' '
        out += token.type === 'comment' ? token.value : token.value
        pendingSpace = false
        if (next && next.value === ',') pendingSpace = false
    }
  }
  return out.trim()
}

/** Compute the edits needed to set `path` to `value`. */
export function modify(
  text: string,
  path: readonly (string | number)[],
  value: unknown,
  options: FormattingOptions = {},
): Edit[] {
  const errors: ParseError[] = []
  const root = parseTree(text, errors, { allowTrailingComma: true, allowEmptyContent: true })
  const indentUnit = detectIndent(text, options)
  const eol = options.eol ?? (text.includes('\r\n') ? '\r\n' : '\n')
  const stringify = (input: unknown, indentLevel: number): string => {
    const raw = JSON.stringify(input, null, indentUnit) ?? 'null'
    return raw.replace(/\n/g, `${eol}${indentUnit.repeat(indentLevel)}`)
  }

  if (!root) return [{ offset: 0, length: text.length, content: stringify(value, 0) }]
  if (path.length === 0) return [{ offset: 0, length: text.length, content: stringify(value, 0) }]

  const parentPath = path.slice(0, -1)
  const key = path[path.length - 1]!
  const parent = findNodeAtLocation(root, parentPath)
  if (!parent) return []

  if (parent.type === 'object' && typeof key === 'string') {
    const property = (parent.children ?? []).find(
      (child) => child.type === 'property' && String(child.children?.[0]?.value) === key,
    )
    if (property) {
      const existing = property.children?.[1]
      if (!existing) return []
      const depth = parentPath.length + 1
      return [{ offset: existing.offset, length: existing.length, content: stringify(value, depth) }]
    }
    const items = (parent.children ?? []).filter((child) => child.type === 'property')
    const last = items[items.length - 1]
    const depth = parentPath.length + 1
    const propertyText = `${JSON.stringify(key)}: ${stringify(value, depth)}`
    if (!last) {
      const close = parent.offset + parent.length - 1
      const inner = `${eol}${indentUnit.repeat(depth)}${propertyText}${eol}${indentUnit.repeat(parentPath.length)}`
      return [{ offset: close, length: 0, content: inner }]
    }
    const insertAt = last.offset + last.length
    return [{ offset: insertAt, length: 0, content: `,${eol}${indentUnit.repeat(depth)}${propertyText}` }]
  }

  if (parent.type === 'array' && typeof key === 'number') {
    const items = (parent.children ?? []).filter((child) => child.type !== 'comment')
    const depth = parentPath.length + 1
    const existing = items[key]
    if (existing) return [{ offset: existing.offset, length: existing.length, content: stringify(value, depth) }]
    const last = items[items.length - 1]
    if (!last) {
      const close = parent.offset + parent.length - 1
      const inner = `${eol}${indentUnit.repeat(depth)}${stringify(value, depth)}${eol}${indentUnit.repeat(parentPath.length)}`
      return [{ offset: close, length: 0, content: inner }]
    }
    const insertAt = last.offset + last.length
    return [{ offset: insertAt, length: 0, content: `,${eol}${indentUnit.repeat(depth)}${stringify(value, depth)}` }]
  }

  return []
}

/** Apply edits produced by {@link modify} (or hand-written) to `text`. */
export function applyEdits(text: string, edits: readonly Edit[]): string {
  const sorted = [...edits].sort((a, b) => b.offset - a.offset || b.length - a.length)
  let result = text
  let lastOffset = Number.POSITIVE_INFINITY
  for (const edit of sorted) {
    if (edit.offset + edit.length > lastOffset) throw new RangeError('overlapping edits')
    result = result.slice(0, edit.offset) + edit.content + result.slice(edit.offset + edit.length)
    lastOffset = edit.offset
  }
  return result
}

/** RFC 6901 JSON Pointer lookup against a parsed document. */
export function getPointer(text: string, pointer: string, options: ParseOptions = {}): unknown {
  if (pointer === '') return parse(text, [], options)
  if (!pointer.startsWith('/')) throw new SyntaxError('JSON pointer must start with "/"')
  const segments = pointer
    .slice(1)
    .split('/')
    .map((segment) => segment.replace(/~1/g, '/').replace(/~0/g, '~'))
  let current: unknown = parse(text, [], options)
  for (const segment of segments) {
    if (Array.isArray(current)) {
      const index = Number(segment)
      if (!Number.isInteger(index)) return undefined
      current = current[index]
    } else if (typeof current === 'object' && current !== null) {
      current = (current as Record<string, unknown>)[segment]
    } else {
      return undefined
    }
  }
  return current
}
