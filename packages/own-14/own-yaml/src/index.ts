// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * `@zyraxon-ai/own-yaml` — YAML 1.2 (core schema) parser and stringifier.
 *
 * Supports block/flow collections, quoted and plain scalars, block scalars with
 * chomping indicators, anchors/aliases, merge keys, tags, multi-document
 * streams and comments. Alias expansion, depth and node counts are bounded.
 */

export type YamlValue =
  | null
  | boolean
  | number
  | string
  | YamlValue[]
  | { [key: string]: YamlValue };

export interface YamlParseOptions {
  /** Maximum nesting depth. Defaults to 100. */
  maxDepth?: number;
  /** Maximum alias expansions. Defaults to 1000. */
  maxAliases?: number;
  /** Maximum total nodes. Defaults to 1_000_000. */
  maxNodes?: number;
  /** Throw on duplicate mapping keys. Defaults to false (last wins). */
  uniqueKeys?: boolean;
  /** Parse ISO timestamps as Date objects. Defaults to false. */
  parseDates?: boolean;
  /** Maximum input length. Defaults to 64 MiB. */
  maxLength?: number;
}

export interface YamlParseInfo<T = YamlValue> {
  value: T;
  documents: number;
  nodes: number;
  aliases: number;
  depth: number;
}

export interface YamlStringifyOptions {
  indent?: number;
  /** Use flow style at or below this depth (0 = top level). */
  flowLevel?: number;
  sortKeys?: boolean;
  forceQuotes?: boolean;
  quote?: "'" | '"';
  /** String emitted for null. Defaults to "null". */
  nullStr?: string;
  /** Include an explicit document start marker. */
  explicitStart?: boolean;
}

export class YAMLParseError extends Error {
  readonly line: number;
  readonly column: number;
  constructor(message: string, line: number, column: number) {
    super(`${message} at line ${line}, column ${column}`);
    this.name = "YAMLParseError";
    this.line = line;
    this.column = column;
  }
}

interface Line {
  raw: string;
  indent: number;
  content: string;
  blank: boolean;
  comment: boolean;
  number: number;
}

const NULLS = new Set(["~", "null", "Null", "NULL"]);
const TRUES = new Set(["true", "True", "TRUE"]);
const FALSES = new Set(["false", "False", "FALSE"]);
const INT_RE = /^[-+]?(?:0|[1-9][0-9_]*)$/;
const HEX_RE = /^[-+]?0x[0-9a-fA-F_]+$/;
const OCT_RE = /^[-+]?0o[0-7_]+$/;
const BIN_RE = /^[-+]?0b[01_]+$/;
const FLOAT_RE = /^[-+]?(?:(?:[0-9][0-9_]*)?\.[0-9_]+|[0-9][0-9_]*(?:\.[0-9_]*)?)(?:[eE][-+]?[0-9]+)?$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}(?:[Tt ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[Zz]|[-+]\d{2}:?\d{2})?)?$/;

function stripComment(text: string): string {
  let single = false;
  let double = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (char === "'" && !double) {
      if (single && text[i + 1] === "'") {
        i++;
        continue;
      }
      single = !single;
    } else if (char === '"' && !single) {
      if (double && text[i - 1] === "\\") continue;
      double = !double;
    } else if (char === "#" && !single && !double && (i === 0 || /\s/.test(text[i - 1]!))) {
      return text.slice(0, i).trimEnd();
    }
  }
  return text;
}

function splitLines(source: string): Line[] {
  const out: Line[] = [];
  const rawLines = source.split(/\r?\n/);
  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i]!;
    let indent = 0;
    while (raw[indent] === " ") indent++;
    if (raw[indent] === "\t" && raw.trim() !== "") {
      throw new YAMLParseError("Tabs are not allowed for indentation", i + 1, indent + 1);
    }
    const withoutComment = stripComment(raw);
    const content = withoutComment.slice(indent).trimEnd();
    out.push({
      raw,
      indent,
      content,
      blank: raw.trim() === "",
      comment: content === "" && raw.trim() !== "",
      number: i + 1,
    });
  }
  return out;
}

function isSequenceLine(line: Line): boolean {
  return line.content === "-" || line.content.startsWith("- ");
}

function splitKey(content: string): { key: string; rest: string } | undefined {
  if (content.startsWith("[") || content.startsWith("{") || content.startsWith("#")) return undefined;
  let single = false;
  let double = false;
  for (let i = 0; i < content.length; i++) {
    const char = content[i]!;
    if (char === "'" && !double) {
      if (single && content[i + 1] === "'") {
        i++;
        continue;
      }
      single = !single;
    } else if (char === '"' && !single) {
      if (double && content[i - 1] === "\\") continue;
      double = !double;
    } else if (char === ":" && !single && !double) {
      const next = content[i + 1];
      if (next === undefined || next === " " || next === "\t") {
        return { key: content.slice(0, i).trim(), rest: content.slice(i + 1).trim() };
      }
    }
  }
  return undefined;
}

function parseScalar(text: string, options: YamlParseOptions): YamlValue {
  const value = text.trim();
  if (value === "" || NULLS.has(value)) return null;
  if (TRUES.has(value)) return true;
  if (FALSES.has(value)) return false;
  if (value === ".inf" || value === ".Inf" || value === ".INF" || value === "+.inf") return Infinity;
  if (value === "-.inf" || value === "-.Inf" || value === "-.INF") return -Infinity;
  if (value === ".nan" || value === ".NaN" || value === ".NAN") return NaN;
  if (INT_RE.test(value)) {
    const number = Number(value.replace(/_/g, ""));
    if (Number.isSafeInteger(number)) return number;
    return value;
  }
  const radixParse = (text: string, radix: number): number => {
    const negative = text.startsWith("-");
    const digits = text.replace(/^[+-]?0[xXoObB]/, "").replace(/_/g, "");
    const parsed = Number.parseInt(digits, radix);
    return negative ? -parsed : parsed;
  };
  if (HEX_RE.test(value)) return radixParse(value, 16);
  if (OCT_RE.test(value)) return radixParse(value, 8);
  if (BIN_RE.test(value)) return radixParse(value, 2);
  if (FLOAT_RE.test(value)) return Number(value.replace(/_/g, ""));
  if (options.parseDates && DATE_RE.test(value)) {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) return date.toISOString() as unknown as string;
  }
  return value;
}

function decodeDoubleQuoted(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (char !== "\\") {
      out += char;
      continue;
    }
    const next = text[++i];
    if (next === undefined) break;
    switch (next) {
      case "0":
        out += "\0";
        break;
      case "a":
        out += "\x07";
        break;
      case "b":
        out += "\b";
        break;
      case "t":
        out += "\t";
        break;
      case "n":
        out += "\n";
        break;
      case "v":
        out += "\v";
        break;
      case "f":
        out += "\f";
        break;
      case "r":
        out += "\r";
        break;
      case "e":
        out += "\x1b";
        break;
      case " ":
        out += " ";
        break;
      case '"':
        out += '"';
        break;
      case "/":
        out += "/";
        break;
      case "\\":
        out += "\\";
        break;
      case "N":
        out += "\u0085";
        break;
      case "_":
        out += "\u00a0";
        break;
      case "L":
        out += "\u2028";
        break;
      case "P":
        out += "\u2029";
        break;
      case "x":
      case "u":
      case "U": {
        const length = next === "x" ? 2 : next === "u" ? 4 : 8;
        const hex = text.slice(i + 1, i + 1 + length);
        if (!new RegExp(`^[0-9a-fA-F]{${length}}$`).test(hex)) {
          out += next;
          break;
        }
        out += String.fromCodePoint(parseInt(hex, 16));
        i += length;
        break;
      }
      case "\n":
        break;
      default:
        out += next;
    }
  }
  return out;
}

function parseQuoted(text: string, options: YamlParseOptions): { value: YamlValue; end: number } {
  const quote = text[0]!;
  let i = 1;
  let out = "";
  if (quote === "'") {
    while (i < text.length) {
      const char = text[i++]!;
      if (char === "'") {
        if (text[i] === "'") {
          out += "'";
          i++;
          continue;
        }
        return { value: out, end: i };
      }
      out += char;
    }
    throw new YAMLParseError("Unterminated single-quoted scalar", 1, 1);
  }
  while (i < text.length) {
    const char = text[i]!;
    if (char === '"') return { value: decodeDoubleQuoted(out), end: i + 1 };
    if (char === "\\") {
      out += char + (text[i + 1] ?? "");
      i += 2;
      continue;
    }
    out += char;
    i++;
  }
  throw new YAMLParseError("Unterminated double-quoted scalar", 1, 1);
}

function extractDecorators(text: string): { anchor?: string; tag?: string; rest: string } | undefined {
  let rest = text.trim();
  let anchor: string | undefined;
  let tag: string | undefined;
  for (;;) {
    if (rest.startsWith("&")) {
      const match = /^&([^\s]+)\s*/.exec(rest);
      if (!match) return undefined;
      anchor = match[1]!;
      rest = rest.slice(match[0].length);
      continue;
    }
    if (rest.startsWith("!")) {
      const match = /^(!{1,2}[^\s]*|!<[^>]+>)\s*/.exec(rest);
      if (!match) return undefined;
      tag = match[1]!;
      rest = rest.slice(match[0].length);
      continue;
    }
    break;
  }
  if (!anchor && !tag) return undefined;
  return { anchor, tag, rest };
}

function applyTag(tag: string, value: YamlValue): YamlValue {
  switch (tag) {
    case "!!str":
      return value === null ? "" : String(value);
    case "!!int":
      return typeof value === "number" ? Math.trunc(value) : Number.parseInt(String(value), 10);
    case "!!float":
      return Number(value);
    case "!!bool":
      return typeof value === "boolean" ? value : /^(?:true|yes|on)$/i.test(String(value));
    case "!!null":
      return null;
    case "!!seq":
      return Array.isArray(value) ? value : [value];
    case "!!map":
      return value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};
    default:
      return value;
  }
}

class Parser {
  private index = 0;
  private depth = 0;
  private maxDepthSeen = 0;
  private nodes = 0;
  private aliasCount = 0;
  private readonly anchors = new Map<string, YamlValue>();
  private readonly options: Required<Pick<YamlParseOptions, "maxDepth" | "maxAliases" | "maxNodes" | "uniqueKeys" | "parseDates">> &
    YamlParseOptions;

  constructor(
    private readonly lines: Line[],
    options: YamlParseOptions,
  ) {
    this.options = {
      maxDepth: options.maxDepth ?? 100,
      maxAliases: options.maxAliases ?? 1000,
      maxNodes: options.maxNodes ?? 1_000_000,
      uniqueKeys: options.uniqueKeys ?? false,
      parseDates: options.parseDates ?? false,
      ...options,
    };
  }

  get metrics(): { nodes: number; aliases: number; depth: number } {
    return { nodes: this.nodes, aliases: this.aliasCount, depth: this.maxDepthSeen };
  }

  atEnd(): boolean {
    this.skipIgnored();
    return this.index >= this.lines.length;
  }

  skipIgnored(): void {
    while (this.index < this.lines.length) {
      const line = this.lines[this.index]!;
      if (line.blank || line.comment) {
        this.index++;
        continue;
      }
      break;
    }
  }

  peek(): Line | undefined {
    this.skipIgnored();
    return this.lines[this.index];
  }

  private countNode(): void {
    if (++this.nodes > this.options.maxNodes) throw new YAMLParseError("Maximum node count exceeded", 1, 1);
  }

  private enter(line: Line): void {
    if (++this.depth > this.options.maxDepth) throw new YAMLParseError(`Maximum depth ${this.options.maxDepth} exceeded`, line.number, line.indent + 1);
    this.maxDepthSeen = Math.max(this.maxDepthSeen, this.depth);
  }

  private leave(): void {
    this.depth--;
  }

  parseDocument(): YamlValue {
    this.skipIgnored();
    if (this.index >= this.lines.length) return null;
    const first = this.lines[this.index]!;
    const value = this.parseBlock(first.indent);
    return value;
  }

  private parseBlock(indent: number): YamlValue {
    const line = this.peek();
    if (!line || line.indent < indent) return null;
    this.enter(line);
    let value: YamlValue;
    if (isSequenceLine(line)) value = this.parseSequence(line.indent);
    else if (splitKey(line.content)) value = this.parseMapping(line.indent);
    else value = this.parseInlineLine(line.indent);
    this.leave();
    return value;
  }

  private parseSequence(indent: number): YamlValue[] {
    const out: YamlValue[] = [];
    for (;;) {
      const line = this.peek();
      if (!line || line.indent !== indent || !isSequenceLine(line)) break;
      this.index++;
      this.countNode();
      const rest = line.content === "-" ? "" : line.content.slice(2).trim();
      if (rest === "") {
        const next = this.peek();
        if (next && next.indent > indent) out.push(this.parseBlock(next.indent));
        else out.push(null);
        continue;
      }
      const decorators = extractDecorators(rest);
      if (decorators && decorators.rest === "") {
        const next = this.peek();
        let nested: YamlValue = next && next.indent > indent ? this.parseBlock(next.indent) : null;
        if (decorators.tag) nested = applyTag(decorators.tag, nested);
        if (decorators.anchor) this.anchors.set(decorators.anchor, nested);
        out.push(nested);
        continue;
      }
      const itemIndent = line.indent + (line.content.length - rest.length);
      if (rest === "-" || rest.startsWith("- ")) {
        out.push(this.parseCompactSequence(rest, itemIndent));
        continue;
      }
      const keySplit = splitKey(rest);
      if (keySplit && !rest.startsWith("[") && !rest.startsWith("{")) {
        // Compact mapping inside a sequence item: "- key: value".
        out.push(this.parseCompactMapping(rest, itemIndent));
        continue;
      }
      out.push(this.parseInlineValue(rest, line, indent, true));
    }
    return out;
  }

  private parseCompactSequence(first: string, indent: number): YamlValue[] {
    const out: YamlValue[] = [];
    const parseItem = (text: string, line: Line, itemIndent: number): YamlValue => {
      this.countNode();
      if (text === "") {
        const next = this.peek();
        return next && next.indent > itemIndent ? this.parseBlock(next.indent) : null;
      }
      const keySplit = splitKey(text);
      if (keySplit && !text.startsWith("[") && !text.startsWith("{")) {
        return this.parseCompactMapping(text, itemIndent);
      }
      return this.parseInlineValue(text, line, itemIndent, true);
    };
    out.push(parseItem(first.slice(2).trim(), this.lines[this.index - 1]!, indent));
    for (;;) {
      const next = this.peek();
      if (!next || next.indent !== indent || !isSequenceLine(next)) break;
      this.index++;
      const rest = next.content === "-" ? "" : next.content.slice(2).trim();
      out.push(parseItem(rest, next, indent));
    }
    return out;
  }

  private parseCompactMapping(first: string, indent: number): YamlValue {
    const map: Record<string, YamlValue> = {};
    const keySplit = splitKey(first)!;
    this.assign(map, keySplit.key, keySplit.rest, indent, true);
    for (;;) {
      const line = this.peek();
      if (!line || line.indent < indent) break;
      if (line.indent !== indent || isSequenceLine(line)) break;
      const split = splitKey(line.content);
      if (!split) break;
      this.index++;
      this.assign(map, split.key, split.rest, indent, false);
    }
    return map;
  }

  private parseMapping(indent: number): Record<string, YamlValue> {
    const map: Record<string, YamlValue> = {};
    for (;;) {
      const line = this.peek();
      if (!line || line.indent !== indent || isSequenceLine(line)) break;
      const split = splitKey(line.content);
      if (!split) break;
      this.index++;
      this.assign(map, split.key, split.rest, indent, false);
    }
    return map;
  }

  private assign(map: Record<string, YamlValue>, rawKey: string, rest: string, indent: number, firstInCompact: boolean): void {
    const key = this.parseKey(rawKey);
    if (key === "<<") {
      const merge = this.parseValueForRest(rest, indent);
      const sources = Array.isArray(merge) ? merge : [merge];
      for (const source of sources) {
        if (source !== null && typeof source === "object" && !Array.isArray(source)) {
          for (const [mergeKey, mergeValue] of Object.entries(source)) {
            if (!(mergeKey in map)) Object.defineProperty(map, mergeKey, { value: mergeValue, writable: true, enumerable: true, configurable: true });
          }
        }
      }
      return;
    }
    if (this.options.uniqueKeys && Object.prototype.hasOwnProperty.call(map, key)) {
      throw new YAMLParseError(`Duplicate key "${key}"`, this.lines[this.index - 1]?.number ?? 1, indent + 1);
    }
    const value = this.parseValueForRest(rest, indent);
    Object.defineProperty(map, key, { value, writable: true, enumerable: true, configurable: true });
    if (firstInCompact && value === null) {
      // Nothing else to do; compact mappings may legitimately be null.
    }
  }

  private parseKey(raw: string): string {
    if (raw.startsWith('"')) {
      const parsed = parseQuoted(raw, this.options);
      return String(parsed.value);
    }
    if (raw.startsWith("'")) {
      const parsed = parseQuoted(raw, this.options);
      return String(parsed.value);
    }
    return raw;
  }

  private parseValueForRest(rest: string, indent: number): YamlValue {
    if (rest === "") {
      const next = this.peek();
      if (next && next.indent > indent) return this.parseBlock(next.indent);
      return null;
    }
    const decorators = extractDecorators(rest);
    if (decorators && decorators.rest === "") {
      const next = this.peek();
      let nested: YamlValue = next && next.indent > indent ? this.parseBlock(next.indent) : null;
      if (decorators.tag) nested = applyTag(decorators.tag, nested);
      if (decorators.anchor) this.anchors.set(decorators.anchor, nested);
      return nested;
    }
    const line = this.lines[this.index - 1]!;
    return this.parseInlineValue(rest, line, indent, false);
  }

  private parseInlineLine(indent: number): YamlValue {
    const line = this.lines[this.index]!;
    this.index++;
    return this.parseInlineValue(line.content, line, indent, false);
  }

  private parseInlineValue(text: string, line: Line, indent: number, inSequence: boolean): YamlValue {
    this.countNode();
    let value = text.trim();
    let tag: string | undefined;
    let anchor: string | undefined;

    for (;;) {
      if (value.startsWith("&")) {
        const match = /^&([^\s]+)\s*/.exec(value);
        if (match) {
          anchor = match[1]!;
          value = value.slice(match[0].length);
          continue;
        }
      }
      if (value.startsWith("!")) {
        const match = /^(!{1,2}[^\s]*|!<[^>]+>)\s*/.exec(value);
        if (match) {
          tag = match[1]!;
          value = value.slice(match[0].length);
          continue;
        }
      }
      break;
    }

    if (value.startsWith("*")) {
      const name = value.slice(1).trim();
      if (++this.aliasCount > this.options.maxAliases) {
        throw new YAMLParseError(`Maximum alias count ${this.options.maxAliases} exceeded`, line.number, indent + 1);
      }
      const target = this.anchors.get(name);
      if (target === undefined) throw new YAMLParseError(`Unknown alias "*${name}"`, line.number, indent + 1);
      const cloned = structuredClone(target);
      return tag ? applyTag(tag, cloned) : cloned;
    }

    if (value.startsWith("|") || value.startsWith(">")) {
      const block = this.parseBlockScalar(value, indent, line);
      if (anchor) this.anchors.set(anchor, block);
      return tag ? applyTag(tag, block) : block;
    }

    let parsed: YamlValue;
    if (value.startsWith("[") || value.startsWith("{")) {
      const collected = this.collectFlow(value, line);
      parsed = new FlowParser(collected.text, this.options, (name) => {
        const target = this.anchors.get(name);
        if (target === undefined) throw new YAMLParseError(`Unknown alias "*${name}"`, line.number, indent + 1);
        if (++this.aliasCount > this.options.maxAliases) throw new YAMLParseError("Maximum alias count exceeded", line.number, 1);
        return structuredClone(target);
      }).parse();
    } else if (value.startsWith('"')) {
      parsed = parseQuoted(value, this.options).value;
    } else if (value.startsWith("'")) {
      parsed = parseQuoted(value, this.options).value;
    } else {
      parsed = parseScalar(value, this.options);
    }
    if (anchor) this.anchors.set(anchor, parsed);
    return tag ? applyTag(tag, parsed) : parsed;
  }

  private collectFlow(first: string, line: Line): { text: string } {
    let text = first;
    let depth = 0;
    let single = false;
    let double = false;
    const update = () => {
      for (let i = 0; i < text.length; i++) {
        const char = text[i]!;
        if (char === "'" && !double) {
          if (single && text[i + 1] === "'") {
            i++;
            continue;
          }
          single = !single;
        } else if (char === '"' && !single) {
          if (double && text[i - 1] === "\\") continue;
          double = !double;
        } else if (!single && !double) {
          if (char === "[" || char === "{") depth++;
          else if (char === "]" || char === "}") depth--;
        }
      }
    };
    update();
    while (depth > 0 && this.index < this.lines.length) {
      const next = this.lines[this.index]!;
      this.index++;
      text += `\n${next.content}`;
      single = false;
      double = false;
      update();
    }
    if (depth !== 0) throw new YAMLParseError("Unterminated flow collection", line.number, line.indent + 1);
    return { text };
  }

  private parseBlockScalar(header: string, indent: number, line: Line): string {
    const style = header[0]!;
    let chomp: "clip" | "strip" | "keep" = "clip";
    let explicitIndent = 0;
    for (const char of header.slice(1)) {
      if (char === "-") chomp = "strip";
      else if (char === "+") chomp = "keep";
      else if (char >= "1" && char <= "9") explicitIndent = Number(char);
      else if (char === "#") break;
      else if (char !== " ") throw new YAMLParseError("Invalid block scalar header", line.number, indent + 1);
    }
    const collected: string[] = [];
    let contentIndent = explicitIndent ? indent + explicitIndent : -1;
    while (this.index < this.lines.length) {
      const next = this.lines[this.index]!;
      if (next.blank) {
        collected.push("");
        this.index++;
        continue;
      }
      if (next.indent <= indent) break;
      if (contentIndent === -1) contentIndent = next.indent;
      if (next.indent < contentIndent) break;
      collected.push(next.raw.slice(contentIndent));
      this.index++;
    }
    while (collected.length && collected[collected.length - 1] === "") collected.pop();
    let text: string;
    if (style === "|") {
      text = collected.join("\n");
    } else {
      let out = "";
      let previousBlank = true;
      let moreIndented = false;
      for (let i = 0; i < collected.length; i++) {
        const current = collected[i]!;
        const isBlank = current.trim() === "";
        const startsIndented = /^[ \t]/.test(current);
        if (i === 0) out = current;
        else if (isBlank) {
          out += "\n";
          previousBlank = true;
          continue;
        } else if (previousBlank || moreIndented || startsIndented) out += current;
        else out += ` ${current}`;
        previousBlank = false;
        moreIndented = startsIndented;
      }
      text = out;
    }
    if (chomp === "clip") return text === "" ? "" : `${text}\n`;
    if (chomp === "keep") return `${text}\n`;
    return text;
  }
}

class FlowParser {
  private pos = 0;
  constructor(
    private readonly text: string,
    private readonly options: YamlParseOptions,
    private readonly resolveAlias: (name: string) => YamlValue,
  ) {}

  parse(): YamlValue {
    const value = this.value();
    this.skip();
    if (this.pos < this.text.length) throw new YAMLParseError("Unexpected trailing characters in flow collection", 1, this.pos + 1);
    return value;
  }

  private skip(): void {
    for (;;) {
      const char = this.text[this.pos];
      if (char === " " || char === "\t" || char === "\n" || char === "\r") {
        this.pos++;
        continue;
      }
      if (char === "#") {
        while (this.pos < this.text.length && this.text[this.pos] !== "\n") this.pos++;
        continue;
      }
      return;
    }
  }

  private value(): YamlValue {
    this.skip();
    const char = this.text[this.pos];
    if (char === undefined) return null;
    if (char === "[") return this.array();
    if (char === "{") return this.object();
    if (char === '"' || char === "'") return this.quoted();
    if (char === "*") {
      const match = /^\*([^\s,\]}]+)/.exec(this.text.slice(this.pos));
      if (!match) throw new YAMLParseError("Invalid alias", 1, this.pos + 1);
      this.pos += match[0].length;
      return this.resolveAlias(match[1]!);
    }
    return parseScalar(this.plain(), this.options);
  }

  private quoted(): YamlValue {
    const quote = this.text[this.pos]!;
    let i = this.pos + 1;
    let out = "";
    while (i < this.text.length) {
      const char = this.text[i++]!;
      if (char === quote) {
        if (quote === "'" && this.text[i] === "'") {
          out += "'";
          i++;
          continue;
        }
        this.pos = i;
        return quote === '"' ? decodeDoubleQuoted(out) : out;
      }
      if (quote === '"' && char === "\\") {
        out += char + (this.text[i] ?? "");
        i++;
        continue;
      }
      out += char;
    }
    throw new YAMLParseError("Unterminated quoted scalar", 1, this.pos + 1);
  }

  private plain(): string {
    const start = this.pos;
    while (this.pos < this.text.length) {
      const char = this.text[this.pos]!;
      if (char === "," || char === "]" || char === "}" || char === "\n") break;
      if (char === ":" && /[\s,\]}]/.test(this.text[this.pos + 1] ?? " ")) break;
      this.pos++;
    }
    return this.text.slice(start, this.pos).trim();
  }

  private array(): YamlValue[] {
    this.pos++;
    const out: YamlValue[] = [];
    for (;;) {
      this.skip();
      if (this.text[this.pos] === "]") {
        this.pos++;
        return out;
      }
      out.push(this.value());
      this.skip();
      if (this.text[this.pos] === ",") {
        this.pos++;
        continue;
      }
      if (this.text[this.pos] === "]") {
        this.pos++;
        return out;
      }
      throw new YAMLParseError("Expected ',' or ']' in flow sequence", 1, this.pos + 1);
    }
  }

  private object(): Record<string, YamlValue> {
    this.pos++;
    const out: Record<string, YamlValue> = {};
    for (;;) {
      this.skip();
      if (this.text[this.pos] === "}") {
        this.pos++;
        return out;
      }
      const key = this.value();
      this.skip();
      if (this.text[this.pos] !== ":") throw new YAMLParseError("Expected ':' in flow mapping", 1, this.pos + 1);
      this.pos++;
      const value = this.value();
      Object.defineProperty(out, String(key), { value, writable: true, enumerable: true, configurable: true });
      this.skip();
      if (this.text[this.pos] === ",") {
        this.pos++;
        continue;
      }
      if (this.text[this.pos] === "}") {
        this.pos++;
        return out;
      }
      throw new YAMLParseError("Expected ',' or '}' in flow mapping", 1, this.pos + 1);
    }
  }
}

function splitDocuments(source: string): string[] {
  const lines = source.split(/\r?\n/);
  const docs: string[] = [];
  let current: string[] = [];
  let started = false;
  for (const line of lines) {
    if (/^---(?:\s|$)/.test(line)) {
      if (started && current.some((item) => item.trim() !== "")) docs.push(current.join("\n"));
      current = [];
      started = true;
      const rest = line.slice(3).trim();
      if (rest) current.push(rest);
      continue;
    }
    if (/^\.\.\.(?:\s|$)/.test(line)) {
      if (started && current.some((item) => item.trim() !== "")) docs.push(current.join("\n"));
      current = [];
      started = false;
      continue;
    }
    if (/^%/.test(line) && !started) continue;
    current.push(line);
    started = true;
  }
  if (current.some((item) => item.trim() !== "")) docs.push(current.join("\n"));
  return docs;
}

function parseDocumentText(source: string, options: YamlParseOptions): { value: YamlValue; metrics: Parser["metrics"] } {
  const lines = splitLines(source);
  const parser = new Parser(lines, options);
  const value = parser.parseDocument();
  if (!parser.atEnd()) {
    const line = parser.peek()!;
    throw new YAMLParseError(`Unexpected content "${line.content}"`, line.number, line.indent + 1);
  }
  return { value, metrics: parser.metrics };
}

/** Parse a single YAML document. */
export function parse<T = YamlValue>(source: string, options: YamlParseOptions = {}): T {
  const maxLength = options.maxLength ?? 64 * 1024 * 1024;
  if (source.length > maxLength) throw new YAMLParseError(`Input exceeds ${maxLength} characters`, 1, 1);
  const docs = splitDocuments(source);
  if (docs.length === 0) return null as T;
  return parseDocumentText(docs[0]!, options).value as T;
}

/** Parse every document in a YAML stream. */
export function parseAll<T = YamlValue>(source: string, options: YamlParseOptions = {}): T[] {
  const maxLength = options.maxLength ?? 64 * 1024 * 1024;
  if (source.length > maxLength) throw new YAMLParseError(`Input exceeds ${maxLength} characters`, 1, 1);
  return splitDocuments(source).map((doc) => parseDocumentText(doc, options).value as T);
}

/** Parse with node/alias/depth statistics. */
export function parseWithInfo<T = YamlValue>(source: string, options: YamlParseOptions = {}): YamlParseInfo<T> {
  const docs = splitDocuments(source);
  if (docs.length === 0) return { value: null as T, documents: 0, nodes: 0, aliases: 0, depth: 0 };
  const result = parseDocumentText(docs[0]!, options);
  return { value: result.value as T, documents: docs.length, ...result.metrics };
}

/** Alias for `parse`, matching js-yaml. */
export const load = parse;

const PLAIN_SAFE = /^[A-Za-z_/][A-Za-z0-9_./-]*$/;
const RESERVED = /^(?:true|false|null|~|\.inf|\.nan|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)$/i;

function scalarToString(value: unknown, options: YamlStringifyOptions, depth: number): string {
  if (value === null || value === undefined) return options.nullStr ?? "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    if (Number.isNaN(value)) return ".nan";
    if (value === Infinity) return ".inf";
    if (value === -Infinity) return "-.inf";
    return String(value);
  }
  if (value instanceof Date) return value.toISOString();
  const text = String(value);
  if (text === "") return '""';
  if (text.includes("\n")) {
    const chomp = text.endsWith("\n") ? "|" : "|-";
    const body = text.replace(/\n$/, "").split("\n").map((line) => `${" ".repeat((options.indent ?? 2) * Math.max(1, depth))}${line}`).join("\n");
    return `${chomp}\n${body}`;
  }
  if (!options.forceQuotes && PLAIN_SAFE.test(text) && !RESERVED.test(text)) return text;
  const quote = options.quote ?? '"';
  if (quote === "'") return `'${text.replace(/'/g, "''")}'`;
  return `"${text.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\t/g, "\\t")}"`;
}

function stringifyValue(value: unknown, options: YamlStringifyOptions, depth: number, seen: Set<object>): string {
  const indentSize = options.indent ?? 2;
  const pad = " ".repeat(indentSize * depth);
  const flowLevel = options.flowLevel ?? Number.POSITIVE_INFINITY;
  if (value === null || value === undefined || typeof value !== "object") {
    return scalarToString(value, options, Math.max(1, depth));
  }
  if (seen.has(value as object)) throw new TypeError("Converting circular structure to YAML");
  seen.add(value as object);
  let out: string;
  if (Array.isArray(value)) {
    if (value.length === 0) out = "[]";
    else if (depth >= flowLevel) {
      out = `[${value.map((item) => (item !== null && typeof item === "object" ? stringifyValue(item, options, depth + 1, seen) : scalarToString(item, options, depth + 1))).join(", ")}]`;
    } else {
      const lines: string[] = [];
      for (const item of value) {
        if (item !== null && typeof item === "object") {
          const empty = Array.isArray(item) ? item.length === 0 : Object.keys(item).length === 0;
          if (empty || depth + 1 >= flowLevel) {
            lines.push(`${pad}- ${stringifyValue(item, options, depth + 1, seen)}`);
          } else {
            lines.push(`${pad}-\n${stringifyValue(item, options, depth + 1, seen)}`);
          }
        } else {
          const rendered = scalarToString(item, options, depth + 1);
          lines.push(`${pad}- ${rendered}`);
        }
      }
      out = lines.join("\n");
    }
  } else {
    const record = value as Record<string, unknown>;
    let keys = Object.keys(record);
    if (options.sortKeys) keys = keys.sort();
    if (keys.length === 0) out = "{}";
    else if (depth >= flowLevel) {
      out = `{${keys
        .map((key) => `${scalarToString(key, { ...options, forceQuotes: false }, depth)}: ${stringifyValue(record[key], options, depth + 1, seen)}`)
        .join(", ")}}`;
    } else {
      const lines: string[] = [];
      for (const key of keys) {
        const keyText = scalarToString(key, { ...options, forceQuotes: false }, depth);
        const child = record[key];
        if (child !== null && typeof child === "object") {
          const empty = Array.isArray(child) ? child.length === 0 : Object.keys(child).length === 0;
          if (empty || depth + 1 >= flowLevel) lines.push(`${pad}${keyText}: ${stringifyValue(child, options, depth + 1, seen)}`);
          else lines.push(`${pad}${keyText}:\n${stringifyValue(child, options, depth + 1, seen)}`);
        } else {
          lines.push(`${pad}${keyText}: ${scalarToString(child, options, depth + 1)}`);
        }
      }
      out = lines.join("\n");
    }
  }
  seen.delete(value as object);
  return out;
}

/** Serialise a value as YAML. */
export function stringify(value: unknown, options: YamlStringifyOptions = {}): string {
  const text = stringifyValue(value, options, 0, new Set());
  const prefix = options.explicitStart ? "---\n" : "";
  return `${prefix}${text}\n`;
}

/** Alias for `stringify`, matching js-yaml. */
export const dump = stringify;

export interface YamlDocument<T = YamlValue> {
  contents: T;
  errors: YAMLParseError[];
  toJS(): T;
  toString(): string;
}

/** Minimal document wrapper compatible with common `yaml` usage. */
export function parseDocument<T = YamlValue>(source: string, options: YamlParseOptions = {}): YamlDocument<T> {
  try {
    const contents = parse<T>(source, options);
    return {
      contents,
      errors: [],
      toJS: () => contents,
      toString: () => stringify(contents as unknown),
    };
  } catch (error) {
    if (error instanceof YAMLParseError) {
      return { contents: null as T, errors: [error], toJS: () => null as T, toString: () => source };
    }
    throw error;
  }
}

export const YAML = { parse, parseAll, parseWithInfo, stringify, load, dump, parseDocument, YAMLParseError };
export default YAML;
