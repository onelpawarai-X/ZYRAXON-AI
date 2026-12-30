// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * `@zyraxon-ai/own-dotenv` — `.env` file parser and loader.
 *
 * Handles `export` prefixes, comments, single/double quoted values, multiline
 * quoted values, escape sequences and `${VAR}` / `${VAR:-default}` expansion.
 * Values never overwrite existing environment variables unless `override` is
 * set, and prototype-polluting keys are ignored.
 */

import { readFileSync, existsSync } from "node:fs";
import { resolve as resolvePath } from "node:path";

export interface DotenvParseOptions {
  /** Environment used to resolve `${VAR}` references. Defaults to `process.env`. */
  processEnv?: Record<string, string | undefined>;
  /** Expand `${VAR}` references inside values. Defaults to true. */
  expand?: boolean;
  /** Emit redacted diagnostics to stderr. */
  debug?: boolean;
  /** Maximum file size in bytes. Defaults to 10 MiB. */
  maxSize?: number;
  /** Maximum expansion depth. Defaults to 10. */
  maxDepth?: number;
}

export interface DotenvConfigOptions extends DotenvParseOptions {
  path?: string | string[];
  encoding?: BufferEncoding;
  override?: boolean;
  quiet?: boolean;
  /** Custom file system reader, useful for virtual file systems. */
  readFile?: (path: string, encoding: BufferEncoding) => string;
  /** Called with the path and any error, including ENOENT. */
  onError?: (error: Error, path: string) => void;
}

export interface DotenvConfigOutput {
  parsed: Record<string, string>;
  error?: Error;
}

export interface DotenvConfigOutputAll extends DotenvConfigOutput {
  /** Every file that was read. */
  loaded: string[];
}

const UNSAFE_KEYS = new Set(["__proto__", "prototype", "constructor"]);
const KEY_RE = /^\s*(?:export\s+)?([\w.-]+)\s*(?:=|:)\s*(.*)?$/;
const EXPAND_RE = /\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g;

export class DotenvError extends Error {
  readonly code: string;
  constructor(message: string, code = "DOTENV_ERROR") {
    super(message);
    this.name = "DotenvError";
    this.code = code;
  }
}

function unescapeDoubleQuoted(value: string): string {
  return value.replace(/\\([nrtbf"'\\$])/g, (_match, char: string) => {
    switch (char) {
      case "n":
        return "\n";
      case "r":
        return "\r";
      case "t":
        return "\t";
      case "b":
        return "\b";
      case "f":
        return "\f";
      default:
        return char;
    }
  });
}

function parseQuoted(raw: string, start: number, maxSize: number): { value: string; end: number } | undefined {
  const quote = raw[start];
  let out = "";
  let i = start + 1;
  while (i < raw.length) {
    const char = raw[i]!;
    if (char === "\\" && quote !== "'") {
      const next = raw[i + 1];
      if (next === undefined) break;
      out += `\\${next}`;
      i += 2;
      continue;
    }
    if (char === quote) return { value: out, end: i + 1 };
    out += char;
    i++;
    if (out.length > maxSize) throw new DotenvError("Quoted value exceeds maxSize", "DOTENV_MAX_SIZE");
  }
  // Unterminated quotes run to end-of-line (dotenv tolerates this).
  return { value: out, end: raw.length };
}

function cleanValue(raw: string, maxSize: number): string {
  const value = raw.trim();
  if (value === "") return "";
  const quote = value[0];
  if (quote === '"' || quote === "'" || quote === "`") {
    const parsed = parseQuoted(value, 0, maxSize);
    if (!parsed) return value;
    const body = quote === '"' ? unescapeDoubleQuoted(parsed.value) : parsed.value;
    return body;
  }
  // Unquoted: strip an inline comment introduced by whitespace + '#'.
  const comment = value.search(/\s#/);
  return (comment === -1 ? value : value.slice(0, comment)).trim();
}

export function expandValue(
  value: string,
  env: Record<string, string | undefined>,
  depth = 0,
  maxDepth = 10,
): string {
  if (depth > maxDepth) throw new DotenvError("Variable expansion exceeded maxDepth", "DOTENV_EXPANSION_DEPTH");
  return value.replace(EXPAND_RE, (_match, name: string, fallback: string | undefined) => {
    const found = env[name];
    if (found !== undefined && found !== "") return expandValue(found, env, depth + 1, maxDepth);
    if (fallback !== undefined) return expandValue(fallback, env, depth + 1, maxDepth);
    return "";
  });
}

export function parse(input: string | Buffer, options: DotenvParseOptions = {}): Record<string, string> {
  const maxSize = options.maxSize ?? 10 * 1024 * 1024;
  const maxDepth = options.maxDepth ?? 10;
  const text = typeof input === "string" ? input : input.toString("utf8");
  if (text.length > maxSize) throw new DotenvError(`Input exceeds ${maxSize} bytes`, "DOTENV_MAX_SIZE");
  const baseEnv = options.processEnv ?? process.env;
  const shouldExpand = options.expand ?? true;
  const parsed: Record<string, string> = {};
  const env: Record<string, string | undefined> = { ...baseEnv };

  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index++) {
    let line = lines[index]!;
    if (line.trim() === "" || /^\s*#/.test(line)) continue;
    const match = KEY_RE.exec(line);
    if (!match) continue;
    const key = match[1]!;
    if (UNSAFE_KEYS.has(key)) continue;
    let raw = (match[2] ?? "").trim();
    // Multiline double-quoted values continue until the closing quote.
    if (raw.startsWith('"')) {
      let consumed = 0;
      while (!/(?:^|[^\\])"\s*$/.test(raw) && index + 1 < lines.length && consumed < 1000) {
        index++;
        consumed++;
        raw += `\n${lines[index]!}`;
      }
    }
    const value = cleanValue(raw, maxSize);
    if (shouldExpand) {
      try {
        parsed[key] = expandValue(value, { ...env, ...parsed }, 0, maxDepth);
      } catch {
        parsed[key] = value;
      }
    } else parsed[key] = value;
    env[key] = parsed[key]!;
    if (options.debug) console.error(`[dotenv] ${key}=${redact(parsed[key]!)}`);
  }
  return parsed;
}

export function redact(value: string): string {
  if (value.length <= 4) return "***";
  return `${value.slice(0, 2)}***${value.slice(-2)}`;
}

/** Assign parsed values into an environment object. */
export function populate(
  target: Record<string, string | undefined>,
  parsed: Record<string, string>,
  options: { override?: boolean } = {},
): Record<string, string | undefined> {
  const override = options.override ?? false;
  for (const [key, value] of Object.entries(parsed)) {
    if (UNSAFE_KEYS.has(key)) continue;
    if (!override && target[key] !== undefined) continue;
    Object.defineProperty(target, key, { value, writable: true, enumerable: true, configurable: true });
  }
  return target;
}

/** Read and apply one or more `.env` files. */
export function config(options: DotenvConfigOptions = {}): DotenvConfigOutputAll {
  const paths = options.path ?? ".env";
  const list = Array.isArray(paths) ? paths : [paths];
  const encoding = options.encoding ?? "utf8";
  const processEnv = options.processEnv ?? process.env;
  const parsed: Record<string, string> = {};
  const loaded: string[] = [];
  let lastError: Error | undefined;

  for (const item of list) {
    const file = resolvePath(item);
    try {
      const reader = options.readFile ?? ((path: string, enc: BufferEncoding) => readFileSync(path, enc));
      const text = reader(file, encoding);
      const values = parse(text, { ...options, processEnv: { ...processEnv, ...parsed } });
      Object.assign(parsed, values);
      loaded.push(file);
    } catch (error) {
      const err = error as Error;
      lastError = err;
      if (!options.quiet && (err as NodeJS.ErrnoException).code !== "ENOENT") {
        console.error(`[dotenv] failed to read ${file}: ${err.message}`);
      }
      options.onError?.(err, file);
    }
  }
  populate(processEnv, parsed, { override: options.override ?? false });
  const output: DotenvConfigOutputAll = { parsed, loaded };
  if (lastError && !loaded.length) output.error = lastError;
  return output;
}

/** Alias for `config()`, mirroring dotenv's `configDotenv`. */
export const configDotenv = config;

/** Return the first existing `.env` path from the candidates. */
export function findEnvFile(candidates: string[] = [".env"], cwd = process.cwd()): string | undefined {
  for (const candidate of candidates) {
    const full = resolvePath(cwd, candidate);
    if (existsSync(full)) return full;
  }
  return undefined;
}

/** Parse a value's references without applying them. */
export function references(value: string): string[] {
  const out: string[] = [];
  for (const match of value.matchAll(EXPAND_RE)) out.push(match[1]!);
  return out;
}
