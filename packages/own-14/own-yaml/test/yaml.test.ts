// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test";
import {
  YAML,
  YAMLParseError,
  dump,
  load,
  parse,
  parseAll,
  parseDocument,
  parseWithInfo,
  stringify,
  type YamlValue,
} from "../src/index";

const sample = `# application config
name: "ZYRAXON"
enabled: true
count: 42
ratio: 1.5
nothing: ~
base: &base
  host: localhost
  port: 8080
server:
  <<: *base
  port: 9090
list:
  - one
  - key: value
    other: 2
  - [a, b, {c: d}]
flow: {x: 1, y: [2, 3]}
literal: |
  line one
  line two
folded: >-
  hello
  world

  next
`;

describe("parse", () => {
  test("parses scalars, collections, anchors, merges and block scalars", () => {
    const value = parse<Record<string, unknown>>(sample);
    expect(value.name).toBe("ZYRAXON");
    expect(value.enabled).toBe(true);
    expect(value.count).toBe(42);
    expect(value.ratio).toBe(1.5);
    expect(value.nothing).toBeNull();
    expect(value.base).toEqual({ host: "localhost", port: 8080 });
    expect(value.server).toEqual({ host: "localhost", port: 9090 });
    expect(value.list).toEqual(["one", { key: "value", other: 2 }, ["a", "b", { c: "d" }]]);
    expect(value.flow).toEqual({ x: 1, y: [2, 3] });
    expect(value.literal).toBe("line one\nline two\n");
    expect(value.folded).toBe("hello world\nnext");
  });

  test("parses scalar types and quoting", () => {
    const value = parse<Record<string, unknown>>(
      [
        "null1: null",
        "null2: ~",
        "bool1: TRUE",
        "bool2: False",
        "hex: 0xff",
        "oct: 0o17",
        "bin: 0b101",
        "exp: 1.2e3",
        "inf: .inf",
        "nan: .nan",
        "single: 'it''s'",
        'double: "tab\\tnewline\\nunicode\\u00e9"',
        "quotedKey: 'a: b'",
      ].join("\n"),
    );
    expect(value.null1).toBeNull();
    expect(value.null2).toBeNull();
    expect(value.bool1).toBe(true);
    expect(value.bool2).toBe(false);
    expect(value.hex).toBe(255);
    expect(value.oct).toBe(15);
    expect(value.bin).toBe(5);
    expect(value.exp).toBe(1200);
    expect(value.inf).toBe(Infinity);
    expect(Number.isNaN(value.nan)).toBe(true);
    expect(value.single).toBe("it's");
    expect(value.double).toBe("tab\tnewline\nunicodeé");
    expect(value.quotedKey).toBe("a: b");
  });

  test("supports tags and nested block sequences", () => {
    const value = parse<Record<string, unknown>>(
      ["str: !!str 123", "int: !!int '7'", "seq: !!seq x", "nested:", "  - - a", "    - b", "  - c"].join("\n"),
    );
    expect(value.str).toBe("123");
    expect(value.int).toBe(7);
    expect(value.seq).toEqual(["x"]);
    expect(value.nested).toEqual([["a", "b"], "c"]);
  });

  test("parses multi-document streams", () => {
    const docs = parseAll<Record<string, number>>("---\na: 1\n---\nb: 2\n...\n");
    expect(docs).toEqual([{ a: 1 }, { b: 2 }]);
    expect(parse("")).toBeNull();
    expect(parse("# only a comment\n")).toBeNull();
  });

  test("reports errors with line and column", () => {
    try {
      parse("a: 1\n b: 2\n");
      throw new Error("expected failure");
    } catch (error) {
      expect(error).toBeInstanceOf(YAMLParseError);
      const yamlError = error as YAMLParseError;
      expect(yamlError.line).toBe(2);
    }
    expect(() => parse("a:\n\tb: 1\n")).toThrow(YAMLParseError);
    expect(() => parse("a: *missing\n")).toThrow(YAMLParseError);
    expect(() => parse("a: [1, 2\n")).toThrow(YAMLParseError);
    expect(() => parse("a: 1\na: 2\n", { uniqueKeys: true })).toThrow(YAMLParseError);
  });

  test("enforces depth, alias and length limits", () => {
    expect(() => parse("a:\n  b:\n    c: 1\n", { maxDepth: 2 })).toThrow(YAMLParseError);
    expect(() => parse("x".repeat(20), { maxLength: 10 })).toThrow(YAMLParseError);
    const aliases = ["a: &a 1", "b: *a", "c: *a", "d: *a"].join("\n");
    expect(() => parse(aliases, { maxAliases: 1 })).toThrow(YAMLParseError);
  });

  test("parseWithInfo and parseDocument", () => {
    const info = parseWithInfo(sample);
    expect(info.nodes).toBeGreaterThan(10);
    expect(info.aliases).toBe(1);
    expect(info.depth).toBeGreaterThan(1);
    expect(info.documents).toBe(1);
    const doc = parseDocument("a: 1\n");
    expect(doc.errors).toEqual([]);
    expect(doc.toJS()).toEqual({ a: 1 });
    expect(doc.toString()).toContain("a: 1");
    const broken = parseDocument("a: [1");
    expect(broken.errors).toHaveLength(1);
    expect(broken.toJS()).toBeNull();
  });

  test("aliases load/dump", () => {
    expect(load<YamlValue>("a: 1")).toEqual({ a: 1 });
    expect(dump({ a: 1 })).toBe("a: 1\n");
  });
});

describe("stringify", () => {
  test("round-trips nested structures", () => {
    const value: YamlValue = {
      name: "app",
      list: [1, 2, "three"],
      nested: { a: 1, b: { c: true } },
      items: [{ id: 1, name: "x" }, { id: 2 }],
      emptyObject: {},
      emptyArray: [],
      multiline: "line one\nline two",
    };
    const text = stringify(value);
    expect(parse<YamlValue>(text)).toEqual(value);
    expect(text).toContain("name: app");
    expect(text).toContain("c: true");
    expect(text).toContain("emptyObject: {}");
  });

  test("supports flow style, sorting, indentation and quoting", () => {
    const value = { b: 2, a: [1, 2], c: { d: "x y" } };
    const text = stringify(value, { flowLevel: 0, sortKeys: true });
    expect(text).toBe('{a: [1, 2], b: 2, c: {d: "x y"}}\n');
    expect(stringify({ a: "hello world" }, { forceQuotes: true, quote: "'" })).toBe("a: 'hello world'\n");
    expect(stringify({ a: { b: 1 } }, { indent: 4 })).toBe("a:\n    b: 1\n");
    expect(stringify(null)).toBe("null\n");
    expect(stringify({ a: null }, { nullStr: "~" })).toBe("a: ~\n");
  });

  test("rejects circular structures", () => {
    const value: Record<string, unknown> = {};
    value.self = value;
    expect(() => stringify(value)).toThrow(TypeError);
  });

  test("namespace exposes the public API", () => {
    expect(YAML.parse<YamlValue>("a: 1")).toEqual({ a: 1 });
    expect(YAML.stringify({ a: 1 })).toBe("a: 1\n");
    expect(YAML.load<YamlValue>("a: 1")).toEqual({ a: 1 });
    expect(YAML.dump({ a: 1 })).toBe("a: 1\n");
  });
});
