// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Small, dependency-free XML reader for AWS responses.
 *
 * AWS query-protocol services (S3, STS, Firehose, Athena's XML-adjacent APIs)
 * answer with documents whose shape is fixed by the service model, so a
 * tokenizer plus a deterministic object projection is enough — and it keeps
 * namespaces, CDATA and attributes intact instead of flattening them.
 */

export class XmlParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "XmlParseError";
  }
}

export interface XmlNode {
  name: string;
  attributes: Record<string, string>;
  children: XmlNode[];
  /** Concatenated character data of this element (entities decoded). */
  text: string;
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
};

export function decodeXmlEntities(value: string): string {
  return value.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g, (match, entity: string) => {
    if (entity.startsWith("#x") || entity.startsWith("#X")) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    if (entity.startsWith("#")) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return NAMED_ENTITIES[entity] ?? match;
  });
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

const NAME_START = /[A-Za-z_:]/;
const NAME_CHAR = /[A-Za-z0-9_:.\-]/;

export function parseXml(input: string): XmlNode {
  const source = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  let index = 0;
  const stack: XmlNode[] = [];
  let root: XmlNode | undefined;

  function fail(message: string): never {
    throw new XmlParseError(`${message} at offset ${index}`);
  }

  while (index < source.length) {
    const lt = source.indexOf("<", index);
    if (lt === -1) {
      if (stack.length > 0) appendText(stack[stack.length - 1]!, source.slice(index));
      break;
    }
    if (lt > index && stack.length > 0) appendText(stack[stack.length - 1]!, source.slice(index, lt));
    index = lt;

    if (source.startsWith("<!--", index)) {
      const end = source.indexOf("-->", index + 4);
      if (end === -1) fail("unterminated comment");
      index = end + 3;
      continue;
    }
    if (source.startsWith("<![CDATA[", index)) {
      const end = source.indexOf("]]>", index + 9);
      if (end === -1) fail("unterminated CDATA");
      const node = stack[stack.length - 1];
      if (!node) fail("CDATA outside of an element");
      node.text += source.slice(index + 9, end);
      index = end + 3;
      continue;
    }
    if (source.startsWith("<?", index)) {
      const end = source.indexOf("?>", index + 2);
      if (end === -1) fail("unterminated processing instruction");
      index = end + 2;
      continue;
    }
    if (source.startsWith("<!", index)) {
      // DOCTYPE / internal subset: skip to the matching '>'.
      let depth = 0;
      let cursor = index + 2;
      for (; cursor < source.length; cursor++) {
        const ch = source[cursor];
        if (ch === "[") depth++;
        else if (ch === "]") depth--;
        else if (ch === ">" && depth <= 0) break;
      }
      if (cursor >= source.length) fail("unterminated declaration");
      index = cursor + 1;
      continue;
    }

    if (source.startsWith("</", index)) {
      const end = source.indexOf(">", index + 2);
      if (end === -1) fail("unterminated closing tag");
      const name = source.slice(index + 2, end).trim();
      const node = stack.pop();
      if (!node) fail(`closing tag </${name}> without open element`);
      if (node.name !== name) fail(`expected </${node.name}> but found </${name}>`);
      index = end + 1;
      continue;
    }

    // Opening tag.
    let cursor = index + 1;
    if (!NAME_START.test(source[cursor] ?? "")) fail("invalid element name");
    let name = "";
    while (cursor < source.length && NAME_CHAR.test(source[cursor]!)) name += source[cursor++];
    const attributes: Record<string, string> = {};
    let selfClosing = false;

    for (;;) {
      while (cursor < source.length && /\s/.test(source[cursor]!)) cursor++;
      if (cursor >= source.length) fail(`unterminated start tag <${name}>`);
      const ch = source[cursor]!;
      if (ch === ">") {
        cursor++;
        break;
      }
      if (ch === "/" && source[cursor + 1] === ">") {
        selfClosing = true;
        cursor += 2;
        break;
      }
      let attrName = "";
      while (cursor < source.length && NAME_CHAR.test(source[cursor]!)) attrName += source[cursor++];
      if (!attrName) fail(`invalid attribute in <${name}>`);
      while (cursor < source.length && /\s/.test(source[cursor]!)) cursor++;
      if (source[cursor] !== "=") fail(`attribute ${attrName} is missing '='`);
      cursor++;
      while (cursor < source.length && /\s/.test(source[cursor]!)) cursor++;
      const quote = source[cursor];
      if (quote !== '"' && quote !== "'") fail(`attribute ${attrName} must be quoted`);
      const end = source.indexOf(quote, cursor + 1);
      if (end === -1) fail(`unterminated attribute value for ${attrName}`);
      attributes[attrName] = decodeXmlEntities(source.slice(cursor + 1, end));
      cursor = end + 1;
    }

    const node: XmlNode = { name, attributes, children: [], text: "" };
    if (stack.length > 0) stack[stack.length - 1]!.children.push(node);
    else if (!root) root = node;
    else fail("multiple root elements");
    if (!selfClosing) stack.push(node);
    index = cursor;
  }

  if (stack.length > 0) throw new XmlParseError(`unclosed element <${stack[stack.length - 1]!.name}>`);
  if (!root) throw new XmlParseError("document has no root element");
  return root;
}

function appendText(node: XmlNode, raw: string): void {
  node.text += decodeXmlEntities(raw);
}

export function childrenOf(node: XmlNode, name: string): XmlNode[] {
  return node.children.filter((child) => child.name === name);
}

export function findChild(node: XmlNode, name: string): XmlNode | undefined {
  return node.children.find((child) => child.name === name);
}

/** Follows a dotted path (`ResponseMetadata.RequestId`) and returns the node. */
export function findPath(node: XmlNode, path: string): XmlNode | undefined {
  let current: XmlNode | undefined = node;
  for (const part of path.split(".")) {
    if (!current) return undefined;
    current = findChild(current, part);
  }
  return current;
}

export function childText(node: XmlNode, name: string): string | undefined {
  const child = findChild(node, name);
  return child ? child.text : undefined;
}

export function pathText(node: XmlNode, path: string): string | undefined {
  return findPath(node, path)?.text;
}

export type XmlValue = string | XmlObject | XmlValue[];
export interface XmlObject {
  [key: string]: XmlValue;
}

/**
 * Projects a node into plain data: attributes become `@name`, repeated children
 * collapse into arrays, leaf elements collapse to their text.
 */
export function xmlToObject(node: XmlNode): XmlValue {
  const hasAttributes = Object.keys(node.attributes).length > 0;
  const hasChildren = node.children.length > 0;
  const text = node.text.trim();
  if (!hasAttributes && !hasChildren) return text;

  const out: XmlObject = {};
  for (const [key, value] of Object.entries(node.attributes)) out[`@${key}`] = value;
  if (text) out["#text"] = text;
  for (const child of node.children) {
    const value = xmlToObject(child);
    const existing = out[child.name];
    if (existing === undefined) out[child.name] = value;
    else if (Array.isArray(existing)) existing.push(value);
    else out[child.name] = [existing, value];
  }
  return out;
}

/** Parses a document and returns its root projected to plain data. */
export function parseXmlToObject(input: string): XmlValue {
  return xmlToObject(parseXml(input));
}

export function asArray<T>(value: T | T[] | undefined): T[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}
