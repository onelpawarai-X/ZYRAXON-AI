// Copyright (c) 2027 onelpawarai. All rights reserved.

export type SelectorStep =
  | { kind: "css"; value: string }
  | { kind: "id"; value: string }
  | { kind: "testid"; value: string }
  | { kind: "text"; value: string; exact: boolean }
  | { kind: "role"; role: string; name?: string; exact?: boolean }
  | { kind: "label"; value: string; exact: boolean }
  | { kind: "placeholder"; value: string; exact: boolean }
  | { kind: "alt"; value: string; exact: boolean }
  | { kind: "title"; value: string; exact: boolean }
  | { kind: "xpath"; value: string }

export interface SelectorStrategy {
  name: string
  steps: SelectorStep[]
}

export interface ParsedSelector {
  raw: string
  strategies: SelectorStrategy[]
}

const MAX_STRATEGIES = 8

function unquote(value: string): { value: string; quoted: boolean } {
  const trimmed = value.trim()
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return { value: trimmed.slice(1, -1), quoted: true }
  }
  return { value: trimmed, quoted: false }
}

function cssEscape(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')
}

/** Parses one chain segment into its primary step plus resilience fallbacks. */
export function parseSegment(segment: string): { primary: SelectorStep; fallbacks: SelectorStep[] } {
  const raw = segment.trim()
  if (raw.startsWith("//") || raw.startsWith("(//")) {
    return { primary: { kind: "xpath", value: raw }, fallbacks: [] }
  }
  const separator = raw.indexOf("=")
  const prefix = separator > 0 ? raw.slice(0, separator).trim().toLowerCase() : ""
  const body = separator > 0 ? raw.slice(separator + 1).trim() : raw

  switch (prefix) {
    case "css":
      return { primary: { kind: "css", value: body }, fallbacks: [] }
    case "xpath":
      return { primary: { kind: "xpath", value: body }, fallbacks: [] }
    case "id": {
      const value = unquote(body).value
      return {
        primary: { kind: "id", value },
        fallbacks: [
          { kind: "css", value: `#${value.replace(/([^\w-])/g, "\\$1")}` },
          { kind: "testid", value },
          { kind: "css", value: `[name="${cssEscape(value)}"]` },
        ],
      }
    }
    case "testid":
    case "data-testid":
    case "data-test":
    case "data-cy": {
      const value = unquote(body).value
      const attribute = prefix.startsWith("data-") ? prefix : "data-testid"
      return {
        primary: { kind: "testid", value },
        fallbacks: [
          { kind: "css", value: `[${attribute}="${cssEscape(value)}"]` },
          { kind: "css", value: `[data-test="${cssEscape(value)}"]` },
          { kind: "css", value: `[data-cy="${cssEscape(value)}"]` },
          { kind: "id", value },
        ],
      }
    }
    case "text": {
      const { value, quoted } = unquote(body)
      return {
        primary: { kind: "text", value, exact: quoted },
        fallbacks: [
          { kind: "css", value: `[aria-label*="${cssEscape(value)}"]` },
          { kind: "css", value: `[title*="${cssEscape(value)}"]` },
        ],
      }
    }
    case "role": {
      const match = /^([a-zA-Z-]+)(?:\[name=(?:"([^"]*)"|'([^']*)'|([^\]]+))\])?/.exec(body)
      if (!match) return { primary: { kind: "css", value: raw }, fallbacks: [] }
      const role = match[1]!.toLowerCase()
      const name = match[2] ?? match[3] ?? match[4]
      const exact = match[2] !== undefined || match[3] !== undefined
      return {
        primary: name ? { kind: "role", role, name, exact } : { kind: "role", role },
        fallbacks: [
          { kind: "css", value: `[role="${cssEscape(role)}"]` },
          ...(name ? [{ kind: "text" as const, value: name, exact }] : []),
        ],
      }
    }
    case "label": {
      const { value, quoted } = unquote(body)
      return {
        primary: { kind: "label", value, exact: quoted },
        fallbacks: [{ kind: "css", value: `[aria-label*="${cssEscape(value)}"]` }],
      }
    }
    case "placeholder": {
      const { value, quoted } = unquote(body)
      return {
        primary: { kind: "placeholder", value, exact: quoted },
        fallbacks: [{ kind: "css", value: `[placeholder*="${cssEscape(value)}"]` }],
      }
    }
    case "alt": {
      const { value, quoted } = unquote(body)
      return { primary: { kind: "alt", value, exact: quoted }, fallbacks: [] }
    }
    case "title": {
      const { value, quoted } = unquote(body)
      return { primary: { kind: "title", value, exact: quoted }, fallbacks: [] }
    }
    default:
      return { primary: { kind: "css", value: raw }, fallbacks: [] }
  }
}

/**
 * Parses a selector into an ordered strategy list. The first strategy is the
 * literal selector; later strategies are progressively looser fallbacks so a
 * renamed test id or a moved attribute does not break automation.
 */
export function parseSelector(selector: string): ParsedSelector {
  if (typeof selector !== "string" || selector.trim() === "") {
    throw new Error("selector must be a non-empty string")
  }
  const segments = selector.split(">>").map((segment) => segment.trim())
  const parsed = segments.map(parseSegment)
  const strategies: SelectorStrategy[] = [
    { name: parsed.map((segment) => segment.primary.kind).join(">"), steps: parsed.map((segment) => segment.primary) },
  ]
  for (let index = parsed.length - 1; index >= 0; index -= 1) {
    for (const fallback of parsed[index]!.fallbacks) {
      if (strategies.length >= MAX_STRATEGIES) break
      const steps = parsed.map((segment, position) => (position === index ? fallback : segment.primary))
      const name = steps.map((step) => step.kind).join(">")
      if (strategies.some((strategy) => strategy.name === name && JSON.stringify(strategy.steps) === JSON.stringify(steps))) continue
      strategies.push({ name, steps })
    }
  }
  return { raw: selector, strategies }
}

export const roleSelector = (role: string, name?: string) => (name === undefined ? `role=${role}` : `role=${role}[name=${JSON.stringify(name)}]`)
export const textSelector = (text: string, exact = false) => (exact ? `text=${JSON.stringify(text)}` : `text=${text}`)
export const testIdSelector = (id: string) => `testid=${id}`
