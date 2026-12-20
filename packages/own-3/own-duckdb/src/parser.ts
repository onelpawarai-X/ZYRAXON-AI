// Copyright (c) 2026 onelpawarai. All rights reserved.

import { DbError } from "@zyraxon-ai/own-db"

export type SqlValue = null | number | bigint | string | boolean | Uint8Array | SqlValue[]

export type ColumnType = "INTEGER" | "BIGINT" | "DOUBLE" | "DECIMAL" | "VARCHAR" | "BOOLEAN" | "DATE" | "TIMESTAMP" | "JSON" | "BLOB"

export interface Column {
  name: string
  type: ColumnType
  nullable: boolean
  primaryKey: boolean
  default?: SqlValue
  unique?: boolean
}

export interface Table {
  name: string
  columns: Column[]
  rows: SqlValue[][]
  primaryIndex: Map<string, number>
}

export interface QueryField {
  name: string
  type: ColumnType
}

export interface QueryResultSet {
  fields: QueryField[]
  rows: SqlValue[][]
  rowCount: number
  command: string
}

interface Token {
  kind: "word" | "number" | "string" | "punct" | "param"
  value: string
  position: number
}

const KEYWORDS = new Set([
  "SELECT", "FROM", "WHERE", "GROUP", "BY", "HAVING", "ORDER", "LIMIT", "OFFSET", "INSERT", "INTO", "VALUES", "CREATE", "TABLE",
  "DROP", "DELETE", "UPDATE", "SET", "AND", "OR", "NOT", "NULL", "IS", "IN", "BETWEEN", "LIKE", "AS", "ASC", "DESC", "DISTINCT",
  "COUNT", "SUM", "AVG", "MIN", "MAX", "JOIN", "INNER", "LEFT", "RIGHT", "OUTER", "ON", "PRIMARY", "KEY", "DEFAULT", "UNIQUE",
  "BEGIN", "COMMIT", "ROLLBACK", "SAVEPOINT", "RELEASE", "TRUE", "FALSE", "IF", "EXISTS", "CASE", "WHEN", "THEN", "ELSE", "END",
  "CAST", "INCREMENT", "AUTOINCREMENT", "NULLS", "FIRST", "LAST", "UNION", "ALL", "EXPLAIN",
])

function tokenize(sql: string): Token[] {
  const tokens: Token[] = []
  let index = 0
  while (index < sql.length) {
    const char = sql[index]!
    if (/\s/.test(char)) {
      index += 1
      continue
    }
    if (char === "-" && sql[index + 1] === "-") {
      while (index < sql.length && sql[index] !== "\n") index += 1
      continue
    }
    if (char === "/" && sql[index + 1] === "*") {
      const end = sql.indexOf("*/", index + 2)
      index = end === -1 ? sql.length : end + 2
      continue
    }
    if (char === "'" || char === '"') {
      const quote = char
      let value = ""
      index += 1
      for (;;) {
        if (index >= sql.length) throw new DbError({ code: "SQL_SYNTAX", category: "syntax", message: "unterminated string literal" })
        if (sql[index] === quote) {
          if (sql[index + 1] === quote) {
            value += quote
            index += 2
            continue
          }
          index += 1
          break
        }
        value += sql[index]
        index += 1
      }
      tokens.push({ kind: "string", value, position: index })
      continue
    }
    if (/[0-9]/.test(char) || (char === "." && /[0-9]/.test(sql[index + 1] ?? ""))) {
      let value = ""
      while (index < sql.length && /[0-9.eE+-]/.test(sql[index]!) && !(value.length > 0 && /[eE]/.test(value) && /[+-]/.test(sql[index]!) && !/[eE]/.test(value.slice(-1)))) {
        value += sql[index]
        index += 1
      }
      tokens.push({ kind: "number", value, position: index })
      continue
    }
    if (char === "?") {
      tokens.push({ kind: "param", value: "?", position: ++index })
      continue
    }
    if (char === "$" && /[0-9]/.test(sql[index + 1] ?? "")) {
      let value = ""
      index += 1
      while (index < sql.length && /[0-9]/.test(sql[index]!)) value += sql[index++]
      tokens.push({ kind: "param", value, position: index })
      continue
    }
    if (/[A-Za-z_]/.test(char)) {
      let value = ""
      while (index < sql.length && /[A-Za-z0-9_$]/.test(sql[index]!)) value += sql[index++]
      tokens.push({ kind: "word", value, position: index })
      continue
    }
    const two = sql.slice(index, index + 2)
    if (["<=", ">=", "<>", "!=", "||"].includes(two)) {
      tokens.push({ kind: "punct", value: two, position: index + 2 })
      index += 2
      continue
    }
    tokens.push({ kind: "punct", value: char, position: ++index })
  }
  return tokens
}

export class SqlParser {
  private index = 0
  private params: SqlValue[] = []
  private anonymousParams = 0

  constructor(private readonly tokens: Token[]) {}

  static parse(sql: string, params: readonly SqlValue[] = []): Statement {
    const parser = new SqlParser(tokenize(sql))
    parser.params = [...params]
    const statement = parser.parseStatement()
    if (!parser.atEnd()) throw parser.error(`unexpected token '${parser.peek()?.value ?? ""}'`)
    return statement
  }

  private peek(offset = 0): Token | undefined {
    return this.tokens[this.index + offset]
  }

  private atEnd(): boolean {
    return this.index >= this.tokens.length
  }

  private next(): Token {
    const token = this.tokens[this.index]
    if (!token) throw this.error("unexpected end of statement")
    this.index += 1
    return token
  }

  private error(message: string): DbError {
    return new DbError({ code: "SQL_SYNTAX", category: "syntax", message })
  }

  private isKeyword(word: string, offset = 0): boolean {
    const token = this.peek(offset)
    return token?.kind === "word" && token.value.toUpperCase() === word
  }

  private matchKeyword(...words: string[]): boolean {
    if (!this.isKeyword(words[0]!)) return false
    for (let offset = 1; offset < words.length; offset += 1) if (!this.isKeyword(words[offset]!, offset)) return false
    this.index += words.length
    return true
  }

  private expectKeyword(word: string): void {
    if (!this.matchKeyword(word)) throw this.error(`expected ${word}`)
  }

  private isPunct(value: string): boolean {
    const token = this.peek()
    return token?.kind === "punct" && token.value === value
  }

  private matchPunct(value: string): boolean {
    if (!this.isPunct(value)) return false
    this.index += 1
    return true
  }

  private expectPunct(value: string): void {
    if (!this.matchPunct(value)) throw this.error(`expected '${value}'`)
  }

  private identifier(): string {
    const token = this.next()
    if (token.kind !== "word" && token.kind !== "string") throw this.error("expected identifier")
    return token.value
  }

  parseStatement(): Statement {
    if (this.isKeyword("SELECT")) return this.parseSelect()
    if (this.isKeyword("INSERT")) return this.parseInsert()
    if (this.isKeyword("UPDATE")) return this.parseUpdate()
    if (this.isKeyword("DELETE")) return this.parseDelete()
    if (this.isKeyword("CREATE")) return this.parseCreate()
    if (this.isKeyword("DROP")) return this.parseDrop()
    if (this.matchKeyword("BEGIN")) {
      this.matchKeyword("TRANSACTION")
      return { kind: "begin" }
    }
    if (this.matchKeyword("COMMIT")) return { kind: "commit" }
    if (this.matchKeyword("ROLLBACK")) {
      if (this.matchKeyword("TO")) {
        this.matchKeyword("SAVEPOINT")
        return { kind: "rollbackTo", name: this.identifier() }
      }
      return { kind: "rollback" }
    }
    if (this.matchKeyword("SAVEPOINT")) return { kind: "savepoint", name: this.identifier() }
    if (this.matchKeyword("RELEASE")) {
      this.matchKeyword("SAVEPOINT")
      return { kind: "release", name: this.identifier() }
    }
    throw this.error(`unsupported statement '${this.peek()?.value ?? ""}'`)
  }

  private parseCreate(): Statement {
    this.expectKeyword("CREATE")
    this.expectKeyword("TABLE")
    const ifNotExists = this.matchKeyword("IF")
    if (ifNotExists) this.expectKeyword("NOT")
    if (ifNotExists) this.expectKeyword("EXISTS")
    const name = this.qualifiedName()
    this.expectPunct("(")
    const columns: Column[] = []
    for (;;) {
      const columnName = this.identifier()
      const typeToken = this.next()
      const rawType = typeToken.value.toUpperCase()
      const type = normalizeColumnType(rawType)
      const column: Column = { name: columnName, type, nullable: true, primaryKey: false }
      for (;;) {
        if (this.matchKeyword("PRIMARY")) {
          this.expectKeyword("KEY")
          column.primaryKey = true
          column.nullable = false
        } else if (this.matchKeyword("NOT")) {
          this.expectKeyword("NULL")
          column.nullable = false
        } else if (this.matchKeyword("UNIQUE")) {
          column.unique = true
        } else if (this.matchKeyword("DEFAULT")) {
          column.default = this.parseDefaultValue()
        } else if (this.matchKeyword("AUTOINCREMENT") || this.matchKeyword("INCREMENT")) {
          column.primaryKey = true
          column.nullable = false
        } else {
          break
        }
      }
      columns.push(column)
      if (this.matchPunct(",")) continue
      break
    }
    this.expectPunct(")")
    return { kind: "create", name, columns, ifNotExists }
  }

  private parseDefaultValue(): SqlValue {
    if (this.matchKeyword("NULL")) return null
    const token = this.next()
    if (token.kind === "number") return Number(token.value)
    if (token.kind === "string") return token.value
    if (token.kind === "word") {
      const upper = token.value.toUpperCase()
      if (upper === "TRUE") return true
      if (upper === "FALSE") return false
      if (upper === "CURRENT_TIMESTAMP" || upper === "NOW") return new Date().toISOString()
    }
    throw this.error("unsupported DEFAULT expression")
  }

  private parseDrop(): Statement {
    this.expectKeyword("DROP")
    this.expectKeyword("TABLE")
    let ifExists = false
    if (this.matchKeyword("IF")) {
      this.expectKeyword("EXISTS")
      ifExists = true
    }
    return { kind: "drop", name: this.qualifiedName(), ifExists }
  }

  private parseInsert(): Statement {
    this.expectKeyword("INSERT")
    this.expectKeyword("INTO")
    const table = this.qualifiedName()
    let columns: string[] | undefined
    if (this.matchPunct("(")) {
      columns = []
      for (;;) {
        columns.push(this.identifier())
        if (this.matchPunct(",")) continue
        break
      }
      this.expectPunct(")")
    }
    this.expectKeyword("VALUES")
    const rows: Expr[][] = []
    for (;;) {
      this.expectPunct("(")
      const values: Expr[] = []
      for (;;) {
        values.push(this.parseExpression())
        if (this.matchPunct(",")) continue
        break
      }
      this.expectPunct(")")
      rows.push(values)
      if (this.matchPunct(",")) continue
      break
    }
    return { kind: "insert", table, columns, rows }
  }

  private parseUpdate(): Statement {
    this.expectKeyword("UPDATE")
    const table = this.qualifiedName()
    this.expectKeyword("SET")
    const assignments: { column: string; value: Expr }[] = []
    for (;;) {
      const column = this.identifier()
      this.expectPunct("=")
      assignments.push({ column, value: this.parseExpression() })
      if (this.matchPunct(",")) continue
      break
    }
    const where = this.matchKeyword("WHERE") ? this.parseExpression() : undefined
    return { kind: "update", table, assignments, where }
  }

  private parseDelete(): Statement {
    this.expectKeyword("DELETE")
    this.expectKeyword("FROM")
    const table = this.qualifiedName()
    const where = this.matchKeyword("WHERE") ? this.parseExpression() : undefined
    return { kind: "delete", table, where }
  }

  private parseSelect(): Statement {
    this.expectKeyword("SELECT")
    const distinct = this.matchKeyword("DISTINCT")
    const columns: SelectItem[] = []
    for (;;) {
      columns.push(this.parseSelectItem())
      if (this.matchPunct(",")) continue
      break
    }
    const from = this.matchKeyword("FROM") ? this.parseFrom() : undefined
    let joins: Join[] = []
    for (;;) {
      let kind: "inner" | "left" = "inner"
      if (this.matchKeyword("INNER")) {
        this.expectKeyword("JOIN")
      } else if (this.matchKeyword("LEFT")) {
        this.matchKeyword("OUTER")
        this.expectKeyword("JOIN")
        kind = "left"
      } else if (!this.matchKeyword("JOIN")) {
        break
      }
      const table = this.qualifiedName()
      const alias = this.matchKeyword("AS") ? this.identifier() : this.isAliasCandidate() ? this.identifier() : undefined
      this.expectKeyword("ON")
      const on = this.parseExpression()
      joins.push({ kind, table, alias, on })
    }
    void joins
    const where = this.matchKeyword("WHERE") ? this.parseExpression() : undefined
    let groupBy: Expr[] | undefined
    if (this.matchKeyword("GROUP")) {
      this.expectKeyword("BY")
      groupBy = []
      for (;;) {
        groupBy.push(this.parseExpression())
        if (this.matchPunct(",")) continue
        break
      }
    }
    const having = this.matchKeyword("HAVING") ? this.parseExpression() : undefined
    let orderBy: { expr: Expr; direction: "asc" | "desc" }[] | undefined
    if (this.matchKeyword("ORDER")) {
      this.expectKeyword("BY")
      orderBy = []
      for (;;) {
        const expr = this.parseExpression()
        let direction: "asc" | "desc" = "asc"
        if (this.matchKeyword("DESC")) direction = "desc"
        else this.matchKeyword("ASC")
        if (this.matchKeyword("NULLS")) {
          this.matchKeyword("FIRST")
          this.matchKeyword("LAST")
        }
        orderBy.push({ expr, direction })
        if (this.matchPunct(",")) continue
        break
      }
    }
    let limit: Expr | undefined
    let offset: Expr | undefined
    if (this.matchKeyword("LIMIT")) limit = this.parseExpression()
    if (this.matchKeyword("OFFSET")) offset = this.parseExpression()
    if (this.matchKeyword("OFFSET")) offset = this.parseExpression()
    return { kind: "select", distinct, columns, from, joins, where, groupBy, having, orderBy, limit, offset }
  }

  private isAliasCandidate(): boolean {
    const token = this.peek()
    return token?.kind === "word" && !KEYWORDS.has(token.value.toUpperCase())
  }

  private parseFrom(): FromSource {
    if (this.matchPunct("(")) {
      const inner = this.parseSelect()
      this.expectPunct(")")
      const alias = this.matchKeyword("AS") ? this.identifier() : this.isAliasCandidate() ? this.identifier() : undefined
      return { kind: "subquery", query: inner as Extract<Statement, { kind: "select" }>, alias }
    }
    const name = this.qualifiedName()
    const alias = this.matchKeyword("AS") ? this.identifier() : this.isAliasCandidate() ? this.identifier() : undefined
    return { kind: "table", name, alias }
  }

  private qualifiedName(): string {
    let name = this.identifier()
    while (this.isPunct(".")) {
      this.index += 1
      name += `.${this.identifier()}`
    }
    return name
  }

  private parseSelectItem(): SelectItem {
    if (this.matchPunct("*")) return { kind: "star" }
    const expr = this.parseExpression()
    let alias: string | undefined
    if (this.matchKeyword("AS")) alias = this.identifier()
    else if (this.isAliasCandidate()) alias = this.identifier()
    return { kind: "expr", expr, alias }
  }

  parseExpression(): Expr {
    return this.parseOr()
  }

  private parseOr(): Expr {
    let left = this.parseAnd()
    while (this.matchKeyword("OR")) left = { kind: "binary", op: "or", left, right: this.parseAnd() }
    return left
  }

  private parseAnd(): Expr {
    let left = this.parseNot()
    while (this.matchKeyword("AND")) left = { kind: "binary", op: "and", left, right: this.parseNot() }
    return left
  }

  private parseNot(): Expr {
    if (this.matchKeyword("NOT")) return { kind: "unary", op: "not", operand: this.parseNot() }
    return this.parseComparison()
  }

  private parseComparison(): Expr {
    let left = this.parseAdditive()
    for (;;) {
      const token = this.peek()
      if (!token) return left
      if (token.kind === "punct" && ["=", "<>", "!=", "<", "<=", ">", ">=", "||"].includes(token.value)) {
        this.index += 1
        const op = token.value === "!=" ? "<>" : token.value
        left = { kind: "binary", op: op as BinaryOp, left, right: this.parseAdditive() }
        continue
      }
      if (this.matchKeyword("IS")) {
        const negate = this.matchKeyword("NOT")
        this.expectKeyword("NULL")
        left = { kind: "isNull", operand: left, negate }
        continue
      }
      if (this.matchKeyword("IN")) {
        this.expectPunct("(")
        const list: Expr[] = []
        if (!this.isPunct(")")) {
          for (;;) {
            list.push(this.parseExpression())
            if (this.matchPunct(",")) continue
            break
          }
        }
        this.expectPunct(")")
        left = { kind: "in", operand: left, list }
        continue
      }
      if (this.matchKeyword("BETWEEN")) {
        const lower = this.parseAdditive()
        this.expectKeyword("AND")
        const upper = this.parseAdditive()
        left = { kind: "between", operand: left, lower, upper }
        continue
      }
      if (this.matchKeyword("LIKE")) {
        const negate = false
        left = { kind: "like", operand: left, pattern: this.parseAdditive(), negate }
        continue
      }
      if (this.matchKeyword("NOT")) {
        if (this.matchKeyword("LIKE")) {
          left = { kind: "like", operand: left, pattern: this.parseAdditive(), negate: true }
          continue
        }
        if (this.matchKeyword("IN")) {
          this.expectPunct("(")
          const list: Expr[] = []
          if (!this.isPunct(")")) {
            for (;;) {
              list.push(this.parseExpression())
              if (this.matchPunct(",")) continue
              break
            }
          }
          this.expectPunct(")")
          left = { kind: "in", operand: left, list, negate: true }
          continue
        }
        if (this.matchKeyword("BETWEEN")) {
          const lower = this.parseAdditive()
          this.expectKeyword("AND")
          const upper = this.parseAdditive()
          left = { kind: "between", operand: left, lower, upper, negate: true }
          continue
        }
        throw this.error("unexpected NOT")
      }
      return left
    }
  }

  private parseAdditive(): Expr {
    let left = this.parseMultiplicative()
    for (;;) {
      const token = this.peek()
      if (token?.kind === "punct" && (token.value === "+" || token.value === "-")) {
        this.index += 1
        left = { kind: "binary", op: token.value as BinaryOp, left, right: this.parseMultiplicative() }
        continue
      }
      return left
    }
  }

  private parseMultiplicative(): Expr {
    let left = this.parseUnary()
    for (;;) {
      const token = this.peek()
      if (token?.kind === "punct" && (token.value === "*" || token.value === "/" || token.value === "%")) {
        this.index += 1
        left = { kind: "binary", op: token.value as BinaryOp, left, right: this.parseUnary() }
        continue
      }
      return left
    }
  }

  private parseUnary(): Expr {
    if (this.matchPunct("-")) return { kind: "unary", op: "neg", operand: this.parseUnary() }
    if (this.matchPunct("+")) return this.parseUnary()
    return this.parsePrimary()
  }

  private parsePrimary(): Expr {
    const token = this.next()
    if (token.kind === "number") {
      const value = Number(token.value)
      if (Number.isNaN(value)) throw this.error(`invalid number '${token.value}'`)
      return { kind: "literal", value }
    }
    if (token.kind === "string") return { kind: "literal", value: token.value }
    if (token.kind === "param") {
      if (token.value === "?") {
        this.anonymousParams += 1
        return { kind: "param", index: this.anonymousParams }
      }
      return { kind: "param", index: Number(token.value) }
    }
    if (token.kind === "punct" && token.value === "(") {
      const expr = this.parseExpression()
      this.expectPunct(")")
      return expr
    }
    if (token.kind === "word") {
      const upper = token.value.toUpperCase()
      if (upper === "NULL") return { kind: "literal", value: null }
      if (upper === "TRUE") return { kind: "literal", value: true }
      if (upper === "FALSE") return { kind: "literal", value: false }
      if (upper === "CAST") {
        this.expectPunct("(")
        const operand = this.parseExpression()
        this.expectKeyword("AS")
        const type = normalizeColumnType(this.next().value.toUpperCase())
        this.expectPunct(")")
        return { kind: "cast", operand, type }
      }
      if (this.isPunct("(")) {
        this.index += 1
        const args: Expr[] = []
        if (this.matchPunct("*")) {
          this.expectPunct(")")
          return { kind: "function", name: upper, args: [], star: true }
        }
        if (!this.isPunct(")")) {
          for (;;) {
            args.push(this.parseExpression())
            if (this.matchPunct(",")) continue
            break
          }
        }
        this.expectPunct(")")
        return { kind: "function", name: upper, args }
      }
      if (this.isPunct(".")) {
        this.index += 1
        const column = this.identifier()
        return { kind: "column", table: token.value, name: column }
      }
      return { kind: "column", name: token.value }
    }
    throw this.error(`unexpected token '${token.value}'`)
  }
}

export type BinaryOp = "=" | "<>" | "<" | "<=" | ">" | ">=" | "+" | "-" | "*" | "/" | "%" | "and" | "or" | "||"

export type Expr =
  | { kind: "literal"; value: SqlValue }
  | { kind: "column"; name: string; table?: string }
  | { kind: "param"; index: number }
  | { kind: "binary"; op: BinaryOp; left: Expr; right: Expr }
  | { kind: "unary"; op: "not" | "neg"; operand: Expr }
  | { kind: "isNull"; operand: Expr; negate: boolean }
  | { kind: "in"; operand: Expr; list: Expr[]; negate?: boolean }
  | { kind: "between"; operand: Expr; lower: Expr; upper: Expr; negate?: boolean }
  | { kind: "like"; operand: Expr; pattern: Expr; negate: boolean }
  | { kind: "function"; name: string; args: Expr[]; star?: boolean }
  | { kind: "cast"; operand: Expr; type: ColumnType }

export interface SelectItem {
  kind: "star" | "expr"
  expr?: Expr
  alias?: string
}

export interface FromSource {
  kind: "table" | "subquery"
  name?: string
  query?: Extract<Statement, { kind: "select" }>
  alias?: string
}

export interface Join {
  kind: "inner" | "left"
  table: string
  alias?: string
  on: Expr
}

export type Statement =
  | { kind: "select"; distinct: boolean; columns: SelectItem[]; from?: FromSource; joins: Join[]; where?: Expr; groupBy?: Expr[]; having?: Expr; orderBy?: { expr: Expr; direction: "asc" | "desc" }[]; limit?: Expr; offset?: Expr }
  | { kind: "insert"; table: string; columns?: string[]; rows: Expr[][] }
  | { kind: "update"; table: string; assignments: { column: string; value: Expr }[]; where?: Expr }
  | { kind: "delete"; table: string; where?: Expr }
  | { kind: "create"; name: string; columns: Column[]; ifNotExists: boolean }
  | { kind: "drop"; name: string; ifExists: boolean }
  | { kind: "begin" }
  | { kind: "commit" }
  | { kind: "rollback" }
  | { kind: "rollbackTo"; name: string }
  | { kind: "savepoint"; name: string }
  | { kind: "release"; name: string }

export function normalizeColumnType(raw: string): ColumnType {
  const type = raw.toUpperCase().replace(/\(.*\)/, "")
  if (["INT", "INTEGER", "INT4", "SERIAL"].includes(type)) return "INTEGER"
  if (["BIGINT", "INT8", "LONG", "HUGEINT"].includes(type)) return "BIGINT"
  if (["DOUBLE", "FLOAT", "FLOAT8", "REAL"].includes(type)) return "DOUBLE"
  if (["DECIMAL", "NUMERIC"].includes(type)) return "DECIMAL"
  if (["VARCHAR", "TEXT", "STRING", "CHAR", "UUID"].includes(type)) return "VARCHAR"
  if (["BOOLEAN", "BOOL", "LOGICAL"].includes(type)) return "BOOLEAN"
  if (type === "DATE") return "DATE"
  if (["TIMESTAMP", "DATETIME", "TIMESTAMPTZ"].includes(type)) return "TIMESTAMP"
  if (["JSON", "JSONB"].includes(type)) return "JSON"
  if (["BLOB", "BYTEA", "BINARY"].includes(type)) return "BLOB"
  throw new DbError({ code: "SQL_TYPE", category: "syntax", message: `unsupported column type '${raw}'` })
}
