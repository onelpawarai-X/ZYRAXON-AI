// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import mime, { Mime, defineType, getAllExtensions, getExtension, getType, mimeDb, types } from "../src/index.ts"

describe("built-in database", () => {
  test("maps extensions to types", () => {
    expect(getType("index.html")).toBe("text/html")
    expect(getType("styles.CSS")).toBe("text/css")
    expect(getType("app.js")).toBe("text/javascript")
    expect(getType("photo.jpeg")).toBe("image/jpeg")
    expect(getType("archive.tar.gz")).toBe("application/gzip")
    expect(getType("json")).toBe("application/json")
  })

  test("strips query strings and directories", () => {
    expect(getType("/assets/app.min.js?v=2")).toBe("text/javascript")
    expect(getType("C:\\temp\\file.png")).toBe("image/png")
  })

  test("maps types back to extensions", () => {
    expect(getExtension("text/html")).toBe("html")
    expect(getExtension("image/jpeg")).toBe("jpeg")
    expect(getExtension("text/html; charset=utf-8")).toBe("html")
    expect(getAllExtensions("image/jpeg")).toEqual(["jpeg", "jpg", "jpe"])
  })

  test("returns null for unknown inputs", () => {
    expect(getType("file.unknownext")).toBeNull()
    expect(getType("")).toBeNull()
    expect(getExtension("application/x-unknown")).toBeNull()
    expect(getAllExtensions("application/x-unknown")).toBeNull()
  })

  test("exposes the raw tables", () => {
    expect(mimeDb["text/html"]).toContain("html")
    expect(types["png"]).toBe("image/png")
    expect(mime.getAllTypes().length).toBeGreaterThan(100)
  })
})

describe("custom instances", () => {
  test("define adds and force overrides", () => {
    const custom = new Mime()
    custom.define({ "application/x-foo": ["foo", "bar"] })
    expect(custom.getType("x.foo")).toBe("application/x-foo")
    expect(custom.getExtension("application/x-foo")).toBe("foo")
    custom.define({ "application/x-baz": ["foo"] })
    expect(custom.getType("x.foo")).toBe("application/x-foo")
    custom.define({ "application/x-baz": ["foo"] }, true)
    expect(custom.getType("x.foo")).toBe("application/x-baz")
  })

  test("accepts a fallback resolver", () => {
    const custom = new Mime({}, (extension) => (extension === "zzz" ? "application/x-zzz" : null))
    expect(custom.getType("file.zzz")).toBe("application/x-zzz")
    expect(custom.getType("file.other")).toBeNull()
  })

  test("defineType mutates the shared instance", () => {
    defineType("application/x-zyraxon", "zrx")
    expect(getType("model.zrx")).toBe("application/x-zyraxon")
    expect(getExtension("application/x-zyraxon")).toBe("zrx")
  })

  test("instance tables are independent", () => {
    const a = new Mime()
    const b = new Mime()
    a.define({ "application/x-only-a": "onlya" })
    expect(a.getType("x.onlya")).toBe("application/x-only-a")
    expect(b.getType("x.onlya")).toBeNull()
  })
})

describe("default export", () => {
  test("exposes the functional API", () => {
    expect(mime.getType("a.webp")).toBe("image/webp")
    expect(mime.getExtension("image/webp")).toBe("webp")
    expect(mime.default).toBeInstanceOf(Mime)
  })
})
