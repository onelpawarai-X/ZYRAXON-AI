// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test";
import {
  PartialJSONParser,
  PartialJSONSyntaxError,
  completePartialJson,
  parse,
  parseStream,
  parseWithInfo,
  type PartialJSONOptions,
} from "../src/index";

// bun's matcher types cannot narrow an `unknown` subject, so the parsed
// document is asserted through an explicit JSON-shaped alias.
type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

const parseJson = (text: string, options?: PartialJSONOptions) => parse<Json>(text, options);

describe("parse partial documents", () => {
  test("returns complete values unchanged", () => {
    expect(parseJson('{"a":1,"b":[true,null,"x"]}')).toEqual({ a: 1, b: [true, null, "x"] });
  });

  test("repairs truncated objects and arrays", () => {
    expect(parseJson('{"a":1,"b":')).toEqual({ a: 1 });
    expect(parseJson('{"a":1,"b":2')).toEqual({ a: 1, b: 2 });
    expect(parseJson("[1,2,3")).toEqual([1, 2, 3]);
    expect(parseJson('{"a":{"b":[1,2')).toEqual({ a: { b: [1, 2] } });
  });

  test("returns truncated strings", () => {
    expect(parseJson('{"text":"hello wor')).toEqual({ text: "hello wor" });
    expect(parseJson('"abc\\u00')).toBe("abc");
    expect(parseJson('{"a":"line\\n')).toEqual({ a: "line\n" });
  });

  test("handles trailing commas and comments", () => {
    expect(parseJson('{"a":1,}')).toEqual({ a: 1 });
    expect(parseJson("[1,2,]")).toEqual([1, 2]);
    expect(parseJson('{/* c */"a":1,// x\n"b":2}', { allowComments: true })).toEqual({ a: 1, b: 2 });
    expect(parseJson("{a:1}", { allowUnquotedKeys: true })).toEqual({ a: 1 });
  });

  test("does not treat truncated literals as values", () => {
    expect(parseJson('{"a":tru')).toEqual({});
    expect(parseJson('{"a":true')).toEqual({ a: true });
    expect(parseJson('{"a":false,"b":nul')).toEqual({ a: false });
  });

  test("reports diagnostics", () => {
    const info = parseWithInfo<Json>('{"a":[1,2');
    expect(info.complete).toBe(false);
    expect(info.value).toEqual({ a: [1, 2] });
    expect(info.nodes).toBeGreaterThan(2);
    expect(info.depth).toBe(3);
    expect(info.consumed).toBeGreaterThan(0);
    const broken = parseWithInfo<Json>("{oops}");
    expect(broken.complete).toBe(false);
    expect(broken.error?.message).toContain("quoted object key");
    expect(broken.error?.line).toBe(1);
  });

  test("strict mode throws on incomplete input", () => {
    expect(() => parseJson('{"a":1', { allowPartial: false })).toThrow(PartialJSONSyntaxError);
    expect(parseJson('{"a":1}', { allowPartial: false })).toEqual({ a: 1 });
  });

  test("enforces depth and length limits", () => {
    expect(parseJson("[[[[1", { maxDepth: 2 })).toEqual([[]]);
    expect(() => parseJson("x".repeat(10), { maxLength: 5 })).toThrow(PartialJSONSyntaxError);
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
