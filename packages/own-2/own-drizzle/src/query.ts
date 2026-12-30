// Copyright (c) 2026 onelpawarai. All rights reserved.

import { InvalidArgumentError, NoValuesError, NotFoundError } from "./errors.ts"
import { Column, Table, type RelationDefinition } from "./schema.ts"
import { RawSQL, and, count, inArray, isColumn, isSQL, quoteIdentifier, sql, toSQL, type SQL, type SqlValue } from "./sql.ts"

export interface Executor {
  all<T = Record<string, unknown>>(sql: string, params?: SqlValue[]): T[]
  run(sql: string, params?: SqlValue[]): { changes: number; lastInsertRowid: number | bigint }
  transaction<T>(fn: () => T): T
  values?(sql: string, params?: SqlValue[]): unknown[][]
}

export interface CompiledQuery {
  sql: string
  params: SqlValue[]
}

type SelectedFields = Record<string, Column | SQL>

interface Selection {
  alias: string
  expression: SQL
  column?: Column
}

function buildSelections(fields: SelectedFields): Selection[] {
  return Object.entries(fields).map(([alias, value]) => {
    if (isColumn(value)) return { alias, expression: value.getSQL(), column: value }
    if (isSQL(value)) return { alias, expression: value }
    throw new InvalidArgumentError(`invalid selection for "${alias}"`)
  })
}

function decodeRow(row: Record<string, unknown>, selections: Selection[]): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const selection of selections) {
    const raw = row[selection.alias]
    out[selection.alias] = selection.column ? selection.column.decode(raw) : raw
  }
  return out
}

/** SQLite RETURNING only accepts unqualified column references. */
function returningClause(fields: SelectedFields): string {
  return buildSelections(fields)
    .map((selection) =>
      selection.column
        ? `${quoteIdentifier(selection.column.name)} as ${quoteIdentifier(selection.alias)}`
        : `${selection.expression.toQuery().sql} as ${quoteIdentifier(selection.alias)}`,
    )
    .join(", ")
}

function selectionForTable(table: Table, aliasPrefix = ""): Selection[] {
  return Object.entries(table.columns).map(([name, column]) => ({
    alias: aliasPrefix ? `${aliasPrefix}.${name}` : name,
    expression: column.getSQL(),
    column,
  }))
}

type JoinType = "left" | "inner" | "right" | "full"

interface Join {
  type: JoinType
  table: Table
  on: SQL
}

/** Fluent SELECT builder that compiles to a single parameterised statement. */
export class SelectBuilder<TResult = Record<string, unknown>> implements PromiseLike<TResult[]> {
  private selections: Selection[]
  private fromTable?: Table
  private joins: Join[] = []
  private whereClause?: SQL
  private groupByColumns: Array<Column | SQL> = []
  private havingClause?: SQL
  private orderByClauses: SQL[] = []
  private limitValue?: number
  private offsetValue?: number
  private distinctValue = false
  private readonly explicitFields: boolean

  constructor(
    private readonly executor: Executor,
    fields?: SelectedFields,
  ) {
    this.selections = fields ? buildSelections(fields) : []
    this.explicitFields = Boolean(fields)
  }

  from(table: Table): this {
    this.fromTable = table
    if (this.selections.length === 0) this.selections = selectionForTable(table)
    return this
  }

  leftJoin(table: Table, on: SQL): this {
    this.joins.push({ type: "left", table, on })
    if (!this.explicitFields) this.selections.push(...selectionForTable(table, table.tableName))
    return this
  }

  innerJoin(table: Table, on: SQL): this {
    this.joins.push({ type: "inner", table, on })
    if (!this.explicitFields) this.selections.push(...selectionForTable(table, table.tableName))
    return this
  }

  rightJoin(table: Table, on: SQL): this {
    this.joins.push({ type: "right", table, on })
    if (!this.explicitFields) this.selections.push(...selectionForTable(table, table.tableName))
    return this
  }

  where(condition: SQL | undefined): this {
    this.whereClause = this.whereClause ? and(this.whereClause, condition) : condition
    return this
  }

  groupBy(...columns: Array<Column | SQL>): this {
    this.groupByColumns.push(...columns)
    return this
  }

  having(condition: SQL | undefined): this {
    this.havingClause = this.havingClause ? and(this.havingClause, condition) : condition
    return this
  }

  orderBy(...clauses: SQL[]): this {
    this.orderByClauses.push(...clauses)
    return this
  }

  limit(value: number): this {
    this.limitValue = value
    return this
  }

  offset(value: number): this {
    this.offsetValue = value
    return this
  }

  distinct(): this {
    this.distinctValue = true
    return this
  }

  $dynamic(): this {
    return this
  }

  toSQL(): CompiledQuery {
    if (!this.fromTable) throw new InvalidArgumentError("select() requires from()")
    const selectList = this.selections.map((selection) => `${selection.expression.toQuery().sql} as ${quoteIdentifier(selection.alias)}`)
    const parts: SQL[] = [new RawSQL([{ value: `select ${this.distinctValue ? "distinct " : ""}${selectList.join(", ")}` }])]
    parts.push(new RawSQL([{ value: ` from ${quoteIdentifier(this.fromTable.tableName)}` }]))
    for (const join of this.joins) {
      parts.push(new RawSQL([{ value: ` ${join.type} join ${quoteIdentifier(join.table.tableName)} on ` }, { nested: join.on }]))
    }
    if (this.whereClause) parts.push(new RawSQL([{ value: " where " }, { nested: this.whereClause }]))
    if (this.groupByColumns.length > 0)
      parts.push(
        new RawSQL([
          { value: ` group by ${this.groupByColumns.map((column) => toSQL(column).toQuery().sql).join(", ")}` },
        ]),
      )
    if (this.havingClause) parts.push(new RawSQL([{ value: " having " }, { nested: this.havingClause }]))
    if (this.orderByClauses.length > 0)
      parts.push(new RawSQL([{ value: ` order by ${this.orderByClauses.map((clause) => clause.toQuery().sql).join(", ")}` }]))
    if (this.limitValue !== undefined) parts.push(new RawSQL([{ value: ` limit ${this.limitValue}` }]))
    if (this.offsetValue !== undefined) parts.push(new RawSQL([{ value: ` offset ${this.offsetValue}` }]))
    const compiled = parts.reduce(
      (acc, part) => {
        const rendered = part.toQuery()
        return { sql: acc.sql + rendered.sql, params: [...acc.params, ...rendered.params] }
      },
      { sql: "", params: [] as SqlValue[] },
    )
    return compiled
  }

  all(): TResult[] {
    const { sql: statement, params } = this.toSQL()
    return this.executor.all<Record<string, unknown>>(statement, params).map((row) => decodeRow(row, this.selections) as TResult)
  }

  get(): TResult | undefined {
    this.limitValue = 1
    return this.all()[0]
  }

  then<T1 = TResult[], T2 = never>(
    onFulfilled?: ((value: TResult[]) => T1 | PromiseLike<T1>) | null,
    onRejected?: ((reason: unknown) => T2 | PromiseLike<T2>) | null,
  ): Promise<T1 | T2> {
    try {
      return Promise.resolve(this.all()).then(onFulfilled, onRejected)
    } catch (error) {
      return Promise.reject(error).then(onFulfilled, onRejected) as Promise<T1 | T2>
    }
  }
}

type ValueMap = Record<string, unknown>

function valuesToRows(table: Table, values: ValueMap | ValueMap[]): ValueMap[] {
  const rows = Array.isArray(values) ? values : [values]
  if (rows.length === 0) throw new NoValuesError()
  return rows
}

/** INSERT builder with conflict handling and `returning()`. */
export class InsertBuilder<TResult = Record<string, unknown>> implements PromiseLike<{ changes: number; lastInsertRowid: number | bigint }> {
  private rows: ValueMap[] = []
  private returningFields?: SelectedFields
  private conflict?: SQL
  private conflictAction: "nothing" | "update" = "nothing"

  constructor(
    private readonly executor: Executor,
    private readonly table: Table,
  ) {}

  values(values: ValueMap | ValueMap[]): this {
    this.rows = valuesToRows(this.table, values)
    return this
  }

  returning(fields?: SelectedFields): this {
    this.returningFields = fields ?? Object.fromEntries(Object.entries(this.table.columns))
    return this
  }

  onConflictDoNothing(options: { target?: Column | Column[] } = {}): this {
    const targetColumns = options.target ? (Array.isArray(options.target) ? options.target : [options.target]) : []
    const target = targetColumns.length > 0 ? ` (${targetColumns.map((column) => quoteIdentifier(column.name)).join(", ")})` : ""
    this.conflict = new RawSQL([{ value: ` on conflict${target} do nothing` }])
    this.conflictAction = "nothing"
    return this
  }

  onConflictDoUpdate(options: { target: Column | Column[]; set: ValueMap | SQL }): this {
    const target = Array.isArray(options.target) ? options.target : [options.target]
    const targetSql = target.map((column) => quoteIdentifier(column.name)).join(", ")
    if (isSQL(options.set)) {
      this.conflict = new RawSQL([{ value: ` on conflict (${targetSql}) do update set ` }, { nested: options.set }])
    } else {
      const assignments = Object.entries(options.set).map(([key, value]) => {
        const column = this.table.column(key)
        return new RawSQL([{ value: `${quoteIdentifier(column.name)} = ` }, { nested: sql`${value === null ? null : column.encode(value)}` }])
      })
      this.conflict = new RawSQL([
        { value: ` on conflict (${targetSql}) do update set ` },
        ...assignments.flatMap((assignment, index) => [...(index ? [{ value: ", " }] : []), { nested: assignment }]),
      ])
    }
    this.conflictAction = "update"
    return this
  }

  /** Rows are grouped by their key signature so heterogeneous inserts stay valid. */
  private statements(): CompiledQuery[] {
    const groups: Array<{ keys: string[]; rows: ValueMap[] }> = []
    for (const row of this.rows) {
      const keys = Object.keys(row)
      const signature = keys.join("|")
      const last = groups[groups.length - 1]
      if (last && last.keys.join("|") === signature) last.rows.push(row)
      else groups.push({ keys, rows: [row] })
    }
    return groups.map(({ keys, rows }) => {
      const tableColumns = keys.map((key) => this.table.column(key))
      const rowsSql = rows.map((row) => `(${keys.map((key) => (row[key] === null ? "null" : "?")).join(", ")})`).join(", ")
      const params: SqlValue[] = []
      for (const row of rows) {
        for (const [index, key] of keys.entries()) {
          const value = row[key]
          if (value === null) continue
          params.push(tableColumns[index]!.encode(value))
        }
      }
      const columnList = tableColumns.map((column) => quoteIdentifier(column.name)).join(", ")
      let statement = `insert into ${quoteIdentifier(this.table.tableName)} (${columnList}) values ${rowsSql}`
      if (this.conflict) {
        const conflict = this.conflict.toQuery()
        statement += conflict.sql
        params.push(...conflict.params)
      }
      if (this.returningFields) statement += ` returning ${returningClause(this.returningFields)}`
      return { sql: statement, params }
    })
  }

  toSQL(): CompiledQuery {
    return this.statements()[0]!
  }

  all(): TResult[] {
    const results: TResult[] = []
    for (const { sql: statement, params } of this.statements()) {
      const rows = this.executor.all<Record<string, unknown>>(statement, params)
      if (this.returningFields) results.push(...(rows.map((row) => decodeRow(row, buildSelections(this.returningFields!)) as TResult)))
    }
    return results
  }

  get(): TResult | undefined {
    return this.all()[0]
  }

  run(): { changes: number; lastInsertRowid: number | bigint } {
    let changes = 0
    let lastInsertRowid: number | bigint = 0
    for (const { sql: statement, params } of this.statements()) {
      const result = this.executor.run(statement, params)
      changes += result.changes
      lastInsertRowid = result.lastInsertRowid
    }
    return { changes, lastInsertRowid }
  }

  then<T1 = { changes: number; lastInsertRowid: number | bigint }, T2 = never>(
    onFulfilled?: ((value: { changes: number; lastInsertRowid: number | bigint }) => T1 | PromiseLike<T1>) | null,
    onRejected?: ((reason: unknown) => T2 | PromiseLike<T2>) | null,
  ): Promise<T1 | T2> {
    try {
      const result = this.returningFields ? (this.all() as unknown as { changes: number; lastInsertRowid: number | bigint }) : this.run()
      return Promise.resolve(result).then(onFulfilled, onRejected)
    } catch (error) {
      return Promise.reject(error).then(onFulfilled, onRejected) as Promise<T1 | T2>
    }
  }
}

export class UpdateBuilder<TResult = Record<string, unknown>> implements PromiseLike<{ changes: number }> {
  private assignments: SQL[] = []
  private whereClause?: SQL
  private returningFields?: SelectedFields

  constructor(
    private readonly executor: Executor,
    private readonly table: Table,
  ) {}

  set(values: ValueMap): this {
    this.assignments = Object.entries(values).map(([key, value]) => {
      const column = this.table.column(key)
      // SQLite rejects qualified column names on the left side of SET.
      return new RawSQL([{ value: `${quoteIdentifier(column.name)} = ` }, { nested: sql`${value === null ? null : column.encode(value)}` }])
    })
    if (this.assignments.length === 0) throw new NoValuesError("update().set() requires at least one value")
    return this
  }

  where(condition: SQL | undefined): this {
    this.whereClause = condition
    return this
  }

  returning(fields?: SelectedFields): this {
    this.returningFields = fields ?? Object.fromEntries(Object.entries(this.table.columns))
    return this
  }

  toSQL(): CompiledQuery {
    const setSql = this.assignments
      .map((assignment) => assignment.toQuery())
      .reduce((acc, rendered) => ({ sql: acc.sql ? `${acc.sql}, ${rendered.sql}` : rendered.sql, params: [...acc.params, ...rendered.params] }), {
        sql: "",
        params: [] as SqlValue[],
      })
    let statement = `update ${quoteIdentifier(this.table.tableName)} set ${setSql.sql}`
    const params = [...setSql.params]
    if (this.whereClause) {
      const rendered = this.whereClause.toQuery()
      statement += ` where ${rendered.sql}`
      params.push(...rendered.params)
    }
    if (this.returningFields) statement += ` returning ${returningClause(this.returningFields)}`
    return { sql: statement, params }
  }

  all(): TResult[] {
    const { sql: statement, params } = this.toSQL()
    const rows = this.executor.all<Record<string, unknown>>(statement, params)
    if (!this.returningFields) return []
    return rows.map((row) => decodeRow(row, buildSelections(this.returningFields!)) as TResult)
  }

  get(): TResult | undefined {
    return this.all()[0]
  }

  run(): { changes: number } {
    const { sql: statement, params } = this.toSQL()
    return this.executor.run(statement, params)
  }

  then<T1 = { changes: number }, T2 = never>(
    onFulfilled?: ((value: { changes: number }) => T1 | PromiseLike<T1>) | null,
    onRejected?: ((reason: unknown) => T2 | PromiseLike<T2>) | null,
  ): Promise<T1 | T2> {
    try {
      return Promise.resolve(this.returningFields ? (this.all() as unknown as { changes: number }) : this.run()).then(onFulfilled, onRejected)
    } catch (error) {
      return Promise.reject(error).then(onFulfilled, onRejected) as Promise<T1 | T2>
    }
  }
}

export class DeleteBuilder<TResult = Record<string, unknown>> implements PromiseLike<{ changes: number }> {
  private whereClause?: SQL
  private returningFields?: SelectedFields

  constructor(
    private readonly executor: Executor,
    private readonly table: Table,
  ) {}

  where(condition: SQL | undefined): this {
    this.whereClause = condition
    return this
  }

  returning(fields?: SelectedFields): this {
    this.returningFields = fields ?? Object.fromEntries(Object.entries(this.table.columns))
    return this
  }

  toSQL(): CompiledQuery {
    let statement = `delete from ${quoteIdentifier(this.table.tableName)}`
    const params: SqlValue[] = []
    if (this.whereClause) {
      const rendered = this.whereClause.toQuery()
      statement += ` where ${rendered.sql}`
      params.push(...rendered.params)
    }
    if (this.returningFields) statement += ` returning ${returningClause(this.returningFields)}`
    return { sql: statement, params }
  }

  all(): TResult[] {
    const { sql: statement, params } = this.toSQL()
    const rows = this.executor.all<Record<string, unknown>>(statement, params)
    if (!this.returningFields) return []
    return rows.map((row) => decodeRow(row, buildSelections(this.returningFields!)) as TResult)
  }

  run(): { changes: number } {
    const { sql: statement, params } = this.toSQL()
    return this.executor.run(statement, params)
  }

  then<T1 = { changes: number }, T2 = never>(
    onFulfilled?: ((value: { changes: number }) => T1 | PromiseLike<T1>) | null,
    onRejected?: ((reason: unknown) => T2 | PromiseLike<T2>) | null,
  ): Promise<T1 | T2> {
    try {
      return Promise.resolve(this.returningFields ? (this.all() as unknown as { changes: number }) : this.run()).then(onFulfilled, onRejected)
    } catch (error) {
      return Promise.reject(error).then(onFulfilled, onRejected) as Promise<T1 | T2>
    }
  }
}

export interface FindManyOptions {
  where?: SQL
  columns?: Record<string, boolean>
  with?: Record<string, boolean | { columns?: Record<string, boolean>; where?: SQL; limit?: number }>
  orderBy?: SQL | SQL[]
  limit?: number
  offset?: number
}

/** Relational query API (`db.query.users.findMany({ with: ... })`). */
export class RelationalQuery {
  constructor(
    private readonly executor: Executor,
    private readonly table: Table,
    private readonly relationMap: Record<string, RelationDefinition>,
    private readonly allRelations: Record<string, Record<string, RelationDefinition>>,
  ) {}

  private columnsFor(columns?: Record<string, boolean>): SelectedFields {
    if (!columns) return { ...this.table.columns }
    const selected: SelectedFields = {}
    for (const [name, enabled] of Object.entries(columns)) if (enabled) selected[name] = this.table.column(name)
    return Object.keys(selected).length > 0 ? selected : { ...this.table.columns }
  }

  findMany(options: FindManyOptions = {}): Record<string, unknown>[] {
    const fields = this.columnsFor(options.columns)
    const extraColumns = new Set<string>()
    for (const [name, config] of Object.entries(options.with ?? {})) {
      if (!config) continue
      const relation = this.relationMap[name]
      if (!relation) continue
      for (const field of relation.fields) {
        if (!(field.name in fields)) {
          fields[field.name] = field
          extraColumns.add(field.name)
        }
      }
    }
    const builder = new SelectBuilder<Record<string, unknown>>(this.executor, fields).from(this.table)
    if (options.where) builder.where(options.where)
    if (options.orderBy) builder.orderBy(...(Array.isArray(options.orderBy) ? options.orderBy : [options.orderBy]))
    if (options.limit !== undefined) builder.limit(options.limit)
    if (options.offset !== undefined) builder.offset(options.offset)
    const rows = builder.all()
    const withRelations = this.attachRelations(rows, options.with)
    for (const row of withRelations) for (const column of extraColumns) delete row[column]
    return withRelations
  }

  findFirst(options: FindManyOptions = {}): Record<string, unknown> | undefined {
    return this.findMany({ ...options, limit: 1 })[0]
  }

  private attachRelations(
    rows: Record<string, unknown>[],
    withRelations?: Record<string, boolean | { columns?: Record<string, boolean>; where?: SQL; limit?: number }>,
  ): Record<string, unknown>[] {
    if (!withRelations || rows.length === 0) return rows
    for (const [name, config] of Object.entries(withRelations)) {
      if (!config) continue
      const relation = this.relationMap[name]
      if (!relation) throw new InvalidArgumentError(`relation "${name}" is not defined on table "${this.table.tableName}"`)
      const targetTable = relation.table()
      const options = typeof config === "object" ? config : {}
      const parentValues = rows.map((row) => row[relation.fields[0]!.name]).filter((value) => value !== undefined && value !== null)
      if (parentValues.length === 0) {
        for (const row of rows) row[name] = relation.type === "one" ? undefined : []
        continue
      }

      const fields = options.columns ? this.columnsForTable(targetTable, options.columns) : selectionFields(targetTable)
      const referenceKeys = relation.references.map((column) => column.name)
      const extra: string[] = []
      for (const column of relation.references) {
        if (!(column.name in fields)) {
          fields[column.name] = column
          extra.push(column.name)
        }
      }
      const childBuilder = new SelectBuilder<Record<string, unknown>>(this.executor, fields)
        .from(targetTable)
        .where(inArray(relation.references[0]!, parentValues as SqlValue[]))
      if (options.where) childBuilder.where(options.where)
      const children = childBuilder.all()

      for (const row of rows) {
        const parentValue = row[relation.fields[0]!.name]
        let matched = children.filter((child) => child[referenceKeys[0]!] === parentValue)
        if (options.limit !== undefined) matched = matched.slice(0, options.limit)
        row[name] = relation.type === "one" ? matched[0] : matched
      }
      for (const child of children) for (const key of extra) delete child[key]
    }
    return rows
  }

  private columnsForTable(table: Table, columns: Record<string, boolean>): SelectedFields {
    const selected: SelectedFields = {}
    for (const [name, enabled] of Object.entries(columns)) if (enabled) selected[name] = table.column(name)
    return Object.keys(selected).length > 0 ? selected : { ...table.columns }
  }
}

function extractWith(options: Record<string, unknown>): Record<string, boolean | object> | undefined {
  const withClause = options.with
  return typeof withClause === "object" && withClause !== null ? (withClause as Record<string, boolean | object>) : undefined
}

function selectionFields(table: Table): SelectedFields {
  return { ...table.columns }
}

function inValues(column: Column, values: SqlValue[]): SQL {
  return inArray(column, values)
}

/** Table-agnostic database handle returned by `drizzle()`. */
export class DrizzleDatabase<TSchema extends Record<string, unknown> = Record<string, unknown>> {
  readonly query: Record<string, RelationalQuery>
  readonly $client: Executor & { exec?: (sql: string) => void; pragma?: (name: string, value?: string | number | boolean) => unknown }

  constructor(
    private readonly executor: Executor,
    private readonly schema: TSchema,
  ) {
    this.$client = executor as DrizzleDatabase["$client"]
    const relationTables = new Map<string, Record<string, RelationDefinition>>()
    for (const value of Object.values(schema)) {
      if (value && typeof value === "object" && "relations" in (value as object) && "table" in (value as object)) {
        const definition = value as { table: Table; relations: Record<string, RelationDefinition> }
        relationTables.set(definition.table.tableName, definition.relations)
      }
    }
    const query: Record<string, RelationalQuery> = {}
    for (const value of Object.values(schema)) {
      if (value instanceof Table) {
        query[value.tableName] = new RelationalQuery(executor, value, relationTables.get(value.tableName) ?? {}, Object.fromEntries(relationTables))
      }
    }
    this.query = query
  }

  select<T = Record<string, unknown>>(fields?: SelectedFields): SelectBuilder<T> {
    return new SelectBuilder<T>(this.executor, fields)
  }

  selectDistinct<T = Record<string, unknown>>(fields?: SelectedFields): SelectBuilder<T> {
    return new SelectBuilder<T>(this.executor, fields).distinct()
  }

  insert<T = Record<string, unknown>>(table: Table): InsertBuilder<T> {
    return new InsertBuilder<T>(this.executor, table)
  }

  update<T = Record<string, unknown>>(table: Table): UpdateBuilder<T> {
    return new UpdateBuilder<T>(this.executor, table)
  }

  delete<T = Record<string, unknown>>(table: Table): DeleteBuilder<T> {
    return new DeleteBuilder<T>(this.executor, table)
  }

  run(query: SQL): { changes: number; lastInsertRowid: number | bigint } {
    const { sql: statement, params } = query.toQuery()
    return this.executor.run(statement, params)
  }

  all<T = Record<string, unknown>>(query: SQL): T[] {
    const { sql: statement, params } = query.toQuery()
    return this.executor.all<T>(statement, params)
  }

  get<T = Record<string, unknown>>(query: SQL): T | undefined {
    return this.all<T>(query)[0]
  }

  values<T = unknown[]>(query: SQL): T[] {
    const { sql: statement, params } = query.toQuery()
    if (!this.executor.values) throw new InvalidArgumentError("executor does not support values()")
    return this.executor.values(statement, params) as T[]
  }

  transaction<T>(fn: (tx: DrizzleDatabase<TSchema>) => T): T {
    return this.executor.transaction(() => fn(this))
  }

  async transactionAsync<T>(fn: (tx: DrizzleDatabase<TSchema>) => Promise<T>): Promise<T> {
    const client = this.executor as unknown as { transactionAsync?: (fn: (tx: unknown) => Promise<T>) => Promise<T> }
    if (client.transactionAsync) return client.transactionAsync(() => fn(this))
    return fn(this)
  }

  /** Row count for a table, optionally filtered. */
  count(table: Table, where?: SQL): number {
    const row = this.select<{ value: number }>({ value: count() }).from(table).where(where).get()
    return Number(row?.value ?? 0)
  }

  /** Fails with `NotFoundError` when no row matches. */
  findOrFail<T = Record<string, unknown>>(table: Table, where: SQL): T {
    const row = this.select<T>().from(table).where(where).get()
    if (!row) throw new NotFoundError(`no row found in "${table.tableName}"`)
    return row
  }
}

/** Adapts a `SqliteClient` (tagged-template API) to the executor contract. */
export interface SqliteLikeClient {
  // biome-ignore lint/suspicious/noExplicitAny: structural adapter for SqliteClient
  query(sql: string, params?: SqlValue[]): any
  transaction<T>(fn: () => T): T
  exec?(sql: string): void
}

export function sqliteExecutor(client: SqliteLikeClient): Executor & { exec?: (sql: string) => void; transactionAsync?: <T>(fn: () => Promise<T>) => Promise<T> } {
  return {
    all: <T>(statement: string, params: SqlValue[] = []) => client.query(statement, params).allSync() as T[],
    run: (statement: string, params: SqlValue[] = []) => client.query(statement, params).runSync(),
    values: (statement: string, params: SqlValue[] = []) => {
      const query = client.query(statement, params)
      if (typeof query.valuesSync === "function") return query.valuesSync() as unknown[][]
      return (query.allSync() as Record<string, unknown>[]).map((row) => Object.values(row))
    },
    transaction: <T>(fn: () => T) => client.transaction(fn),
    exec: client.exec ? (statement: string) => client.exec!(statement) : undefined,
    transactionAsync: (client as { transactionAsync?: <T>(fn: () => Promise<T>) => Promise<T> }).transactionAsync?.bind(client),
  }
}

function isSqliteClient(value: unknown): value is SqliteLikeClient {
  return Boolean(value && typeof (value as { query?: unknown }).query === "function" && typeof (value as { transaction?: unknown }).transaction === "function" && !("all" in (value as object)))
}

export function drizzle<TSchema extends Record<string, unknown>>(
  client: Executor | SqliteLikeClient,
  options: { schema?: TSchema } = {},
): DrizzleDatabase<TSchema> {
  const executor = isSqliteClient(client) ? sqliteExecutor(client) : (client as Executor)
  return new DrizzleDatabase<TSchema>(executor, (options.schema ?? {}) as TSchema)
}

export { isColumn, isSQL, toSQL }
