// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * TOML subset parser used for `wrangler.toml`.
 *
 * Supports tables, arrays of tables, dotted keys, basic/literal strings
 * (including multi-line), integers, floats, booleans, arrays, inline tables and
 * comments — everything a Wrangler config realistically contains.
 */

export class TomlParseError extends Error {
  constructor(
    message: string,
    readonly line: number,
  ) {
    super(`TOML parse error on line ${line}: ${message}`);
    this.name = "TomlParseError";
  }
}

type TomlValue = string | number | boolean | TomlValue[] | { [key: string]: TomlValue };
type TomlTable = { [key: string]: TomlValue };

export function parseToml(input: string): TomlTable {
  const root: TomlTable = {};
  let current: TomlTable = root;
  const lines = input.split(/\r?\n/);

  for (let index = 0; index < lines.length; index++) {
    const lineNumber = index + 1;
    const line = stripComment(lines[index]!).trim();
    if (!line) continue;

    if (line.startsWith("[[")) {
      const name = line.slice(2, -2).trim();
      const path = splitDottedKey(name);
      let target: TomlTable = root;
      for (const key of path.slice(0, -1)) {
        const next = target[key];
        if (next === undefined) {
          target[key] = {};
          target = target[key] as TomlTable;
        } else if (Array.isArray(next)) {
          target = next[next.length - 1] as TomlTable;
        } else {
          target = next as TomlTable;
        }
      }
      const last = path[path.length - 1]!;
      const existing = target[last];
      if (existing === undefined) target[last] = [];
      if (!Array.isArray(target[last])) throw new TomlParseError(`"${name}" is not an array of tables`, lineNumber);
      const entry: TomlTable = {};
      (target[last] as TomlValue[]).push(entry);
      current = entry;
      continue;
    }

    if (line.startsWith("[")) {
      const name = line.slice(1, -1).trim();
      const path = splitDottedKey(name);
      let target: TomlTable = root;
      for (const key of path) {
        const next = target[key];
        if (next === undefined) {
          target[key] = {};
          target = target[key] as TomlTable;
        } else if (Array.isArray(next)) {
          target = next[next.length - 1] as TomlTable;
        } else {
          target = next as TomlTable;
        }
      }
      current = target;
      continue;
    }

    const separator = findTopLevelEquals(line);
    if (separator === -1) throw new TomlParseError(`expected "key = value", received "${line}"`, lineNumber);
    const keyPath = splitDottedKey(line.slice(0, separator).trim());
    let rawValue = line.slice(separator + 1).trim();

    // Multi-line arrays and strings continue on following lines.
    if (rawValue.startsWith('"""') || rawValue.startsWith("'''")) {
      const delimiter = rawValue.slice(0, 3);
      let collected = rawValue.slice(3);
      while (!collected.includes(delimiter) && index + 1 < lines.length) {
        index += 1;
        collected += `\n${lines[index]}`;
      }
      const end = collected.indexOf(delimiter);
      if (end === -1) throw new TomlParseError("unterminated multi-line string", lineNumber);
      rawValue = `${delimiter}${collected.slice(0, end)}${delimiter}`;
    } else if (rawValue.startsWith("[") && !balanced(rawValue)) {
      while (!balanced(rawValue) && index + 1 < lines.length) {
        index += 1;
        rawValue += `\n${stripComment(lines[index]!)}`;
      }
    }

    let target: TomlTable = current;
    for (const key of keyPath.slice(0, -1)) {
      const next = target[key];
      if (next === undefined || typeof next !== "object" || Array.isArray(next)) {
        target[key] = {};
      }
      target = target[key] as TomlTable;
    }
    target[keyPath[keyPath.length - 1]!] = parseValue(rawValue, lineNumber);
  }

  return root;
}

function stripComment(line: string): string {
  let inString: string | null = null;
  for (let index = 0; index < line.length; index++) {
    const character = line[index]!;
    if (inString) {
      if (character === "\\" && inString === '"') index += 1;
      else if (character === inString) inString = null;
      continue;
    }
    if (character === '"' || character === "'") inString = character;
    else if (character === "#") return line.slice(0, index);
  }
  return line;
}

function findTopLevelEquals(line: string): number {
  let inString: string | null = null;
  for (let index = 0; index < line.length; index++) {
    const character = line[index]!;
    if (inString) {
      if (character === "\\" && inString === '"') index += 1;
      else if (character === inString) inString = null;
      continue;
    }
    if (character === '"' || character === "'") inString = character;
    else if (character === "=") return index;
  }
  return -1;
}

function splitDottedKey(key: string): string[] {
  const parts: string[] = [];
  let buffer = "";
  let inString: string | null = null;
  for (const character of key) {
    if (inString) {
      if (character === inString) inString = null;
      else buffer += character;
      continue;
    }
    if (character === '"' || character === "'") inString = character;
    else if (character === ".") {
      parts.push(buffer.trim());
      buffer = "";
    } else buffer += character;
  }
  if (buffer.trim()) parts.push(buffer.trim());
  return parts;
}

function balanced(value: string): boolean {
  let depth = 0;
  let inString: string | null = null;
  for (const character of value) {
    if (inString) {
      if (character === inString) inString = null;
      continue;
    }
    if (character === '"' || character === "'") inString = character;
    else if (character === "[" || character === "{") depth += 1;
    else if (character === "]" || character === "}") depth -= 1;
  }
  return depth <= 0;
}

function parseValue(raw: string, line: number): TomlValue {
  const value = raw.trim();
  if (value.startsWith('"""') && value.endsWith('"""') && value.length >= 6) return value.slice(3, -3);
  if (value.startsWith("'''") && value.endsWith("'''") && value.length >= 6) return value.slice(3, -3);
  if (value.startsWith('"')) return parseBasicString(value, line);
  if (value.startsWith("'")) {
    if (!value.endsWith("'")) throw new TomlParseError("unterminated literal string", line);
    return value.slice(1, -1);
  }
  if (value === "true") return true;
  if (value === "false") return false;
  if (value.startsWith("[")) return parseArray(value, line);
  if (value.startsWith("{")) return parseInlineTable(value, line);
  if (/^[+-]?\d+$/.test(value)) return Number.parseInt(value, 10);
  if (/^[+-]?(\d+\.\d*|\.\d+|\d+)([eE][+-]?\d+)?$/.test(value)) return Number(value);
  if (value === "inf" || value === "+inf") return Number.POSITIVE_INFINITY;
  if (value === "-inf") return Number.NEGATIVE_INFINITY;
  throw new TomlParseError(`unsupported value "${value}"`, line);
}

function parseBasicString(value: string, line: number): string {
  if (!value.endsWith('"') || value.length < 2) throw new TomlParseError("unterminated string", line);
  const inner = value.slice(1, -1);
  return inner.replace(/\\(u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|.)/g, (_match, escape: string) => {
    switch (escape[0]) {
      case "n":
        return "\n";
      case "t":
        return "\t";
      case "r":
        return "\r";
      case "b":
        return "\b";
      case "f":
        return "\f";
      case '"':
        return '"';
      case "\\":
        return "\\";
      case "u":
      case "U":
        return String.fromCodePoint(Number.parseInt(escape.slice(1), 16));
      default:
        return escape;
    }
  });
}

function splitTopLevel(value: string, separator: string): string[] {
  const parts: string[] = [];
  let buffer = "";
  let depth = 0;
  let inString: string | null = null;
  for (const character of value) {
    if (inString) {
      buffer += character;
      if (character === inString) inString = null;
      continue;
    }
    if (character === '"' || character === "'") {
      inString = character;
      buffer += character;
      continue;
    }
    if (character === "[" || character === "{") depth += 1;
    if (character === "]" || character === "}") depth -= 1;
    if (character === separator && depth === 0) {
      parts.push(buffer);
      buffer = "";
      continue;
    }
    buffer += character;
  }
  if (buffer.trim()) parts.push(buffer);
  return parts;
}

function parseArray(value: string, line: number): TomlValue[] {
  if (!value.endsWith("]")) throw new TomlParseError("unterminated array", line);
  const inner = value.slice(1, -1).trim();
  if (!inner) return [];
  return splitTopLevel(inner, ",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .map((part) => parseValue(part, line));
}

function parseInlineTable(value: string, line: number): TomlTable {
  if (!value.endsWith("}")) throw new TomlParseError("unterminated inline table", line);
  const inner = value.slice(1, -1).trim();
  const table: TomlTable = {};
  if (!inner) return table;
  for (const part of splitTopLevel(inner, ",")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const separator = findTopLevelEquals(trimmed);
    if (separator === -1) throw new TomlParseError(`invalid inline table entry "${trimmed}"`, line);
    const key = trimmed.slice(0, separator).trim().replace(/^["']|["']$/g, "");
    table[key] = parseValue(trimmed.slice(separator + 1), line);
  }
  return table;
}
