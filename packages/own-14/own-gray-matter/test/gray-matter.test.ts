// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import matter, {
  MatterError,
  clearCache,
  engines,
  matter as matterNamed,
  parseToml,
  read,
  stringify,
  stringifyToml,
  test as testFrontMatter,
} from "../src/index";

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe("yaml front matter", () => {
  test("extracts data and content", () => {
    const file = matter("---\ntitle: Hello\ntags:\n  - a\n  - b\ncount: 2\n---\n# Body\ntext\n");
    expect(file.data).toEqual({ title: "Hello", tags: ["a", "b"], count: 2 });
    expect(file.content).toBe("# Body\ntext\n");
    expect(file.matter).toContain("title: Hello");
    expect(file.language).toBe("yaml");
    expect(file.orig).toContain("title: Hello");
    expect(file.empty).toBe(file.matter);
  });

  test("handles empty front matter and no front matter", () => {
    const empty = matter("---\n---\nbody");
    expect(empty.data).toEqual({});
    expect(empty.content).toBe("body");
    const none = matter("just text");
    expect(none.data).toEqual({});
    expect(none.content).toBe("just text");
    expect(none.language).toBe("");
    expect(none.empty).toBe("");
  });

  test("handles BOM and custom delimiters", () => {
    expect(matter("\ufeff---\na: 1\n---\nbody").data).toEqual({ a: 1 });
    const file = matter("+++\na = 1\n+++\nbody", { delims: "+++", language: "toml" });
    expect(file.data).toEqual({ a: 1 });
    expect(file.content).toBe("body");
  });

  test("extracts excerpts", () => {
    const file = matter("---\na: 1\n---\nintro\n---\nrest", { excerpt: true });
    expect(file.excerpt).toBe("intro");
    expect(file.content).toBe("rest");
    const custom = matter("---\na: 1\n---\nintro\n<!--more-->\nrest", { excerpt: true, excerpt_separator: "<!--more-->" });
    expect(custom.excerpt).toBe("intro");
    const fn = matter("---\na: 1\n---\nintro", { excerpt: (file) => file.content.slice(0, 3) });
    expect(fn.excerpt).toBe("int");
  });

  test("does not pollute Object.prototype", () => {
    const file = matter("---\n__proto__:\n  polluted: true\nconstructor: 1\n---\nbody");
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(file.data, "__proto__")).toBe(false);
  });

  test("throws for unclosed or unknown front matter", () => {
    expect(() => matter("---\na: 1\nbody")).toThrow(MatterError);
    expect(() => matter("---\na: 1\n---\nbody", { language: "javascript" })).toThrow(MatterError);
    expect(() => matter("---\na: 1\n---\nbody", { strict: true, language: "javascript" })).toThrow(MatterError);
  });
});

describe("json and toml front matter", () => {
  test("parses JSON", () => {
    const file = matter('---\n{"a":1,"b":[true,null]}\n---\nbody', { language: "json" });
    expect(file.data).toEqual({ a: 1, b: [true, null] });
  });

  test("parses TOML sections, arrays, inline tables and strings", () => {
    const toml = [
      'title = "TOML"',
      "count = 3",
      "enabled = true",
      "list = [1, 2, 3]",
      'inline = { a = 1, b = "x" }',
      "[database]",
      'host = "localhost"',
      "[database.pool]",
      "size = 10",
    ].join("\n");
    expect(parseToml(toml)).toEqual({
      title: "TOML",
      count: 3,
      enabled: true,
      list: [1, 2, 3],
      inline: { a: 1, b: "x" },
      database: { host: "localhost", pool: { size: 10 } },
    });
    const file = matter(`+++\n${toml}\n+++\nbody`, { delims: "+++", language: "toml" });
    expect(file.data.database).toEqual({ host: "localhost", pool: { size: 10 } });
  });

  test("serialises TOML", () => {
    const text = stringifyToml({ title: "x", nested: { a: 1 }, list: [1, 2] });
    expect(text).toContain('title = "x"');
    expect(text).toContain("[nested]");
    expect(parseToml(text)).toEqual({ title: "x", list: [1, 2], nested: { a: 1 } });
  });
});

describe("stringify and read", () => {
  test("round-trips YAML, JSON and TOML documents", () => {
    const yamlText = stringify("# body\n", { title: "Hello", count: 2 });
    expect(yamlText).toBe("---\ntitle: Hello\ncount: 2\n---\n# body\n");
    expect(matter(yamlText).data).toEqual({ title: "Hello", count: 2 });

    const jsonText = stringify("body", { a: 1 }, { language: "json" });
    expect(matter(jsonText, { language: "json" }).data).toEqual({ a: 1 });

    const tomlText = stringify("body", { a: 1 }, { language: "toml", delims: "+++" });
    expect(matter(tomlText, { language: "toml", delims: "+++" }).data).toEqual({ a: 1 });
  });

  test("MatterFile.stringify uses the file's data", () => {
    const file = matter("---\na: 1\n---\nbody");
    const text = file.stringify({ a: 2 });
    expect(text).toBe("---\na: 2\n---\nbody");
    expect(matter(text).data).toEqual({ a: 2 });
  });

  test("reads real files and tests delimiters", () => {
    const dir = mkdtempSync(join(tmpdir(), "own-matter-"));
    dirs.push(dir);
    const path = join(dir, "post.md");
    writeFileSync(path, "---\ntitle: File\n---\ncontent");
    const file = read(path);
    expect(file.data.title).toBe("File");
    expect(file.content).toBe("content");
    expect(testFrontMatter("---\na: 1\n---\n")).toBe(true);
    expect(testFrontMatter("text")).toBe(false);
    clearCache();
  });

  test("engines are exposed and default export works", () => {
    expect(engines.yaml("a: 1")).toEqual({ a: 1 });
    expect(engines.json('{"a":1}')).toEqual({ a: 1 });
    expect(matterNamed).toBe(matter);
    expect(typeof stringify).toBe("function");
  });
});
