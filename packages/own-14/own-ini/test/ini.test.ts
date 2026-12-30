// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test";
import { IniError, IniParser, decode, encode, parse, parseStream, stringify } from "../src/index";

describe("parse", () => {
  test("parses root values, sections and nested sections", () => {
    const value = parse(`
; comment
name = ZYRAXON
port=8080
enabled = true
nothing = null
ratio = 1.5

[database]
host = localhost
[database.pool]
size = 10
`);
    expect(value).toEqual({
      name: "ZYRAXON",
      port: 8080,
      enabled: true,
      nothing: null,
      ratio: 1.5,
      database: { host: "localhost", pool: { size: 10 } },
    });
  });

  test("supports quoted values, arrays and duplicate handling", () => {
    const value = parse('title = "a;b=c"\nlist = 1\nlist = 2\nlist = 3\n', { inlineComments: true });
    expect(value.title).toBe("a;b=c");
    expect(value.list).toEqual([1, 2, 3]);
    const first = parse("x = 1\nx = 2\n", { lastWins: false });
    expect(first.x).toBe(1);
  });

  test("strips inline comments only when enabled", () => {
    expect(parse("a = value ; note\n").a).toBe("value ; note");
    expect(parse("a = value ; note\n", { inlineComments: true }).a).toBe("value");
  });

  test("rejects prototype pollution", () => {
    const value = parse("__proto__ = polluted\nconstructor = 1\n");
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(value, "__proto__")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(value, "constructor")).toBe(false);
    const unsafe = parse("__proto__ = x\n", { allowUnsafe: true });
    expect(Object.prototype.hasOwnProperty.call(unsafe, "__proto__")).toBe(true);
  });

  test("reports malformed lines", () => {
    expect(() => parse("novalue\n")).toThrow(IniError);
    expect(() => parse("[]\n")).toThrow(IniError);
    expect(() => parse("= 1\n")).toThrow(IniError);
    expect(() => parse("a=1\n".repeat(3), { maxLines: 2 })).toThrow(IniError);
  });
});

describe("encode", () => {
  test("round-trips values and sections", () => {
    const source = { name: "ZYRAXON", port: 8080, database: { host: "localhost", pool: { size: 10 } } };
    const text = encode(source);
    expect(text).toContain("name=ZYRAXON\n");
    expect(text).toContain("[database]\n");
    expect(text).toContain("[database.pool]\n");
    expect(parse(text)).toEqual(source);
  });

  test("supports whitespace, alignment, sorting and trailing newline control", () => {
    const text = encode({ a: 1, longer: "x", s: { z: 1, y: 2 } }, { whitespace: true, align: true, sort: true, trailingNewline: false });
    expect(text).toBe("a      = 1\nlonger = x\n[s]\ny = 2\nz = 1");
  });

  test("quotes values that would otherwise break parsing", () => {
    const value = { a: "hello world", b: "[x]", c: "", d: "line\nbreak" };
    const text = encode(value);
    expect(parse(text)).toEqual(value);
  });
});

describe("streaming", () => {
  test("IniParser handles split chunks", () => {
    const parser = new IniParser();
    parser.write("[a]\nkey=1\n");
    parser.write("key2=2\n[b");
    parser.write("]\nc=3");
    const value = parser.end();
    expect(value).toEqual({ a: { key: 1, key2: 2 }, b: { c: 3 } });
    expect(parser.metrics.sections).toBe(2);
    expect(parser.metrics.keys).toBe(3);
  });

  test("parseStream consumes byte chunks", async () => {
    async function* chunks() {
      const bytes = new TextEncoder().encode("x=1\n[s]\ny=two\n");
      yield bytes.slice(0, 3);
      yield bytes.slice(3, 8);
      yield bytes.slice(8);
    }
    expect(await parseStream(chunks())).toEqual({ x: 1, s: { y: "two" } });
  });

  test("aliases decode and stringify", () => {
    expect(decode("a=1")).toEqual({ a: 1 });
    expect(stringify({ a: 1 })).toBe("a=1\n");
  });
});
