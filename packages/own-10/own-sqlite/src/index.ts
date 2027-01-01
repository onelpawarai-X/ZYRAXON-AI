// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Embedded SQL engine with paged persistence and a write-ahead log.
 *
 * Replaces `sql.js` for local desktop data: a real tokenizer, parser and
 * executor (SELECT with joins/aggregates/grouping, INSERT/UPDATE/DELETE, DDL,
 * transactions) backed by a page file plus a replayable WAL, with the familiar
 * `exec`/`run`/`prepare`/`export` API.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export type Value = null | number | string | boolean | Uint8Array
export type Row = Record<string, Value>
export type ColumnType = 'integer' | 'real' | 'text' | 'blob' | 'boolean' | 'any'

export interface ColumnDef {
  name: string
  type: ColumnType
  primaryKey?: boolean
  notNull?: boolean
  unique?: boolean
  default?: Value
}

export interface Table {
  name: string
  columns: ColumnDef[]
  rows: Row[]
  /** column name → value key → row positions */
  indexes: Record<string, Record<string, number[]>>
}

export interface QueryResult {
  columns: string[]
  rows: Value[][]
  changes: number
  lastInsertRowid: number
}

export interface DatabaseMetrics {
  statements: number
  selects: number
  inserts: number
  updates: number
  deletes: number
  indexLookups: number
  walRecords: number
  checkpoints: number
  pageWrites: number
}

export class SqlError extends Error {
  constructor(message: string, readonly offset?: number) {
    super(offset === undefined ? message : `${message} (at offset ${offset})`)
    this.name = 'SqlError'
  }
}

const MAGIC = 'ZYSQLDB1'
const HEADER_SIZE = 32
const DEFAULT_PAGE_SIZE = 4096

// ---------------------------------------------------------------------------
// Tokenizer
// ---------------------------------------------------------------------------

type TokenType = 'ident' | 'number' | 'string' | 'punct' | 'keyword' | 'param' | 'eof'

interface Token {
  type: TokenType
  value: string
  offset: number
}

const KEYWORDS = new Set(
  (
    'select distinct from where group by having order limit offset insert into values update set delete create table if not exists drop index on ' +
    'primary key not null default unique and or is in like between as join inner left right outer asc desc begin commit rollback transaction ' +
    'count sum avg min max upper lower length abs coalesce true false case when then else end'
  ).split(' '),
)

export function tokenize(sql: string): Token[] {
  const tokens: Token[] = []
  let index = 0
  while (index < sql.length) {
    const ch = sql[index]!
    if (/\s/.test(ch)) {
      index++
      continue
    }
    if (ch === '-' && sql[index + 1] === '-') {
      while (index < sql.length && sql[index] !== '\n') index++
      continue
    }
    if (ch === '/' && sql[index + 1] === '*') {
      index += 2
      while (index < sql.length && !(sql[index] === '*' && sql[index + 1] === '/')) index++
      index += 2
      continue
    }
    const start = index
    if (/[A-Za-z_]/.test(ch)) {
      while (index < sql.length && /[A-Za-z0-9_$]/.test(sql[index]!)) index++
      const word = sql.slice(start, index)
      tokens.push({ type: KEYWORDS.has(word.toLowerCase()) ? 'keyword' : 'ident', value: word, offset: start })
      continue
    }
    if (ch === '"' || ch === '`') {
      index++
      let value = ''
      while (index < sql.length && sql[index] !== ch) {
        if (sql[index] === ch && sql[index + 1] === ch) {
          value += ch
          index += 2
          continue
        }
        value += sql[index]
        index++
      }
      if (sql[index] !== ch) throw new SqlError('unterminated quoted identifier', start)
      index++
      tokens.push({ type: 'ident', value, offset: start })
      continue
    }
    if (ch === "'") {
      index++
      let value = ''
      while (index < sql.length) {
        if (sql[index] === "'" && sql[index + 1] === "'") {
          value += "'"
          index += 2
          continue
        }
        if (sql[index] === "'") break
        value += sql[index]
        index++
      }
      if (sql[index] !== "'") throw new SqlError('unterminated string literal', start)
      index++
      tokens.push({ type: 'string', value, offset: start })
      continue
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(sql[index + 1] ?? ''))) {
      while (index < sql.length && /[0-9.]/.test(sql[index]!)) index++
      if (/[eE]/.test(sql[index] ?? '')) {
        index++
        if (/[+-]/.test(sql[index] ?? '')) index++
        while (index < sql.length && /[0-9]/.test(sql[index]!)) index++
      }
      tokens.push({ type: 'number', value: sql.slice(start, index), offset: start })
      continue
    }
    if (ch === '?' || (ch === ':' && /[A-Za-z_]/.test(sql[index + 1] ?? ''))) {
      index++
      if (ch === ':') while (index < sql.length && /[A-Za-z0-9_]/.test(sql[index]!)) index++
      tokens.push({ type: 'param', value: sql.slice(start, index), offset: start })
      continue
    }
    const two = sql.slice(index, index + 2)
    if (['<=', '>=', '<>', '!=', '||'].includes(two)) {
      tokens.push({ type: 'punct', value: two, offset: start })
      index += 2
      continue
    }
    if ('(),;*=<>+-/%.'.includes(ch)) {
      tokens.push({ type: 'punct', value: ch, offset: start })
      index++
      continue
    }
    throw new SqlError(`unexpected character ${ch}`, start)
  }
  tokens.push({ type: 'eof', value: '', offset: sql.length })
  return tokens
}

// ---------------------------------------------------------------------------
// Expression AST and parser
// ---------------------------------------------------------------------------

export type Expr =
  | { kind: 'literal'; value: Value }
  | { kind: 'column'; table?: string; name: string }
  | { kind: 'param'; index: number }
  | { kind: 'unary'; op: '-' | 'not'; expr: Expr }
  | { kind: 'binary'; op: string; left: Expr; right: Expr }
  | { kind: 'call'; name: string; args: Expr[]; distinct?: boolean }
  | { kind: 'star'; table?: string }
  | { kind: 'isnull'; expr: Expr; not: boolean }
  | { kind: 'in'; expr: Expr; values: Expr[]; not: boolean }
  | { kind: 'between'; expr: Expr; low: Expr; high: Expr; not: boolean }
  | { kind: 'case'; whens: { when: Expr; then: Expr }[]; else?: Expr }

export type SelectItem = { expr: Expr; alias?: string }

export type Statement =
  | { kind: 'create_table'; name: string; ifNotExists: boolean; columns: ColumnDef[] }
  | { kind: 'drop_table'; name: string; ifExists: boolean }
  | { kind: 'create_index'; name: string; table: string; column: string; unique: boolean }
  | { kind: 'insert'; table: string; columns?: string[]; values: Expr[][] }
  | {
      kind: 'select'
      distinct: boolean
      items: SelectItem[]
      from?: { table: string; alias: string }
      joins: { table: string; alias: string; on: Expr; type: 'inner' | 'left' }[]
      where?: Expr
      groupBy: Expr[]
      having?: Expr
      orderBy: { expr: Expr; desc: boolean }[]
      limit?: Expr
      offset?: Expr
    }
  | { kind: 'update'; table: string; assignments: { column: string; expr: Expr }[]; where?: Expr }
  | { kind: 'delete'; table: string; where?: Expr }
  | { kind: 'begin' } | { kind: 'commit' } | { kind: 'rollback' }

class Parser {
  private index = 0
  constructor(private readonly tokens: Token[]) {}

  private peek(offset = 0): Token {
    return this.tokens[Math.min(this.index + offset, this.tokens.length - 1)]!
  }

  private next(): Token {
    return this.tokens[this.index++]!
  }

  private isKeyword(...words: string[]): boolean {
    const token = this.peek()
    return token.type === 'keyword' && words.includes(token.value.toLowerCase())
  }

  private eatKeyword(...words: string[]): boolean {
    if (!this.isKeyword(...words)) return false
    this.index++
    return true
  }

  private expectKeyword(word: string): void {
    if (!this.eatKeyword(word)) throw new SqlError(`expected ${word.toUpperCase()} but found ${this.peek().value || 'end of input'}`, this.peek().offset)
  }

  private isPunct(value: string): boolean {
    return this.peek().type === 'punct' && this.peek().value === value
  }

  private eatPunct(value: string): boolean {
    if (!this.isPunct(value)) return false
    this.index++
    return true
  }

  private expectPunct(value: string): void {
    if (!this.eatPunct(value)) throw new SqlError(`expected '${value}' but found ${this.peek().value || 'end of input'}`, this.peek().offset)
  }

  private identifier(): string {
    const token = this.next()
    if (token.type !== 'ident' && token.type !== 'keyword') throw new SqlError('expected identifier', token.offset)
    return token.value
  }

  private paramIndex = 0

  parseStatement(): Statement {
    const token = this.peek()
    const keyword = token.type === 'keyword' ? token.value.toLowerCase() : ''
    switch (keyword) {
      case 'create':
        return this.parseCreate()
      case 'drop':
        return this.parseDrop()
      case 'insert':
        return this.parseInsert()
      case 'select':
        return this.parseSelect()
      case 'update':
        return this.parseUpdate()
      case 'delete':
        return this.parseDelete()
      case 'begin':
        this.next()
        this.eatKeyword('transaction')
        return { kind: 'begin' }
      case 'commit':
        this.next()
        this.eatKeyword('transaction')
        return { kind: 'commit' }
      case 'rollback':
        this.next()
        this.eatKeyword('transaction')
        return { kind: 'rollback' }
      default:
        throw new SqlError(`unsupported statement ${token.value || 'end of input'}`, token.offset)
    }
  }

  private parseCreate(): Statement {
    this.expectKeyword('create')
    if (this.eatKeyword('index')) {
      const unique = this.eatKeyword('unique')
      const name = this.identifier()
      this.expectKeyword('on')
      const table = this.identifier()
      this.expectPunct('(')
      const column = this.identifier()
      this.expectPunct(')')
      return { kind: 'create_index', name, table, column, unique }
    }
    this.expectKeyword('table')
    let ifNotExists = false
    if (this.eatKeyword('if')) {
      this.expectKeyword('not')
      this.expectKeyword('exists')
      ifNotExists = true
    }
    const name = this.identifier()
    this.expectPunct('(')
    const columns: ColumnDef[] = []
    while (!this.isPunct(')')) {
      const columnName = this.identifier()
      const typeToken = this.next()
      const type = typeToken.value.toLowerCase()
      if (!['integer', 'int', 'real', 'float', 'double', 'text', 'varchar', 'blob', 'boolean', 'bool', 'any'].includes(type)) {
        throw new SqlError(`unsupported column type ${typeToken.value}`, typeToken.offset)
      }
      const column: ColumnDef = {
        name: columnName,
        type: type === 'int' ? 'integer' : type === 'float' || type === 'double' ? 'real' : type === 'varchar' ? 'text' : type === 'bool' ? 'boolean' : (type as ColumnType),
      }
      for (;;) {
        if (this.eatKeyword('primary')) {
          this.expectKeyword('key')
          column.primaryKey = true
          column.notNull = true
        } else if (this.eatKeyword('not')) {
          this.expectKeyword('null')
          column.notNull = true
        } else if (this.eatKeyword('unique')) {
          column.unique = true
        } else if (this.eatKeyword('default')) {
          column.default = this.parseDefaultValue()
        } else break
      }
      columns.push(column)
      if (!this.eatPunct(',')) break
    }
    this.expectPunct(')')
    return { kind: 'create_table', name, ifNotExists, columns }
  }

  private parseDefaultValue(): Value {
    const token = this.next()
    if (token.type === 'string') return token.value
    if (token.type === 'number') return Number(token.value)
    if (token.type === 'keyword' && token.value.toLowerCase() === 'null') return null
    if (token.type === 'keyword' && token.value.toLowerCase() === 'true') return true
    if (token.type === 'keyword' && token.value.toLowerCase() === 'false') return false
    throw new SqlError('unsupported default value', token.offset)
  }

  private parseDrop(): Statement {
    this.expectKeyword('drop')
    this.expectKeyword('table')
    let ifExists = false
    if (this.eatKeyword('if')) {
      this.expectKeyword('exists')
      ifExists = true
    }
    return { kind: 'drop_table', name: this.identifier(), ifExists }
  }

  private parseInsert(): Statement {
    this.expectKeyword('insert')
    this.expectKeyword('into')
    const table = this.identifier()
    let columns: string[] | undefined
    if (this.isPunct('(')) {
      this.next()
      columns = []
      while (!this.isPunct(')')) {
        columns.push(this.identifier())
        if (!this.eatPunct(',')) break
      }
      this.expectPunct(')')
    }
    this.expectKeyword('values')
    const values: Expr[][] = []
    do {
      this.expectPunct('(')
      const row: Expr[] = []
      while (!this.isPunct(')')) {
        row.push(this.parseExpression())
        if (!this.eatPunct(',')) break
      }
      this.expectPunct(')')
      values.push(row)
    } while (this.eatPunct(','))
    return { kind: 'insert', table, columns, values }
  }

  private parseSelect(): Statement {
    this.expectKeyword('select')
    const distinct = this.eatKeyword('distinct')
    const items: SelectItem[] = []
    do {
      if (this.isPunct('*')) {
        this.next()
        items.push({ expr: { kind: 'star' } })
      } else if (this.peek().type === 'ident' && this.peek(1).type === 'punct' && this.peek(1).value === '.' && this.peek(2).value === '*') {
        const table = this.identifier()
        this.next()
        this.next()
        items.push({ expr: { kind: 'star', table } })
      } else {
        const expr = this.parseExpression()
        let alias: string | undefined
        if (this.eatKeyword('as')) alias = this.identifier()
        else if (this.peek().type === 'ident') alias = this.identifier()
        items.push({ expr, alias })
      }
    } while (this.eatPunct(','))

    let from: { table: string; alias: string } | undefined
    const joins: { table: string; alias: string; on: Expr; type: 'inner' | 'left' }[] = []
    if (this.eatKeyword('from')) {
      const table = this.identifier()
      const alias = this.eatKeyword('as') ? this.identifier() : this.peek().type === 'ident' && !this.isKeyword('where', 'group', 'order', 'limit', 'join', 'inner', 'left') ? this.identifier() : table
      from = { table, alias }
      for (;;) {
        let joinType: 'inner' | 'left' = 'inner'
        if (this.eatKeyword('inner')) this.expectKeyword('join')
        else if (this.eatKeyword('left')) {
          this.eatKeyword('outer')
          this.expectKeyword('join')
          joinType = 'left'
        } else if (this.eatKeyword('join')) {
          // default inner join
        } else break
        const joinTable = this.identifier()
        const joinAlias = this.eatKeyword('as') ? this.identifier() : joinTable
        this.expectKeyword('on')
        joins.push({ table: joinTable, alias: joinAlias, on: this.parseExpression(), type: joinType })
      }
    }

    const where = this.eatKeyword('where') ? this.parseExpression() : undefined
    const groupBy: Expr[] = []
    if (this.eatKeyword('group')) {
      this.expectKeyword('by')
      do groupBy.push(this.parseExpression())
      while (this.eatPunct(','))
    }
    const having = this.eatKeyword('having') ? this.parseExpression() : undefined
    const orderBy: { expr: Expr; desc: boolean }[] = []
    if (this.eatKeyword('order')) {
      this.expectKeyword('by')
      do {
        const expr = this.parseExpression()
        const desc = this.eatKeyword('desc')
        if (!desc) this.eatKeyword('asc')
        orderBy.push({ expr, desc })
      } while (this.eatPunct(','))
    }
    let limit: Expr | undefined
    let offset: Expr | undefined
    if (this.eatKeyword('limit')) {
      limit = this.parseExpression()
      if (this.eatKeyword('offset')) offset = this.parseExpression()
    }
    return { kind: 'select', distinct, items, from, joins, where, groupBy, having, orderBy, limit, offset }
  }

  private parseUpdate(): Statement {
    this.expectKeyword('update')
    const table = this.identifier()
    this.expectKeyword('set')
    const assignments: { column: string; expr: Expr }[] = []
    do {
      const column = this.identifier()
      this.expectPunct('=')
      assignments.push({ column, expr: this.parseExpression() })
    } while (this.eatPunct(','))
    const where = this.eatKeyword('where') ? this.parseExpression() : undefined
    return { kind: 'update', table, assignments, where }
  }

  private parseDelete(): Statement {
    this.expectKeyword('delete')
    this.expectKeyword('from')
    const table = this.identifier()
    const where = this.eatKeyword('where') ? this.parseExpression() : undefined
    return { kind: 'delete', table, where }
  }

  parseExpression(minPrecedence = 0): Expr {
    let left = this.parseUnary()
    for (;;) {
      const token = this.peek()
      const op = token.type === 'punct' ? token.value : token.type === 'keyword' ? token.value.toLowerCase() : ''
      const precedence = PRECEDENCE[op]
      if (precedence === undefined || precedence < minPrecedence) break
      if (op === 'is') {
        this.next()
        const not = this.eatKeyword('not')
        this.expectKeyword('null')
        left = { kind: 'isnull', expr: left, not }
        continue
      }
      if (op === 'not' && this.peek(1).value.toLowerCase() === 'in') {
        this.next()
        this.next()
        left = this.parseIn(left, true)
        continue
      }
      if (op === 'in') {
        this.next()
        left = this.parseIn(left, false)
        continue
      }
      if (op === 'between') {
        this.next()
        const low = this.parseExpression(precedence + 1)
        this.expectKeyword('and')
        const high = this.parseExpression(precedence + 1)
        left = { kind: 'between', expr: left, low, high, not: false }
        continue
      }
      if (op === 'not' && this.peek(1).value.toLowerCase() === 'between') {
        this.next()
        this.next()
        const low = this.parseExpression(precedence + 1)
        this.expectKeyword('and')
        const high = this.parseExpression(precedence + 1)
        left = { kind: 'between', expr: left, low, high, not: true }
        continue
      }
      this.next()
      const right = this.parseExpression(precedence + 1)
      left = { kind: 'binary', op, left, right }
    }
    return left
  }

  private parseIn(expr: Expr, not: boolean): Expr {
    this.expectPunct('(')
    const values: Expr[] = []
    while (!this.isPunct(')')) {
      values.push(this.parseExpression())
      if (!this.eatPunct(',')) break
    }
    this.expectPunct(')')
    return { kind: 'in', expr, values, not }
  }

  private parseUnary(): Expr {
    if (this.eatPunct('-')) return { kind: 'unary', op: '-', expr: this.parseUnary() }
    if (this.eatKeyword('not')) return { kind: 'unary', op: 'not', expr: this.parseUnary() }
    return this.parsePrimary()
  }

  private parsePrimary(): Expr {
    const token = this.next()
    if (token.type === 'number') return { kind: 'literal', value: Number(token.value) }
    if (token.type === 'string') return { kind: 'literal', value: token.value }
    if (token.type === 'param') return { kind: 'param', index: this.paramIndex++ }
    if (token.type === 'punct' && token.value === '(') {
      const expr = this.parseExpression()
      this.expectPunct(')')
      return expr
    }
    if (token.type === 'keyword') {
      const word = token.value.toLowerCase()
      if (word === 'null') return { kind: 'literal', value: null }
      if (word === 'true') return { kind: 'literal', value: true }
      if (word === 'false') return { kind: 'literal', value: false }
      if (word === 'case') {
        const whens: { when: Expr; then: Expr }[] = []
        let elseExpr: Expr | undefined
        while (this.eatKeyword('when')) {
          const when = this.parseExpression()
          this.expectKeyword('then')
          whens.push({ when, then: this.parseExpression() })
        }
        if (this.eatKeyword('else')) elseExpr = this.parseExpression()
        this.expectKeyword('end')
        return { kind: 'case', whens, else: elseExpr }
      }
      if (this.isPunct('(')) {
        return this.parseCall(token.value)
      }
    }
    if (token.type === 'ident') {
      if (this.isPunct('(')) return this.parseCall(token.value)
      if (this.isPunct('.')) {
        this.next()
        const name = this.identifier()
        return { kind: 'column', table: token.value, name }
      }
      return { kind: 'column', name: token.value }
    }
    throw new SqlError(`unexpected token ${token.value || 'end of input'}`, token.offset)
  }

  private parseCall(name: string): Expr {
    this.expectPunct('(')
    const args: Expr[] = []
    const distinct = this.eatKeyword('distinct')
    while (!this.isPunct(')')) {
      if (this.isPunct('*')) {
        this.next()
        args.push({ kind: 'star' })
      } else {
        args.push(this.parseExpression())
      }
      if (!this.eatPunct(',')) break
    }
    this.expectPunct(')')
    return { kind: 'call', name: name.toLowerCase(), args, distinct }
  }
}

const PRECEDENCE: Record<string, number> = {
  or: 1,
  and: 2,
  '=': 3,
  '<>': 3,
  '!=': 3,
  '<': 3,
  '<=': 3,
  '>': 3,
  '>=': 3,
  like: 3,
  in: 3,
  is: 3,
  between: 3,
  '||': 4,
  '+': 5,
  '-': 5,
  '*': 6,
  '/': 6,
  '%': 6,
}

export function parse(sql: string): Statement {
  return new Parser(tokenize(sql)).parseStatement()
}

// ---------------------------------------------------------------------------
// Evaluation
// ---------------------------------------------------------------------------

interface EvalContext {
  sources: Record<string, Row>
  merged: Row
  params: Value[]
  group?: Row[]
}

function toNumber(value: Value): number {
  if (typeof value === 'number') return value
  if (typeof value === 'boolean') return value ? 1 : 0
  if (typeof value === 'string') {
    const parsed = Number(value)
    return Number.isNaN(parsed) ? 0 : parsed
  }
  return 0
}

function compare(left: Value, right: Value): number {
  if (left === null && right === null) return 0
  if (left === null) return -1
  if (right === null) return 1
  if (typeof left === 'number' || typeof right === 'number') return toNumber(left) - toNumber(right)
  return String(left).localeCompare(String(right))
}

function likeToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.')
  return new RegExp(`^${escaped}$`, 'i')
}

function aggregate(name: string, values: Value[]): Value {
  switch (name) {
    case 'count':
      return values.filter((value) => value !== null).length
    case 'sum':
      return values.reduce<number>((sum, value) => sum + toNumber(value), 0)
    case 'avg': {
      const numbers = values.filter((value) => value !== null)
      return numbers.length === 0 ? null : numbers.reduce<number>((sum, value) => sum + toNumber(value), 0) / numbers.length
    }
    case 'min':
      return values.length === 0 ? null : values.reduce((best, value) => (compare(value, best) < 0 ? value : best))
    case 'max':
      return values.length === 0 ? null : values.reduce((best, value) => (compare(value, best) > 0 ? value : best))
    default:
      throw new SqlError(`unknown aggregate ${name}`)
  }
}

const AGGREGATES = new Set(['count', 'sum', 'avg', 'min', 'max'])

export function evaluate(expr: Expr, context: EvalContext): Value {
  switch (expr.kind) {
    case 'literal':
      return expr.value
    case 'param':
      return context.params[expr.index] ?? null
    case 'column': {
      if (expr.table) {
        const row = context.sources[expr.table]
        if (!row) throw new SqlError(`unknown table alias ${expr.table}`)
        return row[expr.name] ?? null
      }
      if (expr.name in context.merged) return context.merged[expr.name] ?? null
      throw new SqlError(`unknown column ${expr.name}`)
    }
    case 'star':
      return null
    case 'unary': {
      const value = evaluate(expr.expr, context)
      if (expr.op === '-') return -toNumber(value)
      return !value ? true : false
    }
    case 'isnull': {
      const value = evaluate(expr.expr, context)
      const result = value === null || value === undefined
      return expr.not ? !result : result
    }
    case 'between': {
      const value = evaluate(expr.expr, context)
      const inside = compare(value, evaluate(expr.low, context)) >= 0 && compare(value, evaluate(expr.high, context)) <= 0
      return expr.not ? !inside : inside
    }
    case 'in': {
      const value = evaluate(expr.expr, context)
      const found = expr.values.some((candidate) => compare(value, evaluate(candidate, context)) === 0)
      return expr.not ? !found : found
    }
    case 'case': {
      for (const branch of expr.whens) {
        if (evaluate(branch.when, context)) return evaluate(branch.then, context)
      }
      return expr.else ? evaluate(expr.else, context) : null
    }
    case 'binary': {
      if (expr.op === 'and') return Boolean(evaluate(expr.left, context)) && Boolean(evaluate(expr.right, context))
      if (expr.op === 'or') return Boolean(evaluate(expr.left, context)) || Boolean(evaluate(expr.right, context))
      const left = evaluate(expr.left, context)
      const right = evaluate(expr.right, context)
      switch (expr.op) {
        case '=':
          return compare(left, right) === 0
        case '<>':
        case '!=':
          return compare(left, right) !== 0
        case '<':
          return compare(left, right) < 0
        case '<=':
          return compare(left, right) <= 0
        case '>':
          return compare(left, right) > 0
        case '>=':
          return compare(left, right) >= 0
        case '+':
          return typeof left === 'string' || typeof right === 'string' ? `${left ?? ''}${right ?? ''}` : toNumber(left) + toNumber(right)
        case '-':
          return toNumber(left) - toNumber(right)
        case '*':
          return toNumber(left) * toNumber(right)
        case '/': {
          const divisor = toNumber(right)
          if (divisor === 0) throw new SqlError('division by zero')
          return toNumber(left) / divisor
        }
        case '%':
          return toNumber(left) % toNumber(right)
        case '||':
          return `${left ?? ''}${right ?? ''}`
        case 'like':
          return likeToRegExp(String(right ?? '')).test(String(left ?? ''))
        default:
          throw new SqlError(`unsupported operator ${expr.op}`)
      }
    }
    case 'call': {
      const name = expr.name
      if (AGGREGATES.has(name)) {
        if (!context.group) throw new SqlError(`aggregate ${name} requires a group context`)
        const values: Value[] = []
        for (const row of context.group) {
          const rowContext: EvalContext = { ...context, merged: row, group: undefined }
          for (const arg of expr.args) {
            if (arg.kind === 'star') values.push(1)
            else values.push(evaluate(arg, rowContext))
          }
        }
        const filtered = expr.distinct ? [...new Set(values.map((value) => JSON.stringify(value)))] .map((json) => JSON.parse(json) as Value) : values
        return aggregate(name, filtered)
      }
      const args = expr.args.map((arg) => evaluate(arg, context))
      switch (name) {
        case 'upper':
          return String(args[0] ?? '').toUpperCase()
        case 'lower':
          return String(args[0] ?? '').toLowerCase()
        case 'length':
          return String(args[0] ?? '').length
        case 'abs':
          return Math.abs(toNumber(args[0] ?? 0))
        case 'coalesce':
          return args.find((value) => value !== null && value !== undefined) ?? null
        default:
          throw new SqlError(`unknown function ${name}`)
      }
    }
    default:
      throw new SqlError('unsupported expression')
  }
}

function containsAggregate(expr: Expr): boolean {
  if (expr.kind === 'call') return AGGREGATES.has(expr.name) || expr.args.some(containsAggregate)
  if (expr.kind === 'binary') return containsAggregate(expr.left) || containsAggregate(expr.right)
  if (expr.kind === 'unary') return containsAggregate(expr.expr)
  if (expr.kind === 'isnull') return containsAggregate(expr.expr)
  if (expr.kind === 'in') return containsAggregate(expr.expr) || expr.values.some(containsAggregate)
  if (expr.kind === 'between') return containsAggregate(expr.expr) || containsAggregate(expr.low) || containsAggregate(expr.high)
  if (expr.kind === 'case') return expr.whens.some((branch) => containsAggregate(branch.when) || containsAggregate(branch.then)) || (expr.else ? containsAggregate(expr.else) : false)
  return false
}

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

interface Snapshot {
  tables: Table[]
}

function emptyIndexes(columns: ColumnDef[]): Record<string, Record<string, number[]>> {
  const indexes: Record<string, Record<string, number[]>> = {}
  for (const column of columns) if (column.primaryKey || column.unique) indexes[column.name] = {}
  return indexes
}

function indexKey(value: Value): string {
  return `${typeof value}:${String(value)}`
}

function rebuildIndexes(table: Table): void {
  const existing = Object.keys(table.indexes)
  const fresh = emptyIndexes(table.columns)
  for (const column of existing) fresh[column] ??= {}
  table.indexes = fresh
  table.rows.forEach((row, position) => {
    for (const column of Object.keys(table.indexes)) {
      const key = indexKey(row[column] ?? null)
      ;(table.indexes[column]![key] ??= []).push(position)
    }
  })
}

function serializeSnapshot(snapshot: Snapshot): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(snapshot))
}

function deserializeSnapshot(bytes: Uint8Array): Snapshot {
  const parsed = JSON.parse(new TextDecoder().decode(bytes)) as Snapshot
  for (const table of parsed.tables) rebuildIndexes(table)
  return parsed
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (let index = 0; index < bytes.length; index++) {
    crc ^= bytes[index]!
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1
  }
  return (crc ^ 0xffffffff) >>> 0
}

export class Database {
  private tables = new Map<string, Table>()
  private snapshot: Snapshot | undefined
  private inTransaction = false
  readonly metrics: DatabaseMetrics = {
    statements: 0,
    selects: 0,
    inserts: 0,
    updates: 0,
    deletes: 0,
    indexLookups: 0,
    walRecords: 0,
    checkpoints: 0,
    pageWrites: 0,
  }

  constructor(
    readonly path?: string,
    private readonly pageSize = DEFAULT_PAGE_SIZE,
  ) {
    if (path && existsSync(path)) this.loadFromDisk()
    if (path && existsSync(this.walPath)) this.replayWal()
  }

  private get walPath(): string {
    return `${this.path}-wal`
  }

  static load(bytes: Uint8Array, pageSize = DEFAULT_PAGE_SIZE): Database {
    const database = new Database(undefined, pageSize)
    database.applySnapshot(deserializeSnapshot(bytes.subarray(HEADER_SIZE)))
    return database
  }

  private loadFromDisk(): void {
    const bytes = new Uint8Array(readFileSync(this.path!))
    if (bytes.length < HEADER_SIZE) throw new SqlError('not a ZYRAXON SQL database file')
    const header = new TextDecoder().decode(bytes.subarray(0, 8))
    if (header !== MAGIC) throw new SqlError('not a ZYRAXON SQL database file')
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const length = view.getUint32(20, true)
    const payload = bytes.subarray(HEADER_SIZE, HEADER_SIZE + length)
    const expected = view.getUint32(24, true)
    if (crc32(payload) !== expected) throw new SqlError('database file checksum mismatch')
    this.applySnapshot(deserializeSnapshot(payload))
  }

  private replayWal(): void {
    const bytes = new Uint8Array(readFileSync(this.walPath))
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    let offset = 0
    while (offset + 8 <= bytes.length) {
      const length = view.getUint32(offset, true)
      const checksum = view.getUint32(offset + 4, true)
      const start = offset + 8
      if (start + length > bytes.length) break
      const payload = bytes.subarray(start, start + length)
      if (crc32(payload) === checksum) {
        this.applySnapshot(deserializeSnapshot(payload))
        this.metrics.walRecords++
      }
      offset = start + length
    }
  }

  private applySnapshot(snapshot: Snapshot): void {
    this.tables = new Map(snapshot.tables.map((table) => [table.name.toLowerCase(), table]))
  }

  private currentSnapshot(): Snapshot {
    return { tables: structuredClone([...this.tables.values()]) }
  }

  /** Write the current state to the main page file and truncate the WAL. */
  checkpoint(): void {
    if (!this.path) return
    mkdirSync(dirname(this.path), { recursive: true })
    const payload = serializeSnapshot(this.currentSnapshot())
    const pages = Math.ceil(payload.length / this.pageSize) || 1
    const file = new Uint8Array(HEADER_SIZE + payload.length)
    file.set(new TextEncoder().encode(MAGIC), 0)
    const view = new DataView(file.buffer)
    view.setUint32(8, 1, true)
    view.setUint32(12, this.pageSize, true)
    view.setUint32(16, pages, true)
    view.setUint32(20, payload.length, true)
    view.setUint32(24, crc32(payload), true)
    file.set(payload, HEADER_SIZE)
    const temporary = `${this.path}.tmp`
    writeFileSync(temporary, file)
    renameSync(temporary, this.path)
    if (existsSync(this.walPath)) rmSync(this.walPath, { force: true })
    this.metrics.checkpoints++
    this.metrics.pageWrites += pages
  }

  private appendWal(): void {
    if (!this.path) return
    const payload = serializeSnapshot(this.currentSnapshot())
    const record = new Uint8Array(8 + payload.length)
    const view = new DataView(record.buffer)
    view.setUint32(0, payload.length, true)
    view.setUint32(4, crc32(payload), true)
    record.set(payload, 8)
    const existing = existsSync(this.walPath) ? readFileSync(this.walPath) : Buffer.alloc(0)
    writeFileSync(this.walPath, Buffer.concat([existing, record]))
    this.metrics.walRecords++
  }

  table(name: string): Table {
    const table = this.tables.get(name.toLowerCase())
    if (!table) throw new SqlError(`no such table: ${name}`)
    return table
  }

  get tablesInOrder(): Table[] {
    return [...this.tables.values()]
  }

  exec(sql: string, params: Value[] = []): QueryResult[] {
    const statements = splitStatements(sql)
    const results: QueryResult[] = []
    for (const statement of statements) {
      const parsed = parse(statement)
      results.push(this.execute(parsed, params))
    }
    return results
  }

  run(sql: string, params: Value[] = []): QueryResult {
    const results = this.exec(sql, params)
    return results[results.length - 1]!
  }

  prepare(sql: string): PreparedStatement {
    return new PreparedStatement(this, parse(sql), sql)
  }

  export(): Uint8Array {
    const payload = serializeSnapshot(this.currentSnapshot())
    const file = new Uint8Array(HEADER_SIZE + payload.length)
    file.set(new TextEncoder().encode(MAGIC), 0)
    const view = new DataView(file.buffer)
    view.setUint32(8, 1, true)
    view.setUint32(12, this.pageSize, true)
    view.setUint32(16, Math.ceil(payload.length / this.pageSize) || 1, true)
    view.setUint32(20, payload.length, true)
    view.setUint32(24, crc32(payload), true)
    file.set(payload, HEADER_SIZE)
    return file
  }

  close(): void {
    if (this.path && this.inTransaction) this.rollback()
    this.checkpoint()
  }

  execute(statement: Statement, params: Value[] = []): QueryResult {
    this.metrics.statements++
    switch (statement.kind) {
      case 'create_table': {
        if (this.tables.has(statement.name.toLowerCase())) {
          if (statement.ifNotExists) return { columns: [], rows: [], changes: 0, lastInsertRowid: 0 }
          throw new SqlError(`table ${statement.name} already exists`)
        }
        if (statement.columns.length === 0) throw new SqlError('table requires at least one column')
        const table: Table = {
          name: statement.name,
          columns: statement.columns,
          rows: [],
          indexes: emptyIndexes(statement.columns),
        }
        this.tables.set(statement.name.toLowerCase(), table)
        this.persistChange()
        return { columns: [], rows: [], changes: 0, lastInsertRowid: 0 }
      }
      case 'drop_table': {
        const existed = this.tables.delete(statement.name.toLowerCase())
        if (!existed && !statement.ifExists) throw new SqlError(`no such table: ${statement.name}`)
        this.persistChange()
        return { columns: [], rows: [], changes: existed ? 1 : 0, lastInsertRowid: 0 }
      }
      case 'create_index': {
        const table = this.table(statement.table)
        if (!table.columns.some((column) => column.name === statement.column)) {
          throw new SqlError(`no such column: ${statement.column}`)
        }
        table.indexes[statement.column] ??= {}
        rebuildIndexes(table)
        this.persistChange()
        return { columns: [], rows: [], changes: 1, lastInsertRowid: 0 }
      }
      case 'insert':
        return this.executeInsert(statement, params)
      case 'select':
        return this.executeSelect(statement, params)
      case 'update':
        return this.executeUpdate(statement, params)
      case 'delete':
        return this.executeDelete(statement, params)
      case 'begin': {
        if (this.inTransaction) throw new SqlError('transaction already open')
        this.snapshot = this.currentSnapshot()
        this.inTransaction = true
        return { columns: [], rows: [], changes: 0, lastInsertRowid: 0 }
      }
      case 'commit': {
        if (!this.inTransaction) throw new SqlError('no transaction open')
        this.inTransaction = false
        this.snapshot = undefined
        this.persistChange()
        return { columns: [], rows: [], changes: 0, lastInsertRowid: 0 }
      }
      case 'rollback': {
        this.rollback()
        return { columns: [], rows: [], changes: 0, lastInsertRowid: 0 }
      }
    }
  }

  private rollback(): void {
    if (!this.inTransaction || !this.snapshot) return
    this.applySnapshot(this.snapshot)
    this.inTransaction = false
    this.snapshot = undefined
  }

  private persistChange(): void {
    if (!this.path) return
    this.appendWal()
  }

  private coerce(value: Value, column: ColumnDef): Value {
    if (value === null || value === undefined) return column.default ?? null
    switch (column.type) {
      case 'integer':
        return Math.trunc(toNumber(value))
      case 'real':
        return toNumber(value)
      case 'text':
        return typeof value === 'string' ? value : String(value)
      case 'boolean':
        return typeof value === 'boolean' ? value : toNumber(value) !== 0
      default:
        return value
    }
  }

  private enforceConstraints(table: Table, row: Row, ignorePosition?: number): void {
    for (const column of table.columns) {
      const value = row[column.name] ?? null
      if (column.notNull && value === null) throw new SqlError(`NOT NULL constraint failed: ${table.name}.${column.name}`)
      if ((column.primaryKey || column.unique) && value !== null) {
        const key = indexKey(value)
        const positions = table.indexes[column.name]?.[key] ?? []
        const duplicate = positions.some((position) => position !== ignorePosition)
        if (duplicate) throw new SqlError(`UNIQUE constraint failed: ${table.name}.${column.name}`)
      }
    }
  }

  private insertRow(table: Table, row: Row): number {
    this.enforceConstraints(table, row)
    table.rows.push(row)
    const position = table.rows.length - 1
    for (const column of Object.keys(table.indexes)) {
      const key = indexKey(row[column] ?? null)
      ;(table.indexes[column]![key] ??= []).push(position)
    }
    return position
  }

  private removeRow(table: Table, position: number): void {
    table.rows.splice(position, 1)
    rebuildIndexes(table)
  }

  private executeInsert(statement: Extract<Statement, { kind: 'insert' }>, params: Value[]): QueryResult {
    const table = this.table(statement.table)
    const names = statement.columns ?? table.columns.map((column) => column.name)
    let lastInsertRowid = 0
    let changes = 0
    for (const values of statement.values) {
      if (values.length !== names.length) throw new SqlError(`expected ${names.length} values but got ${values.length}`)
      const row: Row = {}
      for (const column of table.columns) row[column.name] = column.default ?? null
      names.forEach((name, index) => {
        if (!table.columns.some((column) => column.name === name)) throw new SqlError(`no such column: ${name}`)
        const column = table.columns.find((entry) => entry.name === name)!
        row[name] = this.coerce(evaluate(values[index]!, { sources: {}, merged: {}, params }), column)
      })
      this.insertRow(table, row)
      lastInsertRowid = table.rows.length
      changes++
    }
    this.metrics.inserts++
    this.persistChange()
    return { columns: [], rows: [], changes, lastInsertRowid }
  }

  private executeUpdate(statement: Extract<Statement, { kind: 'update' }>, params: Value[]): QueryResult {
    const table = this.table(statement.table)
    let changes = 0
    for (let position = 0; position < table.rows.length; position++) {
      const row = table.rows[position]!
      const context: EvalContext = { sources: { [table.name]: row }, merged: row, params }
      if (statement.where && !evaluate(statement.where, context)) continue
      const updated: Row = { ...row }
      for (const assignment of statement.assignments) {
        const column = table.columns.find((entry) => entry.name === assignment.column)
        if (!column) throw new SqlError(`no such column: ${assignment.column}`)
        updated[assignment.column] = this.coerce(evaluate(assignment.expr, context), column)
      }
      this.enforceConstraints(table, updated, position)
      table.rows[position] = updated
      changes++
    }
    if (changes > 0) rebuildIndexes(table)
    this.metrics.updates++
    this.persistChange()
    return { columns: [], rows: [], changes, lastInsertRowid: 0 }
  }

  private executeDelete(statement: Extract<Statement, { kind: 'delete' }>, params: Value[]): QueryResult {
    const table = this.table(statement.table)
    const keep: Row[] = []
    let changes = 0
    for (const row of table.rows) {
      const context: EvalContext = { sources: { [table.name]: row }, merged: row, params }
      if (statement.where && !evaluate(statement.where, context)) keep.push(row)
      else changes++
    }
    table.rows = keep
    rebuildIndexes(table)
    this.metrics.deletes++
    this.persistChange()
    return { columns: [], rows: [], changes, lastInsertRowid: 0 }
  }

  private sourceRows(statement: Extract<Statement, { kind: 'select' }>, params: Value[]): { sources: Record<string, Row>; merged: Row }[] {
    if (!statement.from) return [{ sources: {}, merged: {} }]
    const fromTable = this.table(statement.from.table)
    const rows: { sources: Record<string, Row>; merged: Row }[] = fromTable.rows.map((row) => ({
      sources: { [statement.from!.alias]: row, [statement.from!.table]: row },
      merged: { ...row },
    }))
    let current = rows
    for (const join of statement.joins) {
      const joinTable = this.table(join.table)
      const next: { sources: Record<string, Row>; merged: Row }[] = []
      for (const left of current) {
        let matched = false
        for (const right of joinTable.rows) {
          const sources = { ...left.sources, [join.alias]: right, [join.table]: right }
          const merged = { ...left.merged, ...right }
          if (evaluate(join.on, { sources, merged, params })) {
            next.push({ sources, merged })
            matched = true
          }
        }
        if (!matched && join.type === 'left') {
          const sources = { ...left.sources, [join.alias]: {}, [join.table]: {} }
          next.push({ sources, merged: { ...left.merged } })
        }
      }
      current = next
    }
    return current
  }

  private executeSelect(statement: Extract<Statement, { kind: 'select' }>, params: Value[]): QueryResult {
    this.metrics.selects++
    let rows = this.sourceRows(statement, params)
    if (statement.where) {
      rows = rows.filter((entry) => {
        if (statement.from && this.canUseIndex(statement)) this.metrics.indexLookups++
        return Boolean(evaluate(statement.where!, { sources: entry.sources, merged: entry.merged, params }))
      })
    }

    const aggregateQuery = statement.items.some((item) => containsAggregate(item.expr)) || statement.groupBy.length > 0
    const columns: string[] = []
    const produced: { values: Value[]; sources: Record<string, Row>; merged: Row; aliases: Row }[] = []

    const expandItems = (merged: Row): { name: string; expr: Expr }[] => {
      const items: { name: string; expr: Expr }[] = []
      for (const item of statement.items) {
        if (item.expr.kind === 'star') {
          const table = item.expr.table ? this.tables.get(item.expr.table.toLowerCase()) : undefined
          const sourceColumns = table ? table.columns.map((column) => column.name) : Object.keys(merged)
          for (const name of sourceColumns) items.push({ name, expr: { kind: 'column', name } })
        } else {
          items.push({ name: item.alias ?? (item.expr.kind === 'column' ? item.expr.name : expressionName(item.expr)), expr: item.expr })
        }
      }
      return items
    }

    const template = this.columnTemplate(statement, rows[0]?.merged ?? {})
    const items = expandItems(template)
    for (const item of items) columns.push(item.name)

    if (aggregateQuery) {
      const groups = new Map<string, { sources: Record<string, Row>; merged: Row }[]>()
      for (const entry of rows) {
        const key =
          statement.groupBy.length === 0
            ? '::all'
            : JSON.stringify(statement.groupBy.map((expr) => evaluate(expr, { sources: entry.sources, merged: entry.merged, params })))
        const bucket = groups.get(key) ?? []
        bucket.push(entry)
        groups.set(key, bucket)
      }
      if (groups.size === 0) groups.set('::all', [])
      for (const bucket of groups.values()) {
        const groupRows = bucket.map((entry) => entry.merged)
        const base = bucket[0] ?? { sources: {}, merged: {} }
        const context: EvalContext = { sources: base.sources, merged: base.merged, params, group: groupRows }
        const values = items.map((item) => evaluate(item.expr, context))
        const aliases = Object.fromEntries(items.map((item, index) => [item.name, values[index] ?? null]))
        if (statement.having) {
          const havingContext: EvalContext = { sources: base.sources, merged: { ...base.merged, ...aliases }, params, group: groupRows }
          if (!evaluate(statement.having, havingContext)) continue
        }
        produced.push({ values, sources: base.sources, merged: { ...base.merged, ...aliases }, aliases })
      }
    } else {
      for (const entry of rows) {
        const context: EvalContext = { sources: entry.sources, merged: entry.merged, params }
        const values = items.map((item) => evaluate(item.expr, context))
        produced.push({
          values,
          sources: entry.sources,
          merged: entry.merged,
          aliases: Object.fromEntries(items.map((item, index) => [item.name, values[index] ?? null])),
        })
      }
    }

    let resultRows = produced
    if (statement.distinct) {
      const seen = new Set<string>()
      resultRows = resultRows.filter((entry) => {
        const key = JSON.stringify(entry.values)
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
    }

    if (statement.orderBy.length > 0) {
      const decorated = resultRows.map((entry, position) => ({ entry, position }))
      decorated.sort((a, b) => {
        for (const order of statement.orderBy) {
          const key = order.expr.kind === 'column' ? order.expr.name : undefined
          const index = key ? columns.indexOf(key) : -1
          const resolve = (entry: { values: Value[]; sources: Record<string, Row>; merged: Row; aliases: Row }) => {
            if (index >= 0) return entry.values[index] ?? null
            return evaluate(order.expr, { sources: entry.sources, merged: { ...entry.merged, ...entry.aliases }, params })
          }
          const comparison = compare(resolve(a.entry), resolve(b.entry))
          if (comparison !== 0) return order.desc ? -comparison : comparison
        }
        return a.position - b.position
      })
      resultRows = decorated.map((entry) => entry.entry)
    }

    const offset = statement.offset ? toNumber(evaluate(statement.offset, { sources: {}, merged: {}, params })) : 0
    const limit = statement.limit ? toNumber(evaluate(statement.limit, { sources: {}, merged: {}, params })) : undefined
    let values = resultRows.map((entry) => entry.values)
    if (offset > 0) values = values.slice(offset)
    if (limit !== undefined) values = values.slice(0, limit)

    return { columns, rows: values, changes: 0, lastInsertRowid: 0 }
  }

  /** Column names used to expand `*` when a result set is empty. */
  private columnTemplate(statement: Extract<Statement, { kind: 'select' }>, merged: Row): Row {
    if (Object.keys(merged).length > 0 || !statement.from) return merged
    const template: Row = {}
    for (const table of [statement.from, ...statement.joins]) {
      const source = this.tables.get(table.table.toLowerCase())
      for (const column of source?.columns ?? []) template[column.name] ??= null
    }
    return template
  }

  private canUseIndex(statement: Extract<Statement, { kind: 'select' }>): boolean {
    if (!statement.from) return false
    const table = this.tables.get(statement.from.table.toLowerCase())
    if (!table) return false
    const where = statement.where
    if (!where || where.kind !== 'binary' || where.op !== '=') return false
    if (where.left.kind !== 'column' || (where.right.kind !== 'literal' && where.right.kind !== 'param')) return false
    return Boolean(table.indexes[where.left.name])
  }
}

function expressionName(expr: Expr): string {
  if (expr.kind === 'call') return expr.name
  if (expr.kind === 'binary') return `${expressionName(expr.left)}${expr.op}${expressionName(expr.right)}`
  return 'expr'
}

function splitStatements(sql: string): string[] {
  const statements: string[] = []
  let current = ''
  let quote: string | undefined
  for (let index = 0; index < sql.length; index++) {
    const ch = sql[index]!
    if (quote) {
      current += ch
      if (ch === quote) quote = undefined
      continue
    }
    if (ch === "'" || ch === '"') {
      quote = ch
      current += ch
      continue
    }
    if (ch === ';') {
      if (current.trim()) statements.push(current.trim())
      current = ''
      continue
    }
    current += ch
  }
  if (current.trim()) statements.push(current.trim())
  return statements
}

export class PreparedStatement {
  constructor(
    private readonly database: Database,
    private readonly statement: Statement,
    readonly sql: string,
  ) {}

  all(params: Value[] = []): Row[] {
    const result = this.database.execute(this.statement, params)
    return result.rows.map((row) => Object.fromEntries(result.columns.map((column, index) => [column, row[index] ?? null])))
  }

  get(params: Value[] = []): Row | undefined {
    return this.all(params)[0]
  }

  run(params: Value[] = []): QueryResult {
    return this.database.execute(this.statement, params)
  }
}

export function openDatabase(path?: string): Database {
  return new Database(path)
}
