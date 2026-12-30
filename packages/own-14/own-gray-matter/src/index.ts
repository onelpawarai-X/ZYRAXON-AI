// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * `@zyraxon-ai/own-gray-matter` — front-matter extraction for Markdown and text.
 *
 * Supports YAML (default), JSON and TOML front matter, custom delimiters,
 * excerpts, stringify/read helpers and caller-supplied engines. The YAML engine
 * is our own parser, so alias expansion and depth limits apply.
 */

import { readFileSync } from "node:fs";
import { parse as parseYaml, stringify as stringifyYaml, type YamlParseOptions } from "@zyraxon-ai/own-yaml";

export type MatterLanguage = "yaml" | "json" | "toml" | "javascript";

export interface MatterOptions {
  /** Opening delimiter, or [open, close]. Defaults to "---". */
  delims?: string | [string, string];
  /** Front-matter language. Defaults to "yaml". */
  language?: MatterLanguage;
  /** Extract an excerpt. `true` uses `---` as the separator. */
  excerpt?: boolean | ((file: MatterFile, options: MatterOptions) => string | undefined);
  excerpt_separator?: string;
  /** Custom engines by language. */
  engines?: Partial<Record<MatterLanguage, (input: string) => unknown>>;
  /** Extra YAML parser options. */
  yaml?: YamlParseOptions;
  /** Throw when the opening delimiter is not closed. Defaults to true. */
  strict?: boolean;
}

export interface MatterFile<T extends Record<string, unknown> = Record<string, unknown>> {
  data: T;
  content: string;
  excerpt?: string;
  empty: string;
  orig: string;
  language: string;
  matter: string;
  stringify(data?: T, options?: MatterStringifyOptions): string;
}

export interface MatterStringifyOptions {
  delims?: string | [string, string];
  language?: MatterLanguage;
  yaml?: { indent?: number; sortKeys?: boolean };
}

export class MatterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MatterError";
  }
}

const UNSAFE_KEYS = new Set(["__proto__", "prototype", "constructor"]);

function safeObject(entries: Iterable<[string, unknown]>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of entries) {
    if (UNSAFE_KEYS.has(key)) continue;
    Object.defineProperty(out, key, { value, writable: true, enumerable: true, configurable: true });
  }
  return out;
}

function unquote(value: string): string {
  const text = value.trim();
  if (text.length >= 2 && ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'")))) {
    return text.slice(1, -1);
  }
  return text;
}

function splitTopLevel(text: string, separator: string): string[] {
  const parts: string[] = [];
  let current = "";
  let depth = 0;
  let quote = "";
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (quote) {
      current += char;
      if (char === quote && text[i - 1] !== "\\") quote = "";
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      current += char;
      continue;
    }
    if (char === "[" || char === "{") depth++;
    if (char === "]" || char === "}") depth--;
    if (char === separator && depth === 0) {
      parts.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  parts.push(current);
  return parts;
}

function parseTomlValue(raw: string): unknown {
  const value = raw.trim();
  if (value === "") return "";
  if (value === "true") return true;
  if (value === "false") return false;
  if (value.startsWith('"')) {
    try {
      return JSON.parse(value);
    } catch {
      return unquote(value);
    }
  }
  if (value.startsWith("'")) return unquote(value);
  if (value.startsWith("[")) {
    const inner = value.slice(1, value.endsWith("]") ? -1 : undefined);
    return splitTopLevel(inner, ",").map((item) => item.trim()).filter((item) => item !== "").map(parseTomlValue);
  }
  if (value.startsWith("{")) {
    const inner = value.slice(1, value.endsWith("}") ? -1 : undefined);
    const out: Record<string, unknown> = {};
    for (const part of splitTopLevel(inner, ",")) {
      const eq = part.indexOf("=");
      if (eq === -1) continue;
      const key = unquote(part.slice(0, eq));
      if (UNSAFE_KEYS.has(key)) continue;
      Object.defineProperty(out, key, { value: parseTomlValue(part.slice(eq + 1)), writable: true, enumerable: true, configurable: true });
    }
    return out;
  }
  if (/^[-+]?\d[\d_]*$/.test(value)) return Number(value.replace(/_/g, ""));
  if (/^[-+]?0x[0-9a-fA-F_]+$/.test(value)) return Number.parseInt(value.replace(/_/g, ""), 16);
  if (/^[-+]?0o[0-7_]+$/.test(value)) return Number.parseInt(value.replace(/_/g, ""), 8);
  if (/^[-+]?0b[01_]+$/.test(value)) return Number.parseInt(value.replace(/_/g, ""), 2);
  if (/^[-+]?(?:\d+\.\d*|\.\d+|\d+)(?:[eE][-+]?\d+)?$/.test(value)) return Number(value.replace(/_/g, ""));
  return value;
}

/** Parse the TOML subset used by front matter. */
export function parseToml(input: string): Record<string, unknown> {
  const root: Record<string, unknown> = {};
  let current: Record<string, unknown> = root;
  const lines = input.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i]!.trim();
    if (line === "" || line.startsWith("#")) continue;
    if (line.startsWith("[[")) throw new MatterError("TOML arrays of tables are not supported");
    if (line.startsWith("[")) {
      if (!line.endsWith("]")) throw new MatterError("Unterminated TOML table header");
      const parts = line.slice(1, -1).trim().split(".");
      let node = root;
      for (const part of parts) {
        const key = unquote(part);
        if (UNSAFE_KEYS.has(key)) throw new MatterError(`Unsafe TOML key "${key}"`);
        const existing = node[key];
        if (existing === undefined) {
          const child: Record<string, unknown> = {};
          Object.defineProperty(node, key, { value: child, writable: true, enumerable: true, configurable: true });
          node = child;
        } else if (existing !== null && typeof existing === "object" && !Array.isArray(existing)) node = existing as Record<string, unknown>;
        else throw new MatterError(`TOML key conflict at "${line}"`);
      }
      current = node;
      continue;
    }
    const eq = line.indexOf("=");
    if (eq === -1) throw new MatterError(`Invalid TOML line: ${line}`);
    const keyPath = splitTopLevel(line.slice(0, eq), ".").map(unquote);
    let rawValue = line.slice(eq + 1).trim();
    // Multi-line basic strings.
    if (rawValue.startsWith('"""') && !rawValue.slice(3).includes('"""')) {
      let collected = rawValue.slice(3);
      while (++i < lines.length) {
        const next = lines[i]!;
        if (next.includes('"""')) {
          collected += `\n${next.slice(0, next.indexOf('"""'))}`;
          break;
        }
        collected += `\n${next}`;
      }
      rawValue = JSON.stringify(collected);
    }
    const value = parseTomlValue(rawValue);
    let node = current;
    for (let p = 0; p < keyPath.length - 1; p++) {
      const part = keyPath[p]!;
      if (UNSAFE_KEYS.has(part)) throw new MatterError(`Unsafe TOML key "${part}"`);
      const existing = node[part];
      if (existing === undefined) {
        const child: Record<string, unknown> = {};
        Object.defineProperty(node, part, { value: child, writable: true, enumerable: true, configurable: true });
        node = child;
      } else if (existing !== null && typeof existing === "object" && !Array.isArray(existing)) node = existing as Record<string, unknown>;
      else throw new MatterError(`TOML key conflict at "${line}"`);
    }
    const last = keyPath[keyPath.length - 1]!;
    if (UNSAFE_KEYS.has(last)) throw new MatterError(`Unsafe TOML key "${last}"`);
    Object.defineProperty(node, last, { value, writable: true, enumerable: true, configurable: true });
  }
  return root;
}

function tomlScalar(value: unknown): string {
  if (value === null || value === undefined) return '""';
  if (typeof value === "boolean" || typeof value === "number") return String(value);
  if (Array.isArray(value)) return `[${value.map(tomlScalar).join(", ")}]`;
  return JSON.stringify(String(value));
}

/** Serialise a flat/nested object as TOML. */
export function stringifyToml(value: Record<string, unknown>): string {
  const blocks: string[] = [];
  const emit = (object: Record<string, unknown>, prefix: string): void => {
    const scalars: string[] = [];
    const children: Array<[string, Record<string, unknown>]> = [];
    for (const [key, child] of Object.entries(object)) {
      if (child !== null && typeof child === "object" && !Array.isArray(child)) {
        children.push([key, child as Record<string, unknown>]);
      } else {
        scalars.push(`${key} = ${tomlScalar(child)}`);
      }
    }
    const lines: string[] = [];
    if (prefix) lines.push(`[${prefix}]`);
    lines.push(...scalars);
    if (lines.length) blocks.push(lines.join("\n"));
    for (const [key, child] of children) emit(child, prefix ? `${prefix}.${key}` : key);
  };
  emit(value, "");
  return blocks.join("\n\n");
}

export const engines: Record<MatterLanguage, (input: string, options?: MatterOptions) => unknown> = {
  yaml: (input, options) => parseYaml(input, options?.yaml ?? {}),
  json: (input) => JSON.parse(input),
  toml: (input) => parseToml(input),
  javascript: () => {
    throw new MatterError("The javascript engine is disabled for security; use yaml, json or toml");
  },
};

function normalizeDelims(delims: MatterOptions["delims"]): [string, string] {
  if (Array.isArray(delims)) return [delims[0], delims[1] ?? delims[0]];
  const value = delims ?? "---";
  return [value, value];
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Extract front matter from a string. */
export function matter<T extends Record<string, unknown> = Record<string, unknown>>(
  input: string,
  options: MatterOptions = {},
): MatterFile<T> {
  if (typeof input !== "string") throw new TypeError("gray-matter expects a string");
  const [open, close] = normalizeDelims(options.delims);
  const language = options.language ?? "yaml";
  const orig = input;
  const text = input.replace(/^\ufeff/, "");

  let data: Record<string, unknown> = {};
  let content = text;
  let matterText = "";
  let empty = "";

  if (text.startsWith(open) && (text.length === open.length || /[\s]/.test(text[open.length] ?? ""))) {
    const afterOpen = text.indexOf("\n");
    const bodyStart = afterOpen === -1 ? text.length : afterOpen + 1;
    let bodyEnd = -1;
    let contentStart = -1;
    if (text.startsWith(close, bodyStart)) {
      bodyEnd = bodyStart;
      const afterClose = bodyStart + close.length;
      contentStart = text[afterClose] === "\r" && text[afterClose + 1] === "\n" ? afterClose + 2 : text[afterClose] === "\n" ? afterClose + 1 : afterClose;
    } else {
      const closeIndex = text.indexOf(`\n${close}`, bodyStart);
      if (closeIndex !== -1) {
        bodyEnd = closeIndex;
        const afterClose = closeIndex + 1 + close.length;
        contentStart = text[afterClose] === "\r" && text[afterClose + 1] === "\n" ? afterClose + 2 : text[afterClose] === "\n" ? afterClose + 1 : afterClose;
      } else if (options.strict !== false) {
        throw new MatterError(`Missing closing delimiter "${close}"`);
      }
    }
    if (bodyEnd !== -1) {
      matterText = text.slice(bodyStart, bodyEnd);
      empty = matterText;
      content = text.slice(contentStart);
      const engine = options.engines?.[language] ?? engines[language];
      if (!engine) throw new MatterError(`Unknown front-matter language "${language}"`);
      const parsed = matterText.trim() === "" ? {} : engine(matterText, options);
      data = parsed !== null && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
    }
  } else if (options.strict) {
    throw new MatterError(`Missing opening delimiter "${open}"`);
  }

  let excerpt: string | undefined;
  if (typeof options.excerpt === "function") excerpt = options.excerpt({ data, content, excerpt: undefined, empty, orig, language, matter: matterText, stringify: () => "" }, options);
  else if (options.excerpt) {
    const separator = options.excerpt_separator ?? "---";
    const index = content.indexOf(separator);
    if (index !== -1) {
      excerpt = content.slice(0, index).trim();
      content = content.slice(index + separator.length).replace(/^\r?\n/, "");
    }
  }

  const file: MatterFile<T> = {
    data: safeObject(Object.entries(data)) as T,
    content,
    excerpt,
    empty,
    orig,
    language: matterText === "" ? "" : language,
    matter: matterText,
    stringify(next?: T, stringifyOptions?: MatterStringifyOptions): string {
      return stringify(file.content, next ?? file.data, {
        ...stringifyOptions,
        delims: stringifyOptions?.delims ?? options.delims,
        language: stringifyOptions?.language ?? (language === "javascript" ? "yaml" : language),
      });
    },
  };
  return file;
}

function renderFrontMatter(data: Record<string, unknown>, language: MatterLanguage, options: MatterStringifyOptions): string {
  if (language === "json") return JSON.stringify(data, null, 2);
  if (language === "toml") return stringifyToml(data);
  return stringifyYaml(data, options.yaml).replace(/\n$/, "");
}

/** Serialise front matter and content into a document. */
export function stringify(file: string | MatterFile, data: Record<string, unknown> = {}, options: MatterStringifyOptions = {}): string {
  const [open, close] = normalizeDelims(options.delims);
  const language = options.language ?? "yaml";
  let content: string;
  if (typeof file === "string") content = file;
  else content = file.content;
  const body = renderFrontMatter(data, language, options);
  const suffix = content === "" ? "" : content.startsWith("\n") ? content : `\n${content}`;
  return `${open}\n${body}\n${close}${suffix}`;
}

/** True when the string starts with front matter. */
export function test(input: string, options: Pick<MatterOptions, "delims"> = {}): boolean {
  const [open] = normalizeDelims(options.delims);
  return input.replace(/^\ufeff/, "").startsWith(open);
}

/** Read a file from disk and extract its front matter. */
export function read<T extends Record<string, unknown> = Record<string, unknown>>(
  file: string,
  options: MatterOptions & { encoding?: BufferEncoding } = {},
): MatterFile<T> {
  return matter<T>(readFileSync(file, options.encoding ?? "utf8"), options);
}

/** No-op cache hook retained for API compatibility. */
export function clearCache(): void {}

export default matter;
