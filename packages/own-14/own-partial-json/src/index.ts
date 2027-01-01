// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * `@zyraxon-ai/own-partial-json` — tolerant JSON parser for incomplete input.
 *
 * Designed for streaming LLM output: truncated strings, numbers, arrays and
 * objects are returned in their best-effort form, while `parseWithInfo()`
 * reports whether the document is complete and where parsing stopped.
 */

export interface PartialJSONOptions {
  /** Allow truncated input. Defaults to true. */
  allowPartial?: boolean;
  /** Accept `//` and `/* *\/` comments. */
  allowComments?: boolean;
  /** Accept trailing commas (implied by allowPartial). */
  allowTrailingComma?: boolean;
  /** Allow unquoted object keys. */
  allowUnquotedKeys?: boolean;
  /** Maximum nesting depth. Defaults to 256. */
  maxDepth?: number;
  /** Maximum input length. Defaults to 64 MiB. */
  maxLength?: number;
}

export interface PartialJSONError {
  message: string;
  position: number;
  line: number;
  column: number;
}

export interface PartialJSONInfo<T = unknown> {
  value: T;
  complete: boolean;
  error?: PartialJSONError;
  /** Number of parsed values (objects, arrays, scalars). */
  nodes: number;
  /** Maximum depth reached. */
  depth: number;
  /** Number of input characters consumed. */
  consumed: number;
}

export class PartialJSONSyntaxError extends SyntaxError {
  readonly position: number;
  readonly line: number;
  readonly column: number;
  constructor(message: string, source: string, position: number) {
    const before = source.slice(0, position);
    const line = before.split("\n").length;
    const column = position - before.lastIndexOf("\n");
    super(`${message} at line ${line} column ${column}`);
    this.name = "PartialJSONSyntaxError";
    this.position = position;
    this.line = line;
    this.column = column;
  }
}

class PartialParser {
  pos = 0;
  nodes = 0;
  maxDepthReached = 0;
  private depth = 0;
  private incomplete = false;
  private error: PartialJSONError | undefined;
  private readonly allowComments: boolean;
  private readonly allowTrailingComma: boolean;
  private readonly allowUnquotedKeys: boolean;
  private readonly maxDepth: number;

  constructor(
    private readonly source: string,
    options: PartialJSONOptions,
  ) {
    this.allowComments = options.allowComments ?? false;
    this.allowTrailingComma = options.allowTrailingComma ?? (options.allowPartial ?? true);
    this.allowUnquotedKeys = options.allowUnquotedKeys ?? false;
    this.maxDepth = options.maxDepth ?? 256;
    const maxLength = options.maxLength ?? 64 * 1024 * 1024;
    if (source.length > maxLength) throw new PartialJSONSyntaxError(`Input exceeds ${maxLength} characters`, source, 0);
  }

  get complete(): boolean {
    return !this.incomplete && this.error === undefined;
  }

  get failure(): PartialJSONError | undefined {
    return this.error;
  }

  fail(message: string): void {
    if (this.error) return;
    const before = this.source.slice(0, this.pos);
    this.error = {
      message,
      position: this.pos,
      line: before.split("\n").length,
      column: this.pos - before.lastIndexOf("\n"),
    };
    this.incomplete = true;
  }

  skip(): void {
    const source = this.source;
    for (;;) {
      const char = source[this.pos];
      if (char === undefined) return;
      if (char === " " || char === "\t" || char === "\n" || char === "\r" || char === "\ufeff") {
        this.pos++;
        continue;
      }
      if (this.allowComments && char === "/" && source[this.pos + 1] === "/") {
        this.pos += 2;
        while (this.pos < source.length && source[this.pos] !== "\n") this.pos++;
        continue;
      }
      if (this.allowComments && char === "/" && source[this.pos + 1] === "*") {
        const end = source.indexOf("*/", this.pos + 2);
        if (end === -1) {
          this.pos = source.length;
          this.incomplete = true;
          return;
        }
        this.pos = end + 2;
        continue;
      }
      return;
    }
  }

  parseValue(): unknown {
    this.skip();
    const char = this.source[this.pos];
    if (char === undefined) {
      this.incomplete = true;
      return undefined;
    }
    if (++this.depth > this.maxDepth) {
      this.fail(`Maximum depth ${this.maxDepth} exceeded`);
      this.depth--;
      return undefined;
    }
    this.maxDepthReached = Math.max(this.maxDepthReached, this.depth);
    this.nodes++;
    let value: unknown;
    if (char === "{") value = this.parseObject();
    else if (char === "[") value = this.parseArray();
    else if (char === '"' || char === "'") value = this.parseString(char);
    else if (char === "-" || char === "+" || char === "." || (char >= "0" && char <= "9")) value = this.parseNumber();
    else if (char === "t" || char === "f" || char === "n") value = this.parseLiteral();
    else {
      this.fail(`Unexpected character ${JSON.stringify(char)}`);
      value = undefined;
    }
    this.depth--;
    return value;
  }

  private parseObject(): Record<string, unknown> {
    this.pos++;
    const out: Record<string, unknown> = {};
    for (;;) {
      this.skip();
      if (this.pos >= this.source.length) {
        this.incomplete = true;
        return out;
      }
      if (this.source[this.pos] === "}") {
        this.pos++;
        return out;
      }
      let key: string;
      const char = this.source[this.pos]!;
      if (char === '"' || char === "'") {
        key = this.parseString(char);
      } else if (this.allowUnquotedKeys) {
        const match = /^[A-Za-z_$][A-Za-z0-9_$]*/.exec(this.source.slice(this.pos));
        if (!match) {
          this.fail("Expected an object key");
          return out;
        }
        key = match[0];
        this.pos += key.length;
      } else {
        this.fail("Expected a quoted object key");
        return out;
      }
      this.skip();
      if (this.pos >= this.source.length) {
        this.incomplete = true;
        return out;
      }
      if (this.source[this.pos] !== ":") {
        this.fail('Expected ":"');
        return out;
      }
      this.pos++;
      const value = this.parseValue();
      if (!this.incomplete) Object.defineProperty(out, key, { value, writable: true, enumerable: true, configurable: true });
      else if (value !== undefined) Object.defineProperty(out, key, { value, writable: true, enumerable: true, configurable: true });
      this.skip();
      if (this.pos >= this.source.length) {
        this.incomplete = true;
        return out;
      }
      const next = this.source[this.pos]!;
      if (next === ",") {
        this.pos++;
        continue;
      }
      if (next === "}") {
        this.pos++;
        return out;
      }
      this.fail('Expected "," or "}"');
      return out;
    }
  }

  private parseArray(): unknown[] {
    this.pos++;
    const out: unknown[] = [];
    for (;;) {
      this.skip();
      if (this.pos >= this.source.length) {
        this.incomplete = true;
        return out;
      }
      if (this.source[this.pos] === "]") {
        this.pos++;
        return out;
      }
      const before = this.pos;
      const value = this.parseValue();
      if (this.pos === before && this.incomplete) return out;
      out.push(value);
      this.skip();
      if (this.pos >= this.source.length) {
        this.incomplete = true;
        return out;
      }
      const next = this.source[this.pos]!;
      if (next === ",") {
        this.pos++;
        if (!this.allowTrailingComma) {
          this.skip();
          if (this.source[this.pos] === "]") {
            this.fail("Trailing comma is not allowed");
            return out;
          }
        }
        continue;
      }
      if (next === "]") {
        this.pos++;
        return out;
      }
      this.fail('Expected "," or "]"');
      return out;
    }
  }

  private parseString(quote: string): string {
    this.pos++;
    let out = "";
    const source = this.source;
    while (this.pos < source.length) {
      const char = source[this.pos++]!;
      if (char === quote) return out;
      if (char === "\\") {
        if (this.pos >= source.length) {
          this.incomplete = true;
          return out;
        }
        const escape = source[this.pos++]!;
        switch (escape) {
          case '"':
          case "'":
          case "\\":
          case "/":
            out += escape;
            break;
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
          case "u": {
            const hex = source.slice(this.pos, this.pos + 4);
            if (hex.length < 4) {
              this.incomplete = true;
              this.pos = source.length;
              return out;
            }
            if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
              this.fail("Invalid Unicode escape");
              return out;
            }
            out += String.fromCharCode(parseInt(hex, 16));
            this.pos += 4;
            break;
          }
          default:
            out += escape;
        }
        continue;
      }
      if (char === "\n" || char === "\r") {
        this.fail("Unescaped newline in string");
        return out;
      }
      out += char;
    }
    this.incomplete = true;
    return out;
  }

  private parseNumber(): number | undefined {
    const rest = this.source.slice(this.pos);
    const match = /^[+-]?(?:0[xX][0-9a-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/.exec(rest);
    if (!match) {
      this.incomplete = true;
      this.pos = this.source.length;
      return undefined;
    }
    const text = match[0];
    this.pos += text.length;
    if (this.pos >= this.source.length && /[eE.+-]$/.test(text) && !/^[+-]?\d+$/.test(text)) {
      this.incomplete = true;
    }
    if (/^[+-]?0[xX]/.test(text)) {
      const negative = text.startsWith("-");
      const value = parseInt(text.replace(/^[+-]?0[xX]/, ""), 16);
      return negative ? -value : value;
    }
    const value = Number(text);
    return Number.isNaN(value) ? undefined : value;
  }

  private parseLiteral(): unknown {
    const rest = this.source.slice(this.pos);
    for (const [word, value] of [
      ["true", true],
      ["false", false],
      ["null", null],
    ] as const) {
      if (rest.startsWith(word)) {
        this.pos += word.length;
        return value;
      }
      if (word.startsWith(rest)) {
        this.pos = this.source.length;
        this.incomplete = true;
        return undefined;
      }
    }
    this.fail("Unexpected token");
    return undefined;
  }
}

/** Parse possibly-truncated JSON, returning the best-effort value. */
export function parse<T = unknown>(text: string, options: PartialJSONOptions = {}): T {
  return parseWithInfo<T>(text, options).value;
}

/** Parse and return diagnostics alongside the value. */
export function parseWithInfo<T = unknown>(text: string, options: PartialJSONOptions = {}): PartialJSONInfo<T> {
  if (typeof text !== "string") throw new TypeError("parse expects a string");
  const allowPartial = options.allowPartial ?? true;
  const parser = new PartialParser(text, options);
  const value = parser.parseValue() as T;
  parser.skip();
  if (parser.pos < text.length && !parser.failure) parser.fail("Unexpected trailing input");
  const complete = parser.complete && parser.pos >= text.length;
  if (!allowPartial && !complete) {
    const failure = parser.failure ?? { message: "Incomplete JSON", position: parser.pos, line: 1, column: 1 };
    throw new PartialJSONSyntaxError(failure.message, text, failure.position);
  }
  return {
    value,
    complete,
    error: parser.failure,
    nodes: parser.nodes,
    depth: parser.maxDepthReached,
    consumed: parser.pos,
  };
}

/** Convert partial input into valid JSON text. */
export function completePartialJson(text: string, options: PartialJSONOptions = {}): string {
  const { value } = parseWithInfo(text, options);
  if (value === undefined) return "null";
  try {
    return JSON.stringify(value);
  } catch {
    return "null";
  }
}

/** Incremental parser: accumulate chunks and read the best partial value. */
export class PartialJSONParser<T = unknown> {
  private buffer = "";
  private readonly options: PartialJSONOptions;
  private last: PartialJSONInfo<T> | undefined;

  constructor(options: PartialJSONOptions = {}) {
    this.options = options;
  }

  write(chunk: string): T {
    this.buffer += chunk;
    this.last = undefined;
    return this.value;
  }

  get value(): T {
    if (!this.last) this.last = parseWithInfo<T>(this.buffer, this.options);
    return this.last.value;
  }

  get info(): PartialJSONInfo<T> {
    if (!this.last) this.last = parseWithInfo<T>(this.buffer, this.options);
    return this.last;
  }

  get complete(): boolean {
    return this.info.complete;
  }

  get text(): string {
    return this.buffer;
  }

  end(): T {
    return this.value;
  }
}

/** Yield a partial value after each chunk from an async iterable. */
export async function* parseStream<T = unknown>(
  stream: AsyncIterable<string | Uint8Array>,
  options: PartialJSONOptions = {},
): AsyncGenerator<T> {
  const parser = new PartialJSONParser<T>(options);
  const decoder = new TextDecoder();
  for await (const chunk of stream) {
    const text = typeof chunk === "string" ? chunk : decoder.decode(chunk, { stream: true });
    yield parser.write(text);
  }
  const tail = decoder.decode();
  if (tail) parser.write(tail);
}
