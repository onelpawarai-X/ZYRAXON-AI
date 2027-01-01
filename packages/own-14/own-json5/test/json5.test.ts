// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test";
import { JSON5, JSON5SyntaxError, parse, stringify } from "../src/index";

describe("parse", () => {
  test("parses the JSON5 feature set", () => {
    const value = parse(`{
      // line comment
      unquoted: 'single quoted',
      "double": "text",
      trailing: [1, 2, 3,],
      /* block */ hex: 0xdecaf,
      negative: -1.5,
      leading: .5,
      trailingDot: 5.,
      exponent: 6.02e+23,
      infinity: Infinity,
      negativeInfinity: -Infinity,
      notANumber: NaN,
      nested: { a: { b: true }, },
      $valid_$key: null,
    }`);
    expect(value).toEqual({
      unquoted: "single quoted",
      double: "text",
      trailing: [1, 2, 3],
      hex: 0xdecaf,
      negative: -1.5,
      leading: 0.5,
      trailingDot: 5,
      exponent: 6.02e23,
      infinity: Infinity,
      negativeInfinity: -Infinity,
      notANumber: NaN,
      nested: { a: { b: true } },
      $valid_$key: null,
    });
  });

  test("parses escapes and line continuations", () => {
    const value = parse(String.raw`{
      a: "tab\tnewline\nquote\"",
      b: 'it\'s',
      c: "\x41\u0042\u{1F600}",
      d: "continued\
line",
      e: "\v\0",
    }`) as Record<string, string>;
    expect(value.a).toBe('tab\tnewline\nquote"');
    expect(value.b).toBe("it's");
    expect(value.c).toBe("AB😀");
    expect(value.d).toBe("continuedline");
    expect(value.e).toBe("\v\0");
  });

  test("supports reviver", () => {
    const value = parse("{a:1,b:{c:2}}", {
      reviver(key, child) {
        return typeof child === "number" ? child * 10 : child;
      },
    });
    expect(value).toEqual({ a: 10, b: { c: 20 } });
  });

  test("reports line and column errors", () => {
    try {
      parse("{\n  a: 1,\n  b: @\n}");
      throw new Error("expected failure");
    } catch (error) {
      expect(error).toBeInstanceOf(JSON5SyntaxError);
      const syntax = error as JSON5SyntaxError;
      expect(syntax.lineNumber).toBe(3);
      expect(syntax.columnNumber).toBe(6);
    }
    expect(() => parse("{a:1} trailing")).toThrow(JSON5SyntaxError);
    expect(() => parse("{a:1", { maxDepth: 1 })).toThrow(JSON5SyntaxError);
    expect(() => parse("x".repeat(5), { maxLength: 4 })).toThrow(JSON5SyntaxError);
  });

  test("does not pollute Object.prototype", () => {
    const value = parse("{__proto__: {polluted: true}, constructor: 1}") as Record<string, unknown>;
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(value, "__proto__")).toBe(true);
  });
});

describe("stringify", () => {
  test("round-trips values and emits JSON5 syntax", () => {
    const source = { unquoted: "text", "needs-quote": "it's", nested: [1, true, null, NaN, Infinity], empty: {} };
    const text = stringify(source, { space: 2 })!;
    expect(text).toContain("unquoted: ");
    expect(text).toContain("'needs-quote': 'it\\'s'");
    expect(text).toContain("NaN");
    expect(text).toContain("Infinity");
    const back = parse(text);
    expect(back).toEqual(source);
  });

  test("honours double quotes, quoted keys and string spacing", () => {
    expect(stringify({ a: "x" }, { doubleQuotes: true, quoteKeys: true })).toBe('{"a": "x"}');
    expect(stringify({ a: [1, 2] }, "\t")).toBe("{\n\ta: [\n\t\t1,\n\t\t2\n\t]\n}");
  });

  test("drops undefined/function values and throws on cycles", () => {
    expect(stringify({ a: undefined, b: () => 1, c: 1 })).toBe("{c: 1}");
    expect(stringify([undefined, () => 1])).toBe("[null,null]");
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(() => stringify(cyclic)).toThrow(TypeError);
  });

  test("JSON5 namespace and default export", () => {
    expect(JSON5.parse("{a:1}")).toEqual({ a: 1 });
    expect(JSON5.stringify({ a: 1 })).toBe("{a: 1}");
    expect(JSON5.SyntaxError).toBe(JSON5SyntaxError);
  });
});
