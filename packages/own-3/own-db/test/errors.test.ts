// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { DbError, classifyMysqlError, classifySqlState, errorCodeOf, isDbError, isRetryable } from "../src/index.ts"

describe("DbError", () => {
  test("defaults retryable from the category", () => {
    expect(new DbError({ code: "X", category: "connection", message: "down" }).retryable).toBe(true)
    expect(new DbError({ code: "X", category: "conflict", message: "deadlock" }).retryable).toBe(true)
    expect(new DbError({ code: "X", category: "syntax", message: "bad sql" }).retryable).toBe(false)
    expect(new DbError({ code: "X", category: "timeout", message: "slow" }).retryable).toBe(true)
  })

  test("from() preserves DbError instances and wraps other errors", () => {
    const original = new DbError({ code: "ORIGINAL", category: "auth", message: "nope" })
    expect(DbError.from(original)).toBe(original)
    const wrapped = DbError.from(new Error("boom"), { code: "WRAPPED", category: "internal" })
    expect(wrapped.code).toBe("WRAPPED")
    expect(wrapped.message).toBe("boom")
    expect(wrapped.cause).toBeInstanceOf(Error)
  })

  test("serialises without leaking the cause", () => {
    const error = new DbError({ code: "E", category: "constraint", message: "duplicate", detail: "users_email_key", hint: "use upsert" })
    const json = error.toJSON()
    expect(json.code).toBe("E")
    expect(json.detail).toBe("users_email_key")
    expect("cause" in json).toBe(false)
    expect(JSON.parse(JSON.stringify(error)).code).toBe("E")
  })

  test("helpers classify driver errors", () => {
    expect(isDbError(new DbError({ code: "E", category: "internal", message: "x" }))).toBe(true)
    expect(isDbError(new Error("x"))).toBe(false)
    expect(isRetryable({ code: "ECONNRESET" })).toBe(true)
    expect(isRetryable(new Error("socket hang up"))).toBe(true)
    expect(isRetryable(new Error("syntax error at or near"))).toBe(false)
    expect(errorCodeOf(new DbError({ code: "ABC", category: "internal", message: "x" }))).toBe("ABC")
  })

  test("SQLSTATE classification covers the common families", () => {
    expect(classifySqlState("23505")).toEqual({ category: "constraint", retryable: false })
    expect(classifySqlState("40001")).toEqual({ category: "conflict", retryable: true })
    expect(classifySqlState("40P01")).toEqual({ category: "conflict", retryable: true })
    expect(classifySqlState("08006")).toEqual({ category: "connection", retryable: true })
    expect(classifySqlState("28P01")).toEqual({ category: "auth", retryable: false })
    expect(classifySqlState("42601")).toEqual({ category: "syntax", retryable: false })
    expect(classifySqlState("57014")).toEqual({ category: "timeout", retryable: true })
    expect(classifySqlState("0A000")).toEqual({ category: "unsupported", retryable: false })
    expect(classifySqlState("99999")).toBeUndefined()
  })

  test("MySQL errno mapping wins over the SQLSTATE guess", () => {
    expect(classifyMysqlError(1213).category).toBe("conflict")
    expect(classifyMysqlError(1213).retryable).toBe(true)
    expect(classifyMysqlError(1062)).toEqual({ category: "constraint", retryable: false })
    expect(classifyMysqlError(9999, "40001")).toEqual({ category: "conflict", retryable: true })
    expect(classifyMysqlError(9999)).toEqual({ category: "internal", retryable: false })
  })
})
