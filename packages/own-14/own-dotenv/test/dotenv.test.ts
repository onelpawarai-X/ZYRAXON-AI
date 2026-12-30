// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DotenvError,
  config,
  configDotenv,
  expandValue,
  findEnvFile,
  parse,
  populate,
  redact,
  references,
} from "../src/index";

const dirs: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "own-dotenv-"));
  dirs.push(dir);
  return dir;
}
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe("parse", () => {
  test("parses common forms", () => {
    const value = parse(
      [
        "# comment",
        "PLAIN=value",
        "export EXPORTED=yes",
        "EMPTY=",
        "SINGLE='a # b'",
        'DOUBLE="line\\nbreak"',
        "INLINE=hello # comment",
        "COLON: colon-value",
      ].join("\n"),
    );
    expect(value).toEqual({
      PLAIN: "value",
      EXPORTED: "yes",
      EMPTY: "",
      SINGLE: "a # b",
      DOUBLE: "line\nbreak",
      INLINE: "hello",
      COLON: "colon-value",
    });
  });

  test("parses multiline quoted values", () => {
    const value = parse('KEY="first\nsecond\nthird"\nNEXT=1');
    expect(value.KEY).toBe("first\nsecond\nthird");
    expect(value.NEXT).toBe("1");
  });

  test("expands references and defaults", () => {
    const value = parse("A=one\nB=${A}-two\nC=${MISSING:-fallback}\nD=${A}${B}", {
      processEnv: { A: "outer" },
    });
    expect(value.A).toBe("one");
    expect(value.B).toBe("one-two");
    expect(value.C).toBe("fallback");
    expect(value.D).toBe("oneone-two");
    expect(expandValue("${A}", { A: "x" })).toBe("x");
    expect(references("${A}-${B:-x}")).toEqual(["A", "B"]);
  });

  test("detects expansion cycles and ignores unsafe keys", () => {
    const value = parse("__proto__=bad\nconstructor=bad\nA=${B}\nB=${A}\n");
    expect(Object.prototype.hasOwnProperty.call(value, "__proto__")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(value, "constructor")).toBe(false);
    expect(value.A).toBe("");
    expect(value.B).toBe("");
    const cyclic = parse("X=${A}\n", { processEnv: { A: "${B}", B: "${A}" } });
    expect(cyclic.X).toBe("${A}");
  });

  test("enforces maxSize", () => {
    expect(() => parse("A=1", { maxSize: 2 })).toThrow(DotenvError);
  });
});

describe("populate and config", () => {
  test("does not override existing values unless asked", () => {
    const target: Record<string, string | undefined> = { A: "existing" };
    populate(target, { A: "new", B: "b" });
    expect(target).toEqual({ A: "existing", B: "b" });
    populate(target, { A: "new" }, { override: true });
    expect(target.A).toBe("new");
  });

  test("reads a real .env file and populates process.env", () => {
    const dir = tempDir();
    const file = join(dir, ".env");
    writeFileSync(file, "OWN14_TOKEN=secret-value\nOWN14_NAME=${OWN14_TOKEN}-app\n");
    const env: Record<string, string | undefined> = {};
    const result = config({ path: file, processEnv: env });
    expect(result.parsed.OWN14_NAME).toBe("secret-value-app");
    expect(env.OWN14_TOKEN).toBe("secret-value");
    expect(result.loaded).toEqual([file]);
  });

  test("reports missing files and supports multiple paths", () => {
    const dir = tempDir();
    const a = join(dir, "a.env");
    const b = join(dir, "b.env");
    writeFileSync(a, "A=1\n");
    writeFileSync(b, "B=2\n");
    const env: Record<string, string | undefined> = {};
    const result = config({ path: [a, b], processEnv: env });
    expect(env).toEqual({ A: "1", B: "2" });
    expect(result.error).toBeUndefined();
    const missing = config({ path: join(dir, "missing.env"), processEnv: {}, quiet: true });
    expect(missing.error).toBeDefined();
    expect((missing.error as NodeJS.ErrnoException).code).toBe("ENOENT");
  });

  test("supports custom readers and findEnvFile", () => {
    const env: Record<string, string | undefined> = {};
    config({ path: "virtual.env", processEnv: env, readFile: () => "X=virtual\n" });
    expect(env.X).toBe("virtual");
    const dir = tempDir();
    writeFileSync(join(dir, ".env.local"), "A=1\n");
    expect(findEnvFile([".env", ".env.local"], dir)).toBe(join(dir, ".env.local"));
    expect(findEnvFile([".env"], dir)).toBeUndefined();
  });

  test("configDotenv alias and redaction", () => {
    expect(configDotenv).toBe(config);
    expect(redact("abcdef")).toBe("ab***ef");
    expect(redact("abc")).toBe("***");
  });
});
