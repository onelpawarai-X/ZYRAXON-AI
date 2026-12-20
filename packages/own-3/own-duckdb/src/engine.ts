// Copyright (c) 2026 onelpawarai. All rights reserved.

import { DbError, Metrics, splitStatements, type MetricsSnapshot } from "@zyraxon-ai/own-db"
import { SqlParser, type BinaryOp, type Column, type ColumnType, type Expr, type Join, type QueryResultSet, type SelectItem, type SqlValue, type Statement, type Table } from "./parser.ts"

export type { Column, ColumnType, QueryResultSet, SqlValue, Statement, Table }

export interface EngineOptions {
  metrics?: Metrics
  /** Persist to this JSON file after every committed write. */
  path?: string
  onPersist?: (snapshot: EngineSnapshot) => void
}

export interface EngineSnapshot {
  version: 1
  tables: { name: string; columns: Column[]; rows: SqlValue[][] }[]
  sequences: Record<string, number>
}

interface RowContext {
  values: Map<string, SqlValue>
  bare: Map<string, SqlValue>
  ambiguous: Set<string>
  types: Map<string, ColumnType>
}

export interface PreparedHandle {
  sql: string
  paramCount: number
  statement: Statement
}

const AGGREGATES = new Set(["COUNT", "SUM", "AVG", "MIN", "MAX"])

export class DuckEngine {
  private tables = new Map<string, Table>()
  private sequences = new Map<string, number>()
  private depth = 0
  private snapshot: EngineSnapshot | undefined
  private savepoints: { name: string; snapshot: EngineSnapshot }[] = []
  private readonly metrics: Metrics
  readonly prepared = new Map<string, PreparedHandle>()

  constructor(private readonly options: EngineOptions = {}) {
    this.metrics = options.metrics ?? new Metrics()
  }

  metricsSnapshot(): MetricsSnapshot {
    return this.metrics.snapshot()
  }

  get tableNames(): string[] {
    return [...this.tables.keys()]
  }

  table(name: string): Table | undefined {
    return this.tables.get(normalizeTableName(name))
  }

  /** Executes a script, returning one result per statement. */
  execute(sql: string, params: readonly SqlValue[] = []): QueryResultSet[] {
    const started = performance.now()
    const statements = splitStatements(sql)
    if (statements.length === 0) return []
    const results: QueryResultSet[] = []
    try {
      for (const text of statements) {
        const statement = SqlParser.parse(text, params)
        results.push(this.run(statement, params))
        this.metrics.increment("duckdb.statements")
      }
      this.metrics.observe("duckdb.executeMs", performance.now() - started)
      return results
    } catch (error) {
      this.metrics.increment("duckdb.errors")
      throw DbError.from(error, { sql, driver: "duckdb" })
    }
  }

  prepare(sql: string): PreparedHandle {
    const cached = this.prepared.get(sql)
    if (cached) return cached
    const statements = splitStatements(sql)
    if (statements.length !== 1) throw new DbError({ code: "SQL_PREPARE", category: "syntax", message: "prepared statements must contain exactly one statement" })
    const statement = SqlParser.parse(statements[0]!)
    const handle: PreparedHandle = { sql, statement, paramCount: countParams(statement) }
    this.prepared.set(sql, handle)
    return handle
  }

  executePrepared(handle: PreparedHandle, params: readonly SqlValue[] = []): QueryResultSet[] {
    if (params.length !== handle.paramCount) {
      throw new DbError({ code: "SQL_PARAM_COUNT", category: "internal", message: `expected ${handle.paramCount} parameters, received ${params.length}` })
    }
    return [this.run(handle.statement, params)]
  }

  toSnapshot(): EngineSnapshot {
    return {
      version: 1,
      tables: [...this.tables.values()].map((table) => ({
        name: table.name,
        columns: table.columns.map((column) => ({ ...column })),
        rows: table.rows.map((row) => row.map(cloneValue)),
      })),
      sequences: Object.fromEntries(this.sequences),
    }
  }

  loadSnapshot(snapshot: EngineSnapshot): void {
    this.tables.clear()
    this.sequences.clear()
    for (const table of snapshot.tables) {
      const rebuilt: Table = { name: table.name, columns: table.columns.map((column) => ({ ...column })), rows: [], primaryIndex: new Map() }
      this.tables.set(table.name, rebuilt)
      for (const row of table.rows) rebuilt.rows.push(row.map(cloneValue))
      rebuildPrimaryIndex(rebuilt)
    }
    for (const [name, value] of Object.entries(snapshot.sequences)) this.sequences.set(name, value)
  }

  export(): string {
    return JSON.stringify(this.toSnapshot())
  }

  import(json: string): void {
    this.loadSnapshot(JSON.parse(json) as EngineSnapshot)
  }

  private run(statement: Statement, params: readonly SqlValue[]): QueryResultSet {
    switch (statement.kind) {
      case "create":
        return this.createTable(statement)
      case "drop":
        return this.dropTable(statement)
      case "insert":
        return this.insert(statement, params)
      case "update":
        return this.update(statement, params)
      case "delete":
        return this.deleteRows(statement, params)
      case "select":
        return this.select(statement, params)
      case "begin": {
        if (this.depth === 0) this.snapshot = this.toSnapshot()
        this.depth += 1
        return empty("BEGIN")
      }
      case "commit": {
        if (this.depth === 0) return empty("COMMIT")
        this.depth -= 1
        if (this.depth === 0) {
          this.snapshot = undefined
          this.savepoints = []
          this.persist()
        }
        return empty("COMMIT")
      }
      case "rollback": {
        if (this.depth === 0) return empty("ROLLBACK")
        if (this.snapshot) this.loadSnapshot(this.snapshot)
        this.depth = 0
        this.snapshot = undefined
        this.savepoints = []
        return empty("ROLLBACK")
      }
      case "rollbackTo": {
        this.requireTransaction()
        const index = this.savepoints.map((entry) => entry.name).lastIndexOf(statement.name)
        if (index === -1) throw new DbError({ code: "SQL_SAVEPOINT", category: "internal", message: `unknown savepoint '${statement.name}'` })
        this.loadSnapshot(this.savepoints[index]!.snapshot)
        this.savepoints.splice(index + 1)
        return empty("ROLLBACK")
      }
      case "savepoint": {
        this.requireTransaction()
        this.savepoints.push({ name: statement.name, snapshot: this.toSnapshot() })
        return empty("SAVEPOINT")
      }
      case "release": {
        this.requireTransaction()
        const index = this.savepoints.map((entry) => entry.name).lastIndexOf(statement.name)
        if (index === -1) throw new DbError({ code: "SQL_SAVEPOINT", category: "internal", message: `unknown savepoint '${statement.name}'` })
        this.savepoints.splice(index, 1)
        return empty("RELEASE")
      }
    }
  }

  private requireTransaction(): void {
    if (this.depth === 0) throw new DbError({ code: "SQL_NO_TRANSACTION", category: "internal", message: "no transaction in progress" })
  }

  private createTable(statement: Extract<Statement, { kind: "create" }>): QueryResultSet {
    const name = normalizeTableName(statement.name)
    if (this.tables.has(name)) {
      if (statement.ifNotExists) return empty("CREATE")
      throw new DbError({ code: "SQL_TABLE_EXISTS", category: "constraint", message: `table '${name}' already exists` })
    }
    const primaryKeys = statement.columns.filter((column) => column.primaryKey)
    if (primaryKeys.length > 1) throw new DbError({ code: "SQL_PRIMARY_KEY", category: "syntax", message: "composite primary keys are not supported" })
    this.tables.set(name, { name, columns: statement.columns, rows: [], primaryIndex: new Map() })
    this.persist()
    return empty("CREATE")
  }

  private dropTable(statement: Extract<Statement, { kind: "drop" }>): QueryResultSet {
    const name = normalizeTableName(statement.name)
    if (!this.tables.has(name) && !statement.ifExists) {
      throw new DbError({ code: "SQL_NO_TABLE", category: "internal", message: `table '${name}' does not exist` })
    }
    this.tables.delete(name)
    this.sequences.delete(name)
    this.persist()
    return empty("DROP")
  }

  private insert(statement: Extract<Statement, { kind: "insert" }>, params: readonly SqlValue[]): QueryResultSet {
    const table = this.requireTable(statement.table)
    const columnNames = statement.columns ?? table.columns.map((column) => column.name)
    const indexes = columnNames.map((columnName) => {
      const index = table.columns.findIndex((column) => column.name === columnName)
      if (index === -1) throw new DbError({ code: "SQL_NO_COLUMN", category: "internal", message: `table '${table.name}' has no column '${columnName}'` })
      return index
    })
    const context = emptyContext()
    let inserted = 0
    for (const rowExprs of statement.rows) {
      if (rowExprs.length !== columnNames.length) {
        throw new DbError({ code: "SQL_INSERT_COLUMNS", category: "internal", message: `expected ${columnNames.length} values, received ${rowExprs.length}` })
      }
      const row: SqlValue[] = table.columns.map((column) => (column.default === undefined ? null : cloneValue(column.default)))
      rowExprs.forEach((expr, position) => {
        row[indexes[position]!] = this.evaluate(expr, context, params)
      })
      const primaryKey = table.columns.findIndex((column) => column.primaryKey)
      if (primaryKey >= 0 && row[primaryKey] === null) {
        const next = (this.sequences.get(table.name) ?? 0) + 1
        this.sequences.set(table.name, next)
        row[primaryKey] = next
      }
      this.validateRow(table, row)
      const key = primaryKey >= 0 ? String(row[primaryKey]) : undefined
      if (key !== undefined && table.primaryIndex.has(key)) {
        throw new DbError({ code: "SQL_UNIQUE", category: "constraint", message: `duplicate primary key '${key}' for table '${table.name}'` })
      }
      table.rows.push(row)
      if (key !== undefined) table.primaryIndex.set(key, table.rows.length - 1)
      inserted += 1
    }
    this.persist()
    return { fields: [], rows: [], rowCount: inserted, command: "INSERT" }
  }

  private update(statement: Extract<Statement, { kind: "update" }>, params: readonly SqlValue[]): QueryResultSet {
    const table = this.requireTable(statement.table)
    const assignments = statement.assignments.map((assignment) => {
      const index = table.columns.findIndex((column) => column.name === assignment.column)
      if (index === -1) throw new DbError({ code: "SQL_NO_COLUMN", category: "internal", message: `table '${table.name}' has no column '${assignment.column}'` })
      return { index, expr: assignment.value }
    })
    let updated = 0
    for (const row of table.rows) {
      const context = contextForRow(table, row)
      if (statement.where && !truthy(this.evaluate(statement.where, context, params))) continue
      const next = row.slice()
      for (const assignment of assignments) next[assignment.index] = this.evaluate(assignment.expr, context, params)
      this.validateRow(table, next)
      const primaryKey = table.columns.findIndex((column) => column.primaryKey)
      if (primaryKey >= 0) {
        const oldKey = row[primaryKey]
        const newKey = next[primaryKey]
        if (oldKey !== newKey) {
          if (table.primaryIndex.has(String(newKey))) {
            throw new DbError({ code: "SQL_UNIQUE", category: "constraint", message: `duplicate primary key '${newKey}' for table '${table.name}'` })
          }
          table.primaryIndex.delete(String(oldKey))
          table.primaryIndex.set(String(newKey), table.rows.indexOf(row))
        }
      }
      for (let index = 0; index < row.length; index += 1) row[index] = next[index]!
      updated += 1
    }
    this.persist()
    return { fields: [], rows: [], rowCount: updated, command: "UPDATE" }
  }

  private deleteRows(statement: Extract<Statement, { kind: "delete" }>, params: readonly SqlValue[]): QueryResultSet {
    const table = this.requireTable(statement.table)
    const kept: SqlValue[][] = []
    let deleted = 0
    for (const row of table.rows) {
      const context = contextForRow(table, row)
      const matches = !statement.where || truthy(this.evaluate(statement.where, context, params))
      if (matches) deleted += 1
      else kept.push(row)
    }
    table.rows = kept
    rebuildPrimaryIndex(table)
    this.persist()
    return { fields: [], rows: [], rowCount: deleted, command: "DELETE" }
  }

  private select(statement: Extract<Statement, { kind: "select" }>, params: readonly SqlValue[]): QueryResultSet {
    const contexts = this.buildContexts(statement, params)
    let filtered = statement.where ? contexts.filter((context) => truthy(this.evaluate(statement.where!, context, params))) : contexts

    const aggregateQuery = (statement.groupBy?.length ?? 0) > 0 || statement.columns.some((item) => item.expr && hasAggregate(item.expr)) || (statement.having ? hasAggregate(statement.having) : false)

    let fields: { name: string; type: ColumnType }[] = []
    let rows: { values: SqlValue[]; context: RowContext }[] = []

    if (aggregateQuery) {
      const groups = new Map<string, RowContext[]>()
      if (statement.groupBy && statement.groupBy.length > 0) {
        for (const context of filtered) {
          const key = JSON.stringify(statement.groupBy.map((expr) => this.evaluate(expr, context, params)))
          const list = groups.get(key)
          if (list) list.push(context)
          else groups.set(key, [context])
        }
      } else {
        groups.set("__all__", filtered)
      }
      if (groups.size === 0) groups.set("__all__", [])
      for (const group of groups.values()) {
        const representative = group[0] ?? emptyContext()
        if (statement.having && !truthy(this.evaluate(statement.having, representative, params, group))) continue
        const { names, values, types } = this.project(statement.columns, representative, params, group)
        if (fields.length === 0) fields = names.map((name, index) => ({ name, type: types[index]! }))
        rows.push({ values, context: representative })
      }
    } else {
      for (const context of filtered) {
        const { names, values, types } = this.project(statement.columns, context, params)
        if (fields.length === 0) fields = names.map((name, index) => ({ name, type: types[index]! }))
        rows.push({ values, context })
      }
    }

    if (statement.distinct) {
      const seen = new Set<string>()
      rows = rows.filter((row) => {
        const key = JSON.stringify(row.values)
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
    }

    if (statement.orderBy && statement.orderBy.length > 0) {
      const keyed = rows.map((row) => ({
        row,
        keys: statement.orderBy!.map((order) => {
          if (order.expr.kind === "column") {
            const columnName = order.expr.name
            const index = fields.findIndex((field) => field.name === columnName)
            if (index >= 0) return row.values[index] ?? null
          }
          return this.evaluate(order.expr, row.context, params)
        }),
      }))
      keyed.sort((left, right) => {
        for (let index = 0; index < statement.orderBy!.length; index += 1) {
          const comparison = compareValues(left.keys[index] ?? null, right.keys[index] ?? null)
          if (comparison !== 0) return statement.orderBy![index]!.direction === "desc" ? -comparison : comparison
        }
        return 0
      })
      rows = keyed.map((entry) => entry.row)
    }

    const offset = statement.offset ? Number(this.evaluate(statement.offset, emptyContext(), params)) : 0
    const limit = statement.limit ? Number(this.evaluate(statement.limit, emptyContext(), params)) : undefined
    const sliced = limit === undefined ? rows.slice(offset) : rows.slice(offset, offset + limit)
    this.metrics.increment("duckdb.rowsRead", sliced.length)
    return { fields, rows: sliced.map((row) => row.values), rowCount: sliced.length, command: "SELECT" }
  }

  private buildContexts(statement: Extract<Statement, { kind: "select" }>, params: readonly SqlValue[]): RowContext[] {
    if (!statement.from) return [emptyContext()]
    let contexts: RowContext[]
    if (statement.from.kind === "subquery" && statement.from.query) {
      const result = this.select(statement.from.query, params)
      const alias = statement.from.alias ?? "subquery"
      contexts = result.rows.map((row) => {
        const context = emptyContext()
        result.fields.forEach((field, index) => {
          setValue(context, field.name, row[index] ?? null, alias, field.type)
        })
        return context
      })
    } else {
      const table = this.requireTable(statement.from.name ?? "")
      const alias = statement.from.alias ?? table.name
      contexts = table.rows.map((row) => contextForRow(table, row, alias))
    }

    for (const join of statement.joins) contexts = this.applyJoin(contexts, join, params)
    return contexts
  }

  private applyJoin(left: RowContext[], join: Join, params: readonly SqlValue[]): RowContext[] {
    const table = this.requireTable(join.table)
    const alias = join.alias ?? table.name
    const rightRows = table.rows.map((row) => contextForRow(table, row, alias))
    const result: RowContext[] = []
    for (const leftContext of left) {
      let matched = false
      for (const rightContext of rightRows) {
        const merged = mergeContexts(leftContext, rightContext)
        if (truthy(this.evaluate(join.on, merged, params))) {
          result.push(merged)
          matched = true
        }
      }
      if (!matched && join.kind === "left") result.push(mergeContexts(leftContext, nullContext(table, alias)))
    }
    return result
  }

  private project(items: SelectItem[], context: RowContext, params: readonly SqlValue[], group?: RowContext[]): { names: string[]; values: SqlValue[]; types: ColumnType[] } {
    const names: string[] = []
    const values: SqlValue[] = []
    const types: ColumnType[] = []
    for (const item of items) {
      if (item.kind === "star") {
        for (const [name, value] of context.bare) {
          names.push(name)
          values.push(value)
          types.push(context.types.get(name) ?? inferType(value))
        }
        continue
      }
      const expr = item.expr!
      const value = this.evaluate(expr, context, params, group)
      names.push(item.alias ?? defaultName(expr))
      values.push(value)
      types.push((expr.kind === "column" ? context.types.get(expr.table ? `${expr.table}.${expr.name}` : expr.name) : undefined) ?? inferType(value))
    }
    return { names, values, types }
  }

  private evaluate(expr: Expr, context: RowContext, params: readonly SqlValue[], group?: RowContext[]): SqlValue {
    switch (expr.kind) {
      case "literal":
        return expr.value
      case "param": {
        const value = params[expr.index - 1]
        if (value === undefined) throw new DbError({ code: "SQL_PARAM", category: "internal", message: `missing parameter $${expr.index}` })
        return value
      }
      case "column": {
        const key = expr.table ? `${expr.table}.${expr.name}` : expr.name
        if (expr.table) {
          if (context.values.has(key)) return context.values.get(key) ?? null
          throw new DbError({ code: "SQL_NO_COLUMN", category: "internal", message: `unknown column '${key}'` })
        }
        if (context.ambiguous.has(expr.name)) {
          throw new DbError({ code: "SQL_AMBIGUOUS_COLUMN", category: "internal", message: `column '${expr.name}' is ambiguous` })
        }
        if (context.bare.has(expr.name)) return context.bare.get(expr.name) ?? null
        throw new DbError({ code: "SQL_NO_COLUMN", category: "internal", message: `unknown column '${key}'` })
      }
      case "unary":
        if (expr.op === "not") return !truthy(this.evaluate(expr.operand, context, params, group))
        return negate(this.evaluate(expr.operand, context, params, group))
      case "isNull": {
        const value = this.evaluate(expr.operand, context, params, group)
        const isNull = value === null
        return expr.negate ? !isNull : isNull
      }
      case "in": {
        const value = this.evaluate(expr.operand, context, params, group)
        const found = expr.list.some((item) => compareValues(value, this.evaluate(item, context, params, group)) === 0)
        return expr.negate ? !found : found
      }
      case "between": {
        const value = this.evaluate(expr.operand, context, params, group)
        const lower = this.evaluate(expr.lower, context, params, group)
        const upper = this.evaluate(expr.upper, context, params, group)
        const inside = compareValues(value, lower) >= 0 && compareValues(value, upper) <= 0
        return expr.negate ? !inside : inside
      }
      case "like": {
        const value = this.evaluate(expr.operand, context, params, group)
        const pattern = this.evaluate(expr.pattern, context, params, group)
        const matches = likePattern(pattern, value)
        return expr.negate ? !matches : matches
      }
      case "cast":
        return castValue(this.evaluate(expr.operand, context, params, group), expr.type)
      case "binary": {
        if (expr.op === "and") return truthy(this.evaluate(expr.left, context, params, group)) && truthy(this.evaluate(expr.right, context, params, group))
        if (expr.op === "or") return truthy(this.evaluate(expr.left, context, params, group)) || truthy(this.evaluate(expr.right, context, params, group))
        const left = this.evaluate(expr.left, context, params, group)
        const right = this.evaluate(expr.right, context, params, group)
        return applyBinary(expr.op, left, right)
      }
      case "function": {
        if (AGGREGATES.has(expr.name)) {
          if (!group) throw new DbError({ code: "SQL_AGGREGATE", category: "internal", message: `aggregate ${expr.name} requires GROUP BY context` })
          return aggregate(expr, group, (inner, groupContext) => this.evaluate(inner, groupContext, params))
        }
        const args = expr.args.map((arg) => this.evaluate(arg, context, params, group))
        return scalarFunction(expr.name, args)
      }
    }
  }

  private validateRow(table: Table, row: SqlValue[]): void {
    table.columns.forEach((column, index) => {
      const value = row[index] ?? null
      if (value === null) {
        if (!column.nullable) throw new DbError({ code: "SQL_NOT_NULL", category: "constraint", message: `column '${column.name}' of '${table.name}' cannot be null` })
        return
      }
      row[index] = coerceToType(value, column.type, `${table.name}.${column.name}`)
    })
  }

  private requireTable(name: string): Table {
    const table = this.tables.get(normalizeTableName(name))
    if (!table) throw new DbError({ code: "SQL_NO_TABLE", category: "internal", message: `table '${name}' does not exist` })
    return table
  }

  private persist(): void {
    if (this.depth > 0) return
    const snapshot = this.toSnapshot()
    this.options.onPersist?.(snapshot)
  }
}

function normalizeTableName(name: string): string {
  return name.toLowerCase()
}

function empty(command: string): QueryResultSet {
  return { fields: [], rows: [], rowCount: 0, command }
}

function emptyContext(): RowContext {
  return { values: new Map(), bare: new Map(), ambiguous: new Set(), types: new Map() }
}

function nullContext(table: Table, alias: string): RowContext {
  const context = emptyContext()
  table.columns.forEach((column) => setValue(context, column.name, null, alias, column.type))
  return context
}

function contextForRow(table: Table, row: SqlValue[], alias = table.name): RowContext {
  const context = emptyContext()
  table.columns.forEach((column, index) => setValue(context, column.name, row[index] ?? null, alias, column.type))
  return context
}

function setValue(context: RowContext, name: string, value: SqlValue, alias: string, type: ColumnType = inferType(value)): void {
  context.values.set(name, value)
  context.values.set(`${alias}.${name}`, value)
  if (context.bare.has(name)) context.ambiguous.add(name)
  else context.bare.set(name, value)
  if (!context.types.has(name)) context.types.set(name, type)
  context.types.set(`${alias}.${name}`, type)
}

function mergeContexts(left: RowContext, right: RowContext): RowContext {
  const merged = emptyContext()
  for (const source of [left, right]) {
    for (const [key, value] of source.values) merged.values.set(key, value)
    for (const [key, value] of source.bare) {
      if (merged.bare.has(key)) merged.ambiguous.add(key)
      else merged.bare.set(key, value)
    }
    for (const [key, type] of source.types) if (!merged.types.has(key)) merged.types.set(key, type)
    for (const key of source.ambiguous) merged.ambiguous.add(key)
  }
  return merged
}

function rebuildPrimaryIndex(table: Table): void {
  table.primaryIndex.clear()
  const primaryKey = table.columns.findIndex((column) => column.primaryKey)
  if (primaryKey < 0) return
  table.rows.forEach((row, index) => table.primaryIndex.set(String(row[primaryKey]), index))
}

function cloneValue(value: SqlValue): SqlValue {
  if (value instanceof Uint8Array) return new Uint8Array(value)
  if (Array.isArray(value)) return value.map(cloneValue)
  return value
}

function countParams(statement: Statement): number {
  let count = 0
  const walk = (expr: Expr | undefined): void => {
    if (!expr) return
    switch (expr.kind) {
      case "param":
        count = Math.max(count, expr.index)
        break
      case "binary":
        walk(expr.left)
        walk(expr.right)
        break
      case "unary":
        walk(expr.operand)
        break
      case "isNull":
        walk(expr.operand)
        break
      case "in":
        walk(expr.operand)
        expr.list.forEach(walk)
        break
      case "between":
        walk(expr.operand)
        walk(expr.lower)
        walk(expr.upper)
        break
      case "like":
        walk(expr.operand)
        walk(expr.pattern)
        break
      case "cast":
        walk(expr.operand)
        break
      case "function":
        expr.args.forEach(walk)
        break
    }
  }
  if (statement.kind === "select") {
    statement.columns.forEach((item) => walk(item.expr))
    walk(statement.where)
    walk(statement.having)
    statement.groupBy?.forEach(walk)
    statement.orderBy?.forEach((order) => walk(order.expr))
    walk(statement.limit)
    walk(statement.offset)
  } else if (statement.kind === "insert") {
    statement.rows.forEach((row) => row.forEach(walk))
  } else if (statement.kind === "update") {
    statement.assignments.forEach((assignment) => walk(assignment.value))
    walk(statement.where)
  } else if (statement.kind === "delete") {
    walk(statement.where)
  }
  return count
}

function hasAggregate(expr: Expr): boolean {
  switch (expr.kind) {
    case "function":
      return AGGREGATES.has(expr.name) || expr.args.some(hasAggregate)
    case "binary":
      return hasAggregate(expr.left) || hasAggregate(expr.right)
    case "unary":
    case "isNull":
    case "cast":
      return hasAggregate(expr.operand)
    case "in":
      return hasAggregate(expr.operand) || expr.list.some(hasAggregate)
    case "between":
      return hasAggregate(expr.operand) || hasAggregate(expr.lower) || hasAggregate(expr.upper)
    case "like":
      return hasAggregate(expr.operand) || hasAggregate(expr.pattern)
    default:
      return false
  }
}

function defaultName(expr: Expr): string {
  switch (expr.kind) {
    case "column":
      return expr.name
    case "function":
      return expr.star ? `${expr.name.toLowerCase()}(*)` : `${expr.name.toLowerCase()}(${expr.args.map(defaultName).join(", ")})`
    case "literal":
      return String(expr.value)
    case "cast":
      return defaultName(expr.operand)
    case "binary":
      return `${defaultName(expr.left)} ${expr.op} ${defaultName(expr.right)}`
    case "unary":
      return `${expr.op} ${defaultName(expr.operand)}`
    case "isNull":
      return `${defaultName(expr.operand)} is null`
    case "in":
      return `${defaultName(expr.operand)} in (...)`
    case "between":
      return `${defaultName(expr.operand)} between`
    case "like":
      return `${defaultName(expr.operand)} like`
    case "param":
      return `$${expr.index}`
  }
}

function aggregate(expr: Extract<Expr, { kind: "function" }>, group: RowContext[], evaluate: (expr: Expr, context: RowContext) => SqlValue): SqlValue {
  if (expr.name === "COUNT") {
    if (expr.star) return group.length
    const values = group.map((context) => evaluate(expr.args[0]!, context)).filter((value) => value !== null)
    return values.length
  }
  const values = group.map((context) => evaluate(expr.args[0]!, context)).filter((value): value is number | bigint => value !== null && (typeof value === "number" || typeof value === "bigint"))
  if (expr.name === "SUM") return values.reduce<number>((total, value) => total + Number(value), 0)
  if (expr.name === "AVG") return values.length === 0 ? null : values.reduce<number>((total, value) => total + Number(value), 0) / values.length
  const all = group.map((context) => evaluate(expr.args[0]!, context)).filter((value) => value !== null)
  if (all.length === 0) return null
  if (expr.name === "MIN") return all.reduce((min, value) => (compareValues(value, min) < 0 ? value : min))
  return all.reduce((max, value) => (compareValues(value, max) > 0 ? value : max))
}

function scalarFunction(name: string, args: SqlValue[]): SqlValue {
  switch (name) {
    case "UPPER":
      return args[0] === null ? null : String(args[0]).toUpperCase()
    case "LOWER":
      return args[0] === null ? null : String(args[0]).toLowerCase()
    case "LENGTH":
      return args[0] === null ? null : String(args[0]).length
    case "ABS":
      return args[0] === null ? null : Math.abs(Number(args[0]))
    case "ROUND":
      return args[0] === null ? null : Math.round(Number(args[0]) * 10 ** Number(args[1] ?? 0)) / 10 ** Number(args[1] ?? 0)
    case "COALESCE":
      return args.find((value) => value !== null) ?? null
    case "NOW":
    case "CURRENT_TIMESTAMP":
      return new Date().toISOString()
    case "CONCAT":
      return args.map((value) => (value === null ? "" : String(value))).join("")
    case "TRIM":
      return args[0] === null ? null : String(args[0]).trim()
    default:
      throw new DbError({ code: "SQL_NO_FUNCTION", category: "unsupported", message: `unsupported function '${name}'` })
  }
}

function applyBinary(op: BinaryOp, left: SqlValue, right: SqlValue): SqlValue {
  if (op === "||") return `${left === null ? "" : String(left)}${right === null ? "" : String(right)}`
  if (left === null || right === null) {
    if (op === "=" || op === "<>" || op === "<" || op === "<=" || op === ">" || op === ">=") return null
    return null
  }
  switch (op) {
    case "=":
      return compareValues(left, right) === 0
    case "<>":
      return compareValues(left, right) !== 0
    case "<":
      return compareValues(left, right) < 0
    case "<=":
      return compareValues(left, right) <= 0
    case ">":
      return compareValues(left, right) > 0
    case ">=":
      return compareValues(left, right) >= 0
    case "+":
      return numeric(left, right, (a, b) => a + b)
    case "-":
      return numeric(left, right, (a, b) => a - b)
    case "*":
      return numeric(left, right, (a, b) => a * b)
    case "/": {
      const divisor = Number(right)
      if (divisor === 0) throw new DbError({ code: "SQL_DIV_ZERO", category: "internal", message: "division by zero" })
      return Number(left) / divisor
    }
    case "%":
      return Number(left) % Number(right)
    default:
      return null
  }
}

function numeric(left: SqlValue, right: SqlValue, operation: (a: number, b: number) => number): number {
  return operation(Number(left), Number(right))
}

function negate(value: SqlValue): SqlValue {
  return value === null ? null : -Number(value)
}

function compareValues(left: SqlValue, right: SqlValue): number {
  if (left === null && right === null) return 0
  if (left === null) return 1
  if (right === null) return -1
  if (typeof left === "number" || typeof left === "bigint") {
    const a = Number(left)
    const b = Number(right)
    return a === b ? 0 : a < b ? -1 : 1
  }
  if (typeof left === "boolean") return Number(left) - Number(right)
  if (left instanceof Uint8Array) return Buffer.compare(Buffer.from(left), Buffer.from(right instanceof Uint8Array ? right : new Uint8Array()))
  return String(left) < String(right) ? -1 : String(left) > String(right) ? 1 : 0
}

function likePattern(pattern: SqlValue, value: SqlValue): boolean {
  if (pattern === null || value === null) return false
  const escaped = String(pattern).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*").replace(/_/g, ".")
  return new RegExp(`^${escaped}$`, "s").test(String(value))
}

function truthy(value: SqlValue): boolean {
  if (value === null) return false
  if (typeof value === "boolean") return value
  if (typeof value === "number" || typeof value === "bigint") return Number(value) !== 0
  return String(value).length > 0
}

function inferType(value: SqlValue): ColumnType {
  if (value === null) return "VARCHAR"
  if (typeof value === "boolean") return "BOOLEAN"
  if (typeof value === "bigint") return "BIGINT"
  if (typeof value === "number") return Number.isInteger(value) ? "INTEGER" : "DOUBLE"
  if (value instanceof Uint8Array) return "BLOB"
  if (Array.isArray(value)) return "JSON"
  return "VARCHAR"
}

function coerceToType(value: SqlValue, type: ColumnType, label: string): SqlValue {
  switch (type) {
    case "INTEGER":
    case "BIGINT": {
      const number = typeof value === "number" ? value : Number(String(value))
      if (!Number.isFinite(number)) throw new DbError({ code: "SQL_TYPE", category: "constraint", message: `invalid integer for ${label}` })
      return Math.trunc(number)
    }
    case "DOUBLE":
    case "DECIMAL": {
      const number = typeof value === "number" ? value : Number(String(value))
      if (!Number.isFinite(number)) throw new DbError({ code: "SQL_TYPE", category: "constraint", message: `invalid number for ${label}` })
      return number
    }
    case "BOOLEAN":
      if (typeof value === "boolean") return value
      if (typeof value === "number") return value !== 0
      return ["true", "t", "1", "yes"].includes(String(value).toLowerCase())
    case "VARCHAR":
      return typeof value === "string" ? value : String(value)
    case "DATE":
      return String(value).slice(0, 10)
    case "TIMESTAMP":
      return value instanceof Date ? value.toISOString() : String(value)
    case "JSON":
      return typeof value === "string" ? value : JSON.stringify(value)
    case "BLOB":
      return value instanceof Uint8Array ? value : new Uint8Array(Buffer.from(String(value)))
  }
}

function castValue(value: SqlValue, type: ColumnType): SqlValue {
  if (value === null) return null
  return coerceToType(value, type, "CAST")
}
