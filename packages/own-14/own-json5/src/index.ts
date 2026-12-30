// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * `@zyraxon-ai/own-json5` — JSON5 parser and stringifier.
 *
 * Implements the JSON5 grammar: comments, unquoted keys, single quoted strings,
 * hexadecimal and signed numbers, `Infinity`/`NaN`, trailing commas and
 * ECMAScript identifier names. Parsing is depth-limited and never pollutes
 * `Object.prototype`.
 */

export interface JSON5ParseOptions {
  /** Maximum nesting depth. Defaults to 512. */
  maxDepth?: number;
  /** Maximum input length in characters. Defaults to 64 MiB. */
  maxLength?: number;
  /** Reviver applied bottom-up, like `JSON.parse`. */
  reviver?: (this: unknown, key: string, value: unknown) => unknown;
}

export interface JSON5StringifyOptions {
  space?: string | number;
  /** Prefer double quotes instead of single quotes. */
  doubleQuotes?: boolean;
  /** Quote all keys, even valid identifiers. */
  quoteKeys?: boolean;
  /** Maximum depth before throwing on circular structures. */
  maxDepth?: number;
}

export class JSON5SyntaxError extends SyntaxError {
  readonly lineNumber: number;
  readonly columnNumber: number;
  readonly position: number;
  constructor(message: string, source: string, position: number) {
    const before = source.slice(0, position);
    const lineNumber = before.split("\n").length;
    const columnNumber = position - before.lastIndexOf("\n");
    super(`${message} at line ${lineNumber} column ${columnNumber}`);
    this.name = "JSON5SyntaxError";
    this.lineNumber = lineNumber;
    this.columnNumber = columnNumber;
    this.position = position;
  }
}

const IDENTIFIER = /[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*/uy;
const WHITESPACE = /[\t\v\f \u00a0\ufeff\p{Zs}]/u;

class Parser {
  private pos = 0;
  private depth = 0;
  private readonly maxDepth: number;
  private readonly maxLength: number;

  constructor(
    private readonly source: string,
    options: JSON5ParseOptions,
  ) {
    this.maxDepth = options.maxDepth ?? 512;
    this.maxLength = options.maxLength ?? 64 * 1024 * 1024;
    if (source.length > this.maxLength) throw new JSON5SyntaxError(`Input exceeds ${this.maxLength} characters`, source, 0);
  }

  parse(): unknown {
    this.skip();
    const value = this.value();
    this.skip();
    if (this.pos !== this.source.length) this.error("Unexpected token");
    return value;
  }

  private error(message: string): never {
    throw new JSON5SyntaxError(message, this.source, this.pos);
  }

  private enter(): void {
    if (++this.depth > this.maxDepth) this.error(`Maximum depth ${this.maxDepth} exceeded`);
  }

  private leave(): void {
    this.depth--;
  }

  private skip(): void {
    const source = this.source;
    for (;;) {
      const char = source[this.pos];
      if (char === undefined) return;
      if (WHITESPACE.test(char) || char === "\n" || char === "\r" || char === "\u2028" || char === "\u2029") {
        this.pos++;
        continue;
      }
      if (char === "/" && source[this.pos + 1] === "/") {
        this.pos += 2;
        while (this.pos < source.length && !/[\n\r\u2028\u2029]/.test(source[this.pos]!)) this.pos++;
        continue;
      }
      if (char === "/" && source[this.pos + 1] === "*") {
        const end = source.indexOf("*/", this.pos + 2);
        if (end === -1) this.error("Unterminated block comment");
        this.pos = end + 2;
        continue;
      }
      return;
    }
  }

  private value(): unknown {
    this.enter();
    const char = this.source[this.pos];
    let result: unknown;
    switch (char) {
      case "{":
        result = this.object();
        break;
      case "[":
        result = this.array();
        break;
      case '"':
      case "'":
        result = this.string(char);
        break;
      default:
        result = this.literal();
        break;
    }
    this.leave();
    return result;
  }

  private object(): Record<string, unknown> {
    this.pos++;
    const out: Record<string, unknown> = {};
    this.skip();
    if (this.source[this.pos] === "}") {
      this.pos++;
      return out;
    }
    for (;;) {
      this.skip();
      let key: string;
      const char = this.source[this.pos];
      if (char === '"' || char === "'") key = this.string(char);
      else {
        IDENTIFIER.lastIndex = this.pos;
        const match = IDENTIFIER.exec(this.source);
        if (!match) this.error("Expected a property name");
        key = match[0];
        this.pos += key.length;
      }
      this.skip();
      if (this.source[this.pos] !== ":") this.error('Expected ":"');
      this.pos++;
      this.skip();
      const value = this.value();
      Object.defineProperty(out, key, { value, writable: true, enumerable: true, configurable: true });
      this.skip();
      const next = this.source[this.pos];
      if (next === ",") {
        this.pos++;
        this.skip();
        if (this.source[this.pos] === "}") {
          this.pos++;
          return out;
        }
        continue;
      }
      if (next === "}") {
        this.pos++;
        return out;
      }
      this.error('Expected "," or "}"');
    }
  }

  private array(): unknown[] {
    this.pos++;
    const out: unknown[] = [];
    this.skip();
    if (this.source[this.pos] === "]") {
      this.pos++;
      return out;
    }
    for (;;) {
      this.skip();
      out.push(this.value());
      this.skip();
      const next = this.source[this.pos];
      if (next === ",") {
        this.pos++;
        this.skip();
        if (this.source[this.pos] === "]") {
          this.pos++;
          return out;
        }
        continue;
      }
      if (next === "]") {
        this.pos++;
        return out;
      }
      this.error('Expected "," or "]"');
    }
  }

  private string(quote: string): string {
    this.pos++;
    let out = "";
    const source = this.source;
    while (this.pos < source.length) {
      const char = source[this.pos++]!;
      if (char === quote) return out;
      if (char === "\\") {
        const escape = source[this.pos++];
        if (escape === undefined) this.error("Unterminated string");
        switch (escape) {
          case "b":
            out += "\b";
            break;
          case "f":
            out += "\f";
            break;
          case "n":
            out += "\n";
            break;
          case "r":
            out += "\r";
            break;
          case "t":
            out += "\t";
            break;
          case "v":
            out += "\v";
            break;
          case "0":
            if (/\d/.test(source[this.pos] ?? "")) this.error("Invalid octal escape");
            out += "\0";
            break;
          case "x": {
            const hex = source.slice(this.pos, this.pos + 2);
            if (!/^[0-9a-fA-F]{2}$/.test(hex)) this.error("Invalid hexadecimal escape");
            out += String.fromCharCode(parseInt(hex, 16));
            this.pos += 2;
            break;
          }
          case "u": {
            if (source[this.pos] === "{") {
              const end = source.indexOf("}", this.pos);
              if (end === -1) this.error("Invalid Unicode escape");
              const hex = source.slice(this.pos + 1, end);
              if (!/^[0-9a-fA-F]{1,6}$/.test(hex)) this.error("Invalid Unicode escape");
              out += String.fromCodePoint(parseInt(hex, 16));
              this.pos = end + 1;
            } else {
              const hex = source.slice(this.pos, this.pos + 4);
              if (!/^[0-9a-fA-F]{4}$/.test(hex)) this.error("Invalid Unicode escape");
              out += String.fromCharCode(parseInt(hex, 16));
              this.pos += 4;
            }
            break;
          }
          case "\r":
            if (source[this.pos] === "\n") this.pos++;
            break;
          case "\n":
          case "\u2028":
          case "\u2029":
            break;
          default:
            out += escape;
            break;
        }
        continue;
      }
      if (char === "\n" || char === "\r") this.error("Unterminated string");
      out += char;
    }
    this.error("Unterminated string");
  }

  private literal(): unknown {
    const source = this.source;
    const rest = source.slice(this.pos);
    if (rest.startsWith("true")) {
      this.pos += 4;
      return true;
    }
    if (rest.startsWith("false")) {
      this.pos += 5;
      return false;
    }
    if (rest.startsWith("null")) {
      this.pos += 4;
      return null;
    }
    if (rest.startsWith("Infinity")) {
      this.pos += 8;
      return Infinity;
    }
    if (rest.startsWith("+Infinity")) {
      this.pos += 9;
      return Infinity;
    }
    if (rest.startsWith("-Infinity")) {
      this.pos += 9;
      return -Infinity;
    }
    if (rest.startsWith("NaN")) {
      this.pos += 3;
      return NaN;
    }
    if (rest.startsWith("+NaN") || rest.startsWith("-NaN")) {
      this.pos += 4;
      return NaN;
    }
    const match = /^[+-]?(?:0[xX][0-9a-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/.exec(rest);
    if (!match) this.error("Unexpected token");
    const text = match[0];
    this.pos += text.length;
    if (/^[+-]?0[xX]/.test(text)) {
      const negative = text.startsWith("-");
      const digits = text.replace(/^[+-]?0[xX]/, "");
      const value = parseInt(digits, 16);
      return negative ? -value : value;
    }
    return Number(text);
  }
}

function revive(value: unknown, reviver: JSON5ParseOptions["reviver"], key = "", holder: unknown = undefined): unknown {
  if (Array.isArray(value)) {
    const out: unknown[] = [];
    for (let i = 0; i < value.length; i++) out[i] = revive(value[i], reviver, String(i), out);
    value = out;
  } else if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [childKey, child] of Object.entries(value)) {
      Object.defineProperty(out, childKey, {
        value: revive(child, reviver, childKey, out),
        writable: true,
        enumerable: true,
        configurable: true,
      });
    }
    value = out;
  }
  return reviver ? reviver.call(holder, key, value) : value;
}

/** Parse JSON5 text. */
export function parse(text: string, options: JSON5ParseOptions = {}): unknown {
  if (typeof text !== "string") throw new TypeError("JSON5.parse expects a string");
  const parser = new Parser(text, options);
  const value = parser.parse();
  return options.reviver ? revive(value, options.reviver, "", { "": value }) : value;
}

const IDENTIFIER_KEY = /^[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*$/u;

function quoteString(value: string, doubleQuotes: boolean): string {
  const quote = doubleQuotes ? '"' : "'";
  let out = quote;
  for (const char of value) {
    switch (char) {
      case "\\":
        out += "\\\\";
        break;
      case quote:
        out += `\\${quote}`;
        break;
      case "\b":
        out += "\\b";
        break;
      case "\f":
        out += "\\f";
        break;
      case "\n":
        out += "\\n";
        break;
      case "\r":
        out += "\\r";
        break;
      case "\t":
        out += "\\t";
        break;
      case "\v":
        out += "\\v";
        break;
      case "\0":
        out += "\\0";
        break;
      default: {
        const code = char.codePointAt(0)!;
        if (code < 0x20 || code === 0x7f || code === 0x2028 || code === 0x2029) {
          out += `\\u${code.toString(16).padStart(4, "0")}`;
        } else out += char;
      }
    }
  }
  return out + quote;
}

function serialize(
  value: unknown,
  options: JSON5StringifyOptions,
  depth: number,
  seen: Set<object>,
  key: string,
  holder: unknown,
): string | undefined {
  if (value !== null && typeof value === "object" && typeof (value as { toJSON?: unknown }).toJSON === "function") {
    value = (value as { toJSON: (key: string) => unknown }).toJSON(key);
  }
  if (value instanceof Number) value = Number(value);
  if (value instanceof String) value = String(value);
  if (value instanceof Boolean) value = value.valueOf();
  if (value === null) return "null";
  switch (typeof value) {
    case "string":
      return quoteString(value, options.doubleQuotes ?? false);
    case "number":
      if (Number.isNaN(value)) return "NaN";
      if (value === Infinity) return "Infinity";
      if (value === -Infinity) return "-Infinity";
      return Object.is(value, -0) ? "-0" : String(value);
    case "boolean":
      return value ? "true" : "false";
    case "bigint":
      return String(value);
    case "undefined":
    case "function":
    case "symbol":
      return undefined;
  }
  const object = value as object;
  if (seen.has(object)) throw new TypeError("Converting circular structure to JSON5");
  const maxDepth = options.maxDepth ?? 512;
  if (depth > maxDepth) throw new TypeError(`Maximum depth ${maxDepth} exceeded`);
  seen.add(object);
  const gap = options.space === undefined ? "" : typeof options.space === "number" ? " ".repeat(Math.min(10, Math.max(0, options.space))) : options.space.slice(0, 10);
  const indent = gap ? `\n${gap.repeat(depth + 1)}` : "";
  const closing = gap ? `\n${gap.repeat(depth)}` : "";
  let out: string;
  if (Array.isArray(object)) {
    const parts: string[] = [];
    for (let i = 0; i < object.length; i++) {
      parts.push(serialize(object[i], options, depth + 1, seen, String(i), object) ?? "null");
    }
    out = parts.length === 0 ? "[]" : `[${indent}${parts.join(`,${indent}`)}${closing}]`;
  } else {
    const parts: string[] = [];
    for (const [childKey, child] of Object.entries(object)) {
      const encoded = serialize(child, options, depth + 1, seen, childKey, object);
      if (encoded === undefined) continue;
      const keyText =
        !options.quoteKeys && IDENTIFIER_KEY.test(childKey) ? childKey : quoteString(childKey, options.doubleQuotes ?? false);
      parts.push(`${keyText}: ${encoded}`);
    }
    out = parts.length === 0 ? "{}" : `{${indent}${parts.join(`,${indent}`)}${closing}}`;
  }
  seen.delete(object);
  return out;
}

/** Serialise a value as JSON5. */
export function stringify(value: unknown, options: JSON5StringifyOptions | number | string = {}): string | undefined {
  const resolved: JSON5StringifyOptions =
    typeof options === "number" || typeof options === "string" ? { space: options } : options;
  return serialize(value, resolved, 0, new Set(), "", { "": value });
}

/** JSON5 namespace compatible with the `json5` package. */
export const JSON5 = {
  parse,
  stringify,
  SyntaxError: JSON5SyntaxError,
};

export default JSON5;
