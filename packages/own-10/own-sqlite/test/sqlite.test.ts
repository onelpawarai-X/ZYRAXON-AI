// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Database, SqlError, openDatabase, parse, tokenize } from '../src/index.ts'

const dirs: string[] = []
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
})

function tempPath(): string {
  const dir = mkdtempSync(join(tmpdir(), 'own-sqlite-'))
  dirs.push(dir)
  return join(dir, 'data.db')
}

function seed(): Database {
  const database = openDatabase()
  database.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL, age INTEGER, active BOOLEAN DEFAULT true);
    CREATE TABLE orders (id INTEGER PRIMARY KEY, user_id INTEGER, total REAL);
  `)
  database.exec(`
    INSERT INTO users (id, name, age) VALUES (1, 'Ada', 36), (2, 'Linus', 54), (3, 'Grace', 45);
    INSERT INTO orders (id, user_id, total) VALUES (1, 1, 20.5), (2, 1, 9.5), (3, 3, 100);
  `)
  return database
}

describe('tokenizer and parser', () => {
  test('tokenizes keywords, strings, numbers and params', () => {
    const tokens = tokenize("SELECT name FROM users WHERE age >= 30 AND name LIKE 'A%' LIMIT ?")
    expect(tokens.map((token) => token.type)).toContain('keyword')
    expect(tokens.some((token) => token.value === 'A%')).toBe(true)
    expect(tokens.some((token) => token.type === 'param')).toBe(true)
  })

  test('rejects unexpected characters and unterminated strings', () => {
    expect(() => tokenize('SELECT @')).toThrow(SqlError)
    expect(() => tokenize("SELECT 'abc")).toThrow('unterminated string')
  })

  test('parses statements into typed shapes', () => {
    const statement = parse('SELECT a, COUNT(*) AS n FROM t GROUP BY a ORDER BY n DESC LIMIT 5')
    expect(statement.kind).toBe('select')
    if (statement.kind !== 'select') return
    expect(statement.items).toHaveLength(2)
    expect(statement.groupBy).toHaveLength(1)
    expect(statement.orderBy[0]!.desc).toBe(true)
    expect(statement.limit).toBeDefined()
  })
})

describe('ddl and dml', () => {
  test('creates tables and inserts rows with defaults and coercion', () => {
    const database = seed()
    const rows = database.prepare('SELECT id, name, age, active FROM users ORDER BY id').all()
    expect(rows).toEqual([
      { id: 1, name: 'Ada', age: 36, active: true },
      { id: 2, name: 'Linus', age: 54, active: true },
      { id: 3, name: 'Grace', age: 45, active: true },
    ])
    const result = database.run("INSERT INTO users (id, name, age) VALUES (4, 'Alan', '41')")
    expect(result.changes).toBe(1)
    expect(database.prepare('SELECT age FROM users WHERE id = 4').get()).toEqual({ age: 41 })
  })

  test('enforces NOT NULL, UNIQUE and type checks', () => {
    const database = seed()
    expect(() => database.exec("INSERT INTO users (id, name) VALUES (5, NULL)")).toThrow('NOT NULL')
    expect(() => database.exec("INSERT INTO users (id, name) VALUES (1, 'Dup')")).toThrow('UNIQUE')
    expect(() => database.exec('INSERT INTO users (id) VALUES (9)')).toThrow('NOT NULL')
    expect(() => database.exec('INSERT INTO missing VALUES (1)')).toThrow('no such table')
  })

  test('updates and deletes rows', () => {
    const database = seed()
    expect(database.run("UPDATE users SET age = age + 1 WHERE name = 'Ada'").changes).toBe(1)
    expect(database.prepare('SELECT age FROM users WHERE name = ?').get(['Ada'])).toEqual({ age: 37 })
    expect(database.run('DELETE FROM users WHERE id = 2').changes).toBe(1)
    expect(database.prepare('SELECT COUNT(*) AS n FROM users').get()).toEqual({ n: 2 })
    expect(() => database.run("UPDATE users SET nope = 1")).toThrow('no such column')
  })

  test('drops tables with IF EXISTS semantics', () => {
    const database = seed()
    database.exec('DROP TABLE orders')
    expect(database.tablesInOrder.map((table) => table.name)).toEqual(['users'])
    expect(() => database.exec('DROP TABLE orders')).toThrow('no such table')
    database.exec('DROP TABLE IF EXISTS orders')
  })
})

describe('queries', () => {
  test('filters, orders, limits and offsets', () => {
    const database = seed()
    const result = database.run('SELECT name FROM users WHERE age > 40 ORDER BY age DESC LIMIT 1 OFFSET 1')
    expect(result.rows).toEqual([['Grace']])
    expect(result.columns).toEqual(['name'])
  })

  test('supports joins and aggregates', () => {
    const database = seed()
    const rows = database
      .prepare(
        `SELECT users.name AS name, COUNT(orders.id) AS orders, SUM(orders.total) AS total
         FROM users LEFT JOIN orders ON orders.user_id = users.id
         GROUP BY users.name ORDER BY total DESC`,
      )
      .all()
    expect(rows[0]).toEqual({ name: 'Grace', orders: 1, total: 100 })
    expect(rows.find((row) => row.name === 'Linus')).toEqual({ name: 'Linus', orders: 0, total: 0 })
    expect(rows).toHaveLength(3)
  })

  test('supports grouping, HAVING and distinct', () => {
    const database = seed()
    const grouped = database.prepare('SELECT active, COUNT(*) AS n FROM users GROUP BY active HAVING n > 2').all()
    expect(grouped).toEqual([{ active: true, n: 3 }])
    expect(database.prepare('SELECT DISTINCT active FROM users').all()).toEqual([{ active: true }])
  })

  test('evaluates expressions, functions and operators', () => {
    const database = seed()
    const row = database
      .prepare(
        `SELECT UPPER(name) AS up, LENGTH(name) AS len, age * 2 AS double, COALESCE(age, 0) AS coalesced,
                name || '!' AS bang, CASE WHEN age > 50 THEN 'senior' ELSE 'junior' END AS bucket
         FROM users WHERE name IN ('Ada', 'Linus') ORDER BY id LIMIT 1`,
      )
      .get()
    expect(row).toEqual({ up: 'ADA', len: 3, double: 72, coalesced: 36, bang: 'Ada!', bucket: 'junior' })
  })

  test('supports BETWEEN, IS NULL, LIKE and boolean logic', () => {
    const database = seed()
    expect(database.prepare('SELECT COUNT(*) AS n FROM users WHERE age BETWEEN 40 AND 50').get()).toEqual({ n: 1 })
    expect(database.prepare('SELECT COUNT(*) AS n FROM users WHERE name LIKE ?').get(['A%'])).toEqual({ n: 1 })
    expect(database.prepare('SELECT COUNT(*) AS n FROM users WHERE age IS NOT NULL').get()).toEqual({ n: 3 })
    expect(database.prepare("SELECT COUNT(*) AS n FROM users WHERE name = 'Ada' OR name = 'Grace'").get()).toEqual({ n: 2 })
  })

  test('uses indexes for equality lookups', () => {
    const database = seed()
    database.exec('CREATE INDEX idx_name ON users (name)')
    const before = database.metrics.indexLookups
    database.prepare('SELECT id FROM users WHERE name = ?').get(['Ada'])
    expect(database.metrics.indexLookups).toBeGreaterThan(before)
  })

  test('reports unknown columns and division by zero', () => {
    const database = seed()
    expect(() => database.prepare('SELECT missing FROM users').all()).toThrow('unknown column')
    expect(() => database.prepare('SELECT 1 / 0 AS x').all()).toThrow('division by zero')
  })

  test('supports scalar selects without FROM', () => {
    const database = seed()
    expect(database.run('SELECT 1 + 1 AS two').rows).toEqual([[2]])
  })
})

describe('transactions', () => {
  test('commits and rolls back', () => {
    const database = seed()
    database.exec('BEGIN')
    database.exec("INSERT INTO users (id, name) VALUES (10, 'Temp')")
    database.exec('ROLLBACK')
    expect(database.prepare('SELECT COUNT(*) AS n FROM users').get()).toEqual({ n: 3 })

    database.exec('BEGIN')
    database.exec("INSERT INTO users (id, name) VALUES (11, 'Kept')")
    database.exec('COMMIT')
    expect(database.prepare('SELECT COUNT(*) AS n FROM users').get()).toEqual({ n: 4 })
    expect(() => database.exec('COMMIT')).toThrow('no transaction open')
    database.exec('BEGIN')
    expect(() => database.exec('BEGIN')).toThrow('transaction already open')
  })
})

describe('persistence', () => {
  test('writes a page file and replays the WAL on open', () => {
    const path = tempPath()
    const database = openDatabase(path)
    database.exec('CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT)')
    database.exec("INSERT INTO notes (id, body) VALUES (1, 'first')")
    expect(existsSync(`${path}-wal`)).toBe(true)

    const reopened = openDatabase(path)
    expect(reopened.prepare('SELECT body FROM notes WHERE id = 1').get()).toEqual({ body: 'first' })
    expect(reopened.metrics.walRecords).toBeGreaterThan(0)

    reopened.close()
    expect(existsSync(`${path}-wal`)).toBe(false)
    const afterCheckpoint = openDatabase(path)
    expect(afterCheckpoint.prepare('SELECT COUNT(*) AS n FROM notes').get()).toEqual({ n: 1 })
  })

  test('detects a corrupt page file', () => {
    const path = tempPath()
    const database = openDatabase(path)
    database.exec('CREATE TABLE t (id INTEGER)')
    database.close()
    const bytes = readFileSync(path)
    bytes[40] = bytes[40]! ^ 0xff
    require('node:fs').writeFileSync(path, bytes)
    expect(() => openDatabase(path)).toThrow()
  })

  test('exports and loads snapshots', () => {
    const database = seed()
    const bytes = database.export()
    const restored = Database.load(bytes)
    expect(restored.prepare('SELECT COUNT(*) AS n FROM users').get()).toEqual({ n: 3 })
    expect(restored.prepare('SELECT name FROM users ORDER BY id LIMIT 1').get()).toEqual({ name: 'Ada' })
  })

  test('rejects foreign files', () => {
    const path = tempPath()
    require('node:fs').writeFileSync(path, 'NOT-A-DB-AT-ALL-PADDING-PADDING')
    expect(() => openDatabase(path)).toThrow('not a ZYRAXON SQL database')
  })

  test('tracks statement metrics', () => {
    const database = seed()
    database.prepare('SELECT COUNT(*) AS n FROM users').get()
    expect(database.metrics.inserts).toBe(2)
    expect(database.metrics.selects).toBeGreaterThan(0)
    database.run('DELETE FROM orders WHERE id = 1')
    expect(database.metrics.deletes).toBe(1)
  })
})
