// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import mimeTypes, {
  charset,
  compressible,
  contentDisposition,
  contentType,
  db,
  extension,
  extensions,
  lookup,
  lookupOrFail,
  types,
} from "../src/index.ts"

describe("lookup", () => {
  test("resolves paths and extensions", () => {
    expect(lookup("index.html")).toBe("text/html")
    expect(lookup("photo.JPG")).toBe("image/jpeg")
    expect(lookup("archive.tar.gz")).toBe("application/gzip")
    expect(lookup("json")).toBe("application/json")
    expect(lookup("/tmp/app.min.css?v=1")).toBe("text/css")
  })

  test("returns false for unknown input", () => {
    expect(lookup("file.unknown-ext")).toBe(false)
    expect(lookup("")).toBe(false)
    expect(() => lookupOrFail("file.unknown-ext")).toThrow(TypeError)
    expect(lookupOrFail("file.html")).toBe("text/html")
  })

  test("exposes the database tables", () => {
    expect(types["html"]).toBe("text/html")
    expect(extensions["image/jpeg"]).toEqual(["jpeg", "jpg", "jpe"])
    expect(db["text/html"]?.compressible).toBe(true)
    expect(db["text/html"]?.charset).toBe("UTF-8")
  })
})

describe("type metadata", () => {
  test("extension lookup", () => {
    expect(extension("text/html")).toBe("html")
    expect(extension("image/jpeg")).toBe("jpeg")
    expect(extension("text/html; charset=utf-8")).toBe("html")
    expect(extension("application/x-unknown")).toBe(false)
  })

  test("charsets", () => {
    expect(charset("text/plain")).toBe("UTF-8")
    expect(charset("application/json")).toBe("UTF-8")
    expect(charset("application/ld+json")).toBe("UTF-8")
    expect(charset("image/svg+xml")).toBe("UTF-8")
    expect(charset("image/png")).toBe(false)
    expect(charset("application/x-unknown")).toBe(false)
  })

  test("compressibility", () => {
    expect(compressible("text/css")).toBe(true)
    expect(compressible("application/json")).toBe(true)
    expect(compressible("font/woff2")).toBe(true)
    expect(compressible("image/svg+xml")).toBe(true)
    expect(compressible("image/png")).toBe(false)
    expect(compressible("application/pdf")).toBe(false)
  })

  test("content type headers", () => {
    expect(contentType("index.html")).toBe("text/html; charset=utf-8")
    expect(contentType("photo.png")).toBe("image/png")
    expect(contentType("unknown.xyz")).toBe(false)
  })
})

describe("content disposition", () => {
  test("defaults to attachment with a quoted filename", () => {
    expect(contentDisposition("report.pdf")).toBe('attachment; filename="report.pdf"')
  })

  test("supports inline and fallback overrides", () => {
    expect(contentDisposition("report.pdf", { type: "inline" })).toBe('inline; filename="report.pdf"')
    expect(contentDisposition("report.pdf", { fallback: "report" })).toBe('attachment; filename="report"')
    expect(contentDisposition("report.pdf", { fallback: false })).toBe("attachment")
  })

  test("adds an RFC 5987 encoded filename for non-ASCII names", () => {
    const header = contentDisposition("résumé.pdf")
    expect(header).toContain('filename="résumé.pdf"')
    expect(header).toContain("filename*=UTF-8''r%C3%A9sum%C3%A9.pdf")
  })

  test("escapes quotes and strips directories", () => {
    expect(contentDisposition('we"ird.txt')).toBe('attachment; filename="we\\"ird.txt"')
    expect(contentDisposition("/tmp/path/file.txt")).toBe('attachment; filename="file.txt"')
    expect(contentDisposition(undefined)).toBe("attachment")
    expect(() => contentDisposition("x", { type: "bogus" as never })).toThrow(TypeError)
  })
})

describe("default export", () => {
  test("bundles the API", () => {
    expect(mimeTypes.lookup("a.png")).toBe("image/png")
    expect(mimeTypes.contentType("a.json")).toBe("application/json; charset=utf-8")
  })
})
