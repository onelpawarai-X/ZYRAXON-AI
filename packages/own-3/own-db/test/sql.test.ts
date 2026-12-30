// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import {
  buildInClause,
  countPlaceholders,
  escapeLike,
  formatPlaceholders,
  namedToPositional,
  normalizeParam,
  quoteIdent,
  quoteLiteral,
  quoteQualifiedIdent,
  rowsToObjects,
  splitStatements,
} from "../src/index.ts"

describe("splitStatements", () => {
  test("splits on semicolons outside literals and comments", () => {
    const script = `
      CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT);
      INSERT INTO users (name) VALUES ('a;b');
      -- a comment; with a semicolon
      UPDATE users SET name = 'it''s' WHERE id = 1;
    `
    const statements = splitStatements(script)
    expect(statements).toHaveLength(3)
    expect(statements[0]).toContain("CREATE TABLE")
    expect(statements[1]).toContain("'a;b'")
    expect(statements[2]).toContain("'it''s'")
  })

  test("handles dollar-quoted bodies and nested block comments", () => {
    const script = `CREATE FUNCTION f() RETURNS void AS $body$ BEGIN PERFORM 1; END $body$ LANGUAGE plpgsql;
/* outer /* inner; */ still comment; */
SELECT 1;`
    const statements = splitStatements(script)
    expect(statements).toHaveLength(2)
    expect(statements[0]).toContain("$body$")
    expect(statements[1]).toBe("SELECT 1")
  })

  test("keeps backtick identifiers intact and ignores trailing semicolons", () => {
    expect(splitStatements("SELECT `a;b` FROM t;;;")).toEqual(["SELECT `a;b` FROM t"])
    expect(splitStatements("   ")).toEqual([])
  })
})

describe("placeholders", () => {
  test("rewrites ? to $n for postgres but not inside strings", () => {
    expect(formatPlaceholders("SELECT * FROM t WHERE a = ? AND b = '?' AND c = ?", "postgres")).toBe(
      "SELECT * FROM t WHERE a = $1 AND b = '?' AND c = $2",
    )
  })

  test("leaves mysql and sqlite placeholders untouched", () => {
    expect(formatPlaceholders("SELECT ?", "mysql")).toBe("SELECT ?")
    expect(formatPlaceholders("SELECT ?", "sqlite")).toBe("SELECT ?")
  })

  test("supports a custom start index", () => {
    expect(formatPlaceholders("a = ? AND b = ?", "duckdb", 4)).toBe("a = $4 AND b = $5")
  })

  test("converts named parameters and deduplicates values", () => {
    const { text, values } = namedToPositional("SELECT * FROM t WHERE a = :a AND b = :b AND c = ':a'", { a: 1, b: 2 })
    expect(text).toBe("SELECT * FROM t WHERE a = ? AND b = ? AND c = ':a'")
    expect(values).toEqual([1, 2])
  })

  test("throws on missing named parameters", () => {
    expect(() => namedToPositional("SELECT :missing", {})).toThrow(/missing named parameter/)
  })

  test("counts placeholders", () => {
    expect(countPlaceholders("SELECT ?, '?', ? -- ?")).toBe(2)
    expect(countPlaceholders("a = $1 AND b = $3")).toBe(3)
  })
})

describe("identifiers and literals", () => {
  test("quotes per dialect and escapes embedded quotes", () => {
    expect(quoteIdent("weird\"name", "postgres")).toBe('"weird""name"')
    expect(quoteIdent("weird`name", "mysql")).toBe("`weird``name`")
    expect(quoteQualifiedIdent("public.users", "postgres")).toBe('"public"."users"')
    expect(quoteQualifiedIdent("t.*", "postgres")).toBe('"t".*')
    expect(quoteLiteral("it's")).toBe("'it''s'")
  })
})

describe("values", () => {
  test("normalises parameters per dialect", () => {
    expect(normalizeParam(true, "sqlite")).toBe(1)
    expect(normalizeParam(true, "postgres")).toBe(true)
    expect(normalizeParam(undefined, "postgres")).toBeNull()
    expect(normalizeParam({ a: 1 }, "postgres")).toBe('{"a":1}')
    expect(normalizeParam(new Date("2026-01-02T03:04:05.000Z"), "postgres")).toBe("2026-01-02T03:04:05.000Z")
    expect(normalizeParam(new Date("2026-01-02T03:04:05.000Z"), "sqlite")).toBe("2026-01-02 03:04:05.000")
    expect(normalizeParam(10n, "mysql")).toBe("10")
  })

  test("maps rows to objects", () => {
    const rows = rowsToObjects([{ name: "id" }, { name: "email" }], [[1, "a@b.c"], [2, null]])
    expect(rows).toEqual([
      { id: 1, email: "a@b.c" },
      { id: 2, email: null },
    ])
  })

  test("builds IN clauses and escapes LIKE patterns", () => {
    expect(buildInClause(3, "postgres", 2)).toBe("($2, $3, $4)")
    expect(buildInClause(2, "mysql")).toBe("(?, ?)")
    expect(escapeLike("50%_off\\")).toBe("50\\%\\_off\\\\")
  })
})
