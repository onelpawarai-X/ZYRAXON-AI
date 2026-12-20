import { describe, expect, test } from "bun:test";
import {
  PartialJSONParser,
  PartialJSONSyntaxError,
  completePartialJson,
  parse,
  parseStream,
  parseWithInfo,
} from "../src/index";

describe("parse partial documents", () => {
  test("returns complete values unchanged", () => {
    expect(parse('{"a":1,"b":[true,null,"x"]}')).toEqual({ a: 1, b: [true, null, "x"] });
  });

  test("repairs truncated objects and arrays", () => {
    expect(parse('{"a":1,"b":')).toEqual({ a: 1 });
    expect(parse('{"a":1,"b":2')).toEqual({ a: 1, b: 2 });
    expect(parse("[1,2,3")).toEqual([1, 2, 3]);
    expect(parse('{"a":{"b":[1,2')).toEqual({ a: { b: [1, 2] } });
  });

  test("returns truncated strings", () => {
    expect(parse('{"text":"hello wor')).toEqual({ text: "hello wor" });
    expect(parse('"abc\\u00')).toBe("abc");
    expect(parse('{"a":"line\\n')).toEqual({ a: "line\n" });
  });

  test("handles trailing commas and comments", () => {
    expect(parse('{"a":1,}')).toEqual({ a: 1 });
    expect(parse("[1,2,]")).toEqual([1, 2]);
    expect(parse('{/* c */"a":1,// x\n"b":2}', { allowComments: true })).toEqual({ a: 1, b: 2 });
    expect(parse("{a:1}", { allowUnquotedKeys: true })).toEqual({ a: 1 });
  });

  test("does not treat truncated literals as values", () => {
    expect(parse('{"a":tru')).toEqual({});
    expect(parse('{"a":true')).toEqual({ a: true });
    expect(parse('{"a":false,"b":nul')).toEqual({ a: false });
  });

  test("reports diagnostics", () => {
    const info = parseWithInfo('{"a":[1,2');
    expect(info.complete).toBe(false);
    expect(info.value).toEqual({ a: [1, 2] });
    expect(info.nodes).toBeGreaterThan(2);
    expect(info.depth).toBe(3);
    expect(info.consumed).toBeGreaterThan(0);
    const broken = parseWithInfo("{oops}");
    expect(broken.complete).toBe(false);
    expect(broken.error?.message).toContain("quoted object key");
    expect(broken.error?.line).toBe(1);
  });

  test("strict mode throws on incomplete input", () => {
    expect(() => parse('{"a":1', { allowPartial: false })).toThrow(PartialJSONSyntaxError);
    expect(parse('{"a":1}', { allowPartial: false })).toEqual({ a: 1 });
  });

  test("enforces depth and length limits", () => {
    expect(parse("[[[[1", { maxDepth: 2 })).toEqual([[]]);
    expect(() => parse("x".repeat(10), { maxLength: 5 })).toThrow(PartialJSONSyntaxError);
  });
});

describe("completion", () => {
  test("turns partial input into valid JSON", () => {
    expect(JSON.parse(completePartialJson('{"a":[1,2'))).toEqual({ a: [1, 2] });
    expect(completePartialJson("")).toBe("null");
  });
});

describe("streaming", () => {
  test("PartialJSONParser yields growing values", () => {
    const parser = new PartialJSONParser();
    expect(parser.write('{"a":')).toEqual({});
    expect(parser.write("1,")).toEqual({ a: 1 });
    expect(parser.write('"b":"x')).toEqual({ a: 1, b: "x" });
    expect(parser.complete).toBe(false);
    parser.write('"}');
    expect(parser.end()).toEqual({ a: 1, b: "x" });
    expect(parser.complete).toBe(true);
  });

  test("parseStream yields one value per chunk", async () => {
    async function* chunks() {
      yield '{"items":[';
      yield "1,";
      yield "2]";
      yield "}";
    }
    const values = [];
    for await (const value of parseStream<{ items?: number[] }>(chunks())) values.push(value);
    expect(values.at(-1)).toEqual({ items: [1, 2] });
    expect(values.length).toBe(4);
  });
});
