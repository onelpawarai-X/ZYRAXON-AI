// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * `@zyraxon-ai/own-ini` — INI parser and encoder.
 *
 * Parses sections, nested sections, comments, quoted values, duplicate keys and
 * repeated keys (arrays). Prototype-polluting keys are rejected unless
 * `allowUnsafe` is enabled. An incremental parser is provided for streams.
 */

export interface IniParseOptions {
  /** Character used to indent section names. Defaults to `.`. */
  section?: string;
  /** Split on `\n` only. */
  whitespace?: boolean;
  /** Preserve spaces around the separator when encoding. */
  bracketSpacing?: boolean;
  /** Treat `__proto__`, `prototype` and `constructor` as ordinary keys. */
  allowUnsafe?: boolean;
  /** Parse `true`/`false`/`null`/numbers. Defaults to true. */
  parseTypes?: boolean;
  /** Strip `;`/`#` comments that follow a value. */
  inlineComments?: boolean;
  /** Keep the last duplicate instead of the first. Defaults to true. */
  lastWins?: boolean;
  /** Maximum number of lines, protects against unbounded input. */
  maxLines?: number;
}

export interface IniEncodeOptions {
  /** Indent for nested sections. Defaults to `.`. */
  section?: string;
  /** `=` separator. */
  separator?: string;
  /** Align values within each section. */
  align?: boolean;
  /** Newline sequence. Defaults to `\n`. */
  newline?: string;
  /** Emit a trailing newline. Defaults to true. */
  trailingNewline?: boolean;
  /** Sort keys alphabetically. */
  sort?: boolean;
  /** Emit spaces around `=`. */
  whitespace?: boolean;
}

export interface IniMetrics {
  bytes: number;
  lines: number;
  sections: number;
  keys: number;
  comments: number;
  duplicates: number;
  rejectedKeys: number;
}

export type IniValue = string | number | boolean | null | IniValue[] | { [key: string]: IniValue };
export type IniObject = Record<string, IniValue>;

const UNSAFE_KEYS = new Set(["__proto__", "prototype", "constructor"]);

function safeAssign(target: IniObject, key: string, value: IniValue, allowUnsafe: boolean): boolean {
  if (!allowUnsafe && UNSAFE_KEYS.has(key)) return false;
  Object.defineProperty(target, key, {
    value,
    writable: true,
    enumerable: true,
    configurable: true,
  });
  return true;
}

function cast(value: string, parseTypes: boolean): IniValue {
  if (!parseTypes) return value;
  if (value === "true") return true;
  if (value === "false") return false;
  if (value === "null") return null;
  if (value !== "" && /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(value)) {
    const number = Number(value);
    if (Number.isFinite(number)) return number;
  }
  return value;
}

function decodeValue(raw: string, parseTypes: boolean): IniValue {
  const value = raw.trim();
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    try {
      return JSON.parse(value) as IniValue;
    } catch {
      return value.slice(1, -1);
    }
  }
  return cast(value, parseTypes);
}

function stripInlineComment(value: string): string {
  let quote = false;
  for (let i = 0; i < value.length; i++) {
    const char = value[i]!;
    if (char === '"') quote = !quote;
    if (!quote && (char === ";" || char === "#") && (i === 0 || /\s/.test(value[i - 1]!))) {
      return value.slice(0, i).trimEnd();
    }
  }
  return value;
}

export function parse(input: string, options: IniParseOptions = {}): IniObject {
  const sectionSeparator = options.section ?? ".";
  const allowUnsafe = options.allowUnsafe ?? false;
  const parseTypes = options.parseTypes ?? true;
  const inlineComments = options.inlineComments ?? false;
  const lastWins = options.lastWins ?? true;
  const maxLines = options.maxLines ?? 100_000;
  const root: IniObject = {};
  let current: IniObject = root;
  const metrics: IniMetrics = { bytes: input.length, lines: 0, sections: 0, keys: 0, comments: 0, duplicates: 0, rejectedKeys: 0 };

  for (const rawLine of input.split(/\r?\n/)) {
    metrics.lines++;
    if (metrics.lines > maxLines) throw new IniError(`INI exceeds ${maxLines} lines`);
    const line = rawLine.trim();
    if (line === "") continue;
    if (line.startsWith(";") || line.startsWith("#")) {
      metrics.comments++;
      continue;
    }
    if (line.startsWith("[") && line.endsWith("]")) {
      const name = line.slice(1, -1).trim();
      if (name === "") throw new IniError(`Empty section at line ${metrics.lines}`);
      const parts = name.split(sectionSeparator).filter((part) => part !== "");
      if (parts.length === 0) throw new IniError(`Invalid section at line ${metrics.lines}`);
      let node = root;
      for (const part of parts) {
        if (!allowUnsafe && UNSAFE_KEYS.has(part)) {
          metrics.rejectedKeys++;
          throw new IniError(`Unsafe section name "${part}" at line ${metrics.lines}`);
        }
        const existing = node[part];
        if (existing === undefined) {
          const child: IniObject = {};
          safeAssign(node, part, child, true);
          node = child;
        } else if (existing !== null && typeof existing === "object" && !Array.isArray(existing)) {
          node = existing;
        } else {
          throw new IniError(`Section "${name}" conflicts with a value at line ${metrics.lines}`);
        }
      }
      current = node;
      metrics.sections++;
      continue;
    }
    const eq = line.indexOf("=");
    if (eq === -1) throw new IniError(`Missing "=" at line ${metrics.lines}`);
    const key = line.slice(0, eq).trim();
    if (key === "") throw new IniError(`Empty key at line ${metrics.lines}`);
    let rawValue = line.slice(eq + 1).trim();
    if (inlineComments) rawValue = stripInlineComment(rawValue);
    const value = decodeValue(rawValue, parseTypes);
    const existing = current[key];
    if (existing !== undefined) {
      metrics.duplicates++;
      if (!lastWins) continue;
      if (Array.isArray(existing)) {
        existing.push(value);
      } else {
        safeAssign(current, key, [existing, value], allowUnsafe);
      }
      metrics.keys++;
      continue;
    }
    if (safeAssign(current, key, value, allowUnsafe)) metrics.keys++;
    else metrics.rejectedKeys++;
  }
  return root;
}

export const decode = parse;

function encodeValue(value: IniValue): string {
  if (typeof value === "string") {
    if (value === "" || /^[\s"'\[\];#=]|[\s"'\[\];#=]$/.test(value) || /[\r\n]/.test(value)) {
      return JSON.stringify(value);
    }
    return value;
  }
  if (value === null) return "null";
  if (typeof value === "boolean" || typeof value === "number") return String(value);
  throw new IniError(`Cannot encode ${Array.isArray(value) ? "array" : "object"} as an INI value`);
}

function encodeSection(
  object: IniObject,
  prefix: string,
  options: Required<Pick<IniEncodeOptions, "section" | "separator" | "newline" | "whitespace" | "sort">>,
): string {
  const keys = Object.keys(object);
  if (options.sort) keys.sort();
  const entries: Array<[string, IniValue]> = [];
  const sections: Array<[string, IniObject]> = [];
  for (const key of keys) {
    const value = object[key]!;
    if (value !== null && typeof value === "object" && !Array.isArray(value)) sections.push([key, value]);
    else entries.push([key, value]);
  }
  const flat: Array<[string, IniValue]> = [];
  for (const [key, value] of entries) {
    if (Array.isArray(value)) for (const item of value) flat.push([key, item]);
    else flat.push([key, value]);
  }
  const width = options.whitespace ? Math.max(0, ...flat.map(([key]) => key.length)) : 0;
  let out = "";
  for (const [key, value] of flat) {
    const padded = width ? key.padEnd(width) : key;
    out += `${padded}${options.whitespace ? " " : ""}${options.separator}${options.whitespace ? " " : ""}${encodeValue(value)}${options.newline}`;
  }
  for (const [key, child] of sections) {
    const name = prefix ? `${prefix}${options.section}${key}` : key;
    out += `[${name}]${options.newline}`;
    out += encodeSection(child, name, options);
  }
  return out;
}

export function encode(object: IniObject, options: IniEncodeOptions = {}): string {
  const resolved = {
    section: options.section ?? ".",
    separator: options.separator ?? "=",
    newline: options.newline ?? "\n",
    whitespace: options.whitespace ?? false,
    sort: options.sort ?? false,
  };
  let out = encodeSection(object, "", resolved);
  if (options.align) {
    const blocks: string[][] = [];
    let block: string[] = [];
    for (const line of out.split(resolved.newline)) {
      if (line.startsWith("[") || line === "") {
        if (block.length) blocks.push(block);
        block = [];
        blocks.push([line]);
      } else block.push(line);
    }
    if (block.length) blocks.push(block);
    out = blocks
      .map((lines) => {
        if (lines.length === 1) return lines[0]!;
        let width = 0;
        for (const line of lines) width = Math.max(width, line.slice(0, line.indexOf(resolved.separator)).trimEnd().length);
        return lines
          .map((line) => {
            const eq = line.indexOf(resolved.separator);
            return `${line.slice(0, eq).trimEnd().padEnd(width)} ${line.slice(eq)}`;
          })
          .join(resolved.newline);
      })
      .join(resolved.newline);
  }
  if (options.trailingNewline === false) out = out.replace(/\n$/, "");
  return out;
}

export const stringify = encode;

export class IniError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IniError";
  }
}

/** Incremental parser: feed lines/chunks, inspect the object before completion. */
export class IniParser {
  private buffer = "";
  private readonly options: IniParseOptions;
  private readonly root: IniObject = {};
  private current: IniObject = this.root;
  private lineNumber = 0;
  readonly metrics: IniMetrics = { bytes: 0, lines: 0, sections: 0, keys: 0, comments: 0, duplicates: 0, rejectedKeys: 0 };

  constructor(options: IniParseOptions = {}) {
    this.options = options;
  }

  write(chunk: string): IniObject {
    this.buffer += chunk;
    this.metrics.bytes += chunk.length;
    let newline = this.buffer.indexOf("\n");
    while (newline !== -1) {
      const line = this.buffer.slice(0, newline).replace(/\r$/, "");
      this.buffer = this.buffer.slice(newline + 1);
      this.consume(line);
      newline = this.buffer.indexOf("\n");
    }
    return this.root;
  }

  end(): IniObject {
    if (this.buffer !== "") {
      this.consume(this.buffer);
      this.buffer = "";
    }
    return this.root;
  }

  get value(): IniObject {
    return this.root;
  }

  private consume(rawLine: string): void {
    this.lineNumber++;
    this.metrics.lines++;
    const line = rawLine.trim();
    if (line === "") return;
    if (line.startsWith(";") || line.startsWith("#")) {
      this.metrics.comments++;
      return;
    }
    if (line.startsWith("[") && line.endsWith("]")) {
      const name = line.slice(1, -1).trim();
      const parts = name.split(this.options.section ?? ".");
      let node = this.root;
      for (const part of parts) {
        if (!(this.options.allowUnsafe ?? false) && UNSAFE_KEYS.has(part)) {
          this.metrics.rejectedKeys++;
          throw new IniError(`Unsafe section name "${part}" at line ${this.lineNumber}`);
        }
        const existing = node[part];
        if (existing === undefined) {
          const child: IniObject = {};
          safeAssign(node, part, child, true);
          node = child;
        } else if (existing !== null && typeof existing === "object" && !Array.isArray(existing)) node = existing;
        else throw new IniError(`Section "${name}" conflicts with a value at line ${this.lineNumber}`);
      }
      this.current = node;
      this.metrics.sections++;
      return;
    }
    const eq = line.indexOf("=");
    if (eq === -1) throw new IniError(`Missing "=" at line ${this.lineNumber}`);
    const key = line.slice(0, eq).trim();
    let rawValue = line.slice(eq + 1).trim();
    if (this.options.inlineComments) rawValue = stripInlineComment(rawValue);
    const value = decodeValue(rawValue, this.options.parseTypes ?? true);
    const existing = this.current[key];
    if (existing !== undefined) {
      this.metrics.duplicates++;
      if (!(this.options.lastWins ?? true)) return;
      if (Array.isArray(existing)) existing.push(value);
      else safeAssign(this.current, key, [existing, value], this.options.allowUnsafe ?? false);
      this.metrics.keys++;
      return;
    }
    if (safeAssign(this.current, key, value, this.options.allowUnsafe ?? false)) this.metrics.keys++;
    else this.metrics.rejectedKeys++;
  }
}

/** Parse an async stream of text chunks. */
export async function parseStream(
  stream: AsyncIterable<string | Uint8Array>,
  options: IniParseOptions = {},
): Promise<IniObject> {
  const parser = new IniParser(options);
  const decoder = new TextDecoder();
  for await (const chunk of stream) {
    parser.write(typeof chunk === "string" ? chunk : decoder.decode(chunk, { stream: true }));
  }
  const tail = decoder.decode();
  if (tail) parser.write(tail);
  return parser.end();
}
