// Copyright (c) 2027 onelpawarai. All rights reserved.

import type { Theme, ThemeRegistration, TokenStyle } from "./types"

/** Scope rules shared by the bundled themes. */
interface ScopeStyle {
  readonly scopes: readonly string[]
  readonly style: TokenStyle
}

function compile(registration: ThemeRegistration): Theme {
  const rules: ScopeStyle[] = []
  for (const entry of registration.tokenColors ?? []) {
    if (!entry.scope) continue
    const scopes = typeof entry.scope === "string" ? [entry.scope] : entry.scope
    rules.push({ scopes, style: entry.settings })
  }
  return {
    name: registration.name,
    type: registration.type,
    fg: registration.fg ?? (registration.type === "dark" ? "#c9d1d9" : "#24292f"),
    bg: registration.bg ?? (registration.type === "dark" ? "#0d1117" : "#ffffff"),
    colors: registration.colors ?? {},
    rules,
  }
}

const zyraxonDark = compile({
  name: "zyraxon-dark",
  type: "dark",
  fg: "#bfbdb6",
  bg: "#0b0e14",
  colors: { "editor.background": "#0b0e14", "editor.foreground": "#bfbdb6" },
  tokenColors: [
    { scope: ["comment", "punctuation.definition.comment"], settings: { color: "#565b66", italic: true } },
    { scope: ["string", "string.quoted", "punctuation.definition.string"], settings: { color: "#aad94c" } },
    { scope: ["string.regexp", "string.template"], settings: { color: "#95e6cb" } },
    { scope: ["constant.numeric", "constant.language", "constant.character.escape"], settings: { color: "#d2a6ff" } },
    { scope: ["keyword", "keyword.control", "keyword.operator.new", "storage"], settings: { color: "#ff8f40" } },
    { scope: ["keyword.operator", "punctuation.separator", "punctuation.terminator"], settings: { color: "#f29668" } },
    { scope: ["entity.name.function", "support.function", "meta.function-call"], settings: { color: "#ffb454" } },
    { scope: ["entity.name.type", "entity.name.class", "support.type", "support.class", "entity.other.inherited-class"], settings: { color: "#59c2ff" } },
    { scope: ["variable", "variable.other", "variable.parameter", "meta.object-literal.key"], settings: { color: "#bfbdb6" } },
    { scope: ["variable.language", "variable.other.constant"], settings: { color: "#f07178", italic: true } },
    { scope: ["entity.name.tag", "meta.tag", "punctuation.definition.tag"], settings: { color: "#39bae6" } },
    { scope: ["entity.other.attribute-name"], settings: { color: "#ffb454", italic: true } },
    { scope: ["support.type.property-name", "entity.name.tag.css"], settings: { color: "#59c2ff" } },
    { scope: ["constant.other.color", "support.constant.property-value"], settings: { color: "#d2a6ff" } },
    { scope: ["markup.heading", "entity.name.section"], settings: { color: "#59c2ff", bold: true } },
    { scope: ["markup.bold"], settings: { bold: true } },
    { scope: ["markup.italic"], settings: { italic: true } },
    { scope: ["markup.inline.raw", "markup.fenced_code"], settings: { color: "#aad94c" } },
    { scope: ["markup.inserted", "meta.diff.header.to-file"], settings: { color: "#7fd962" } },
    { scope: ["markup.deleted", "meta.diff.header.from-file"], settings: { color: "#f26d78" } },
    { scope: ["markup.changed", "meta.diff.range"], settings: { color: "#ffb454" } },
    { scope: ["invalid", "invalid.illegal"], settings: { color: "#ff5370", underline: true } },
    { scope: ["punctuation", "meta.brace"], settings: { color: "#6c7380" } },
  ],
})

const zyraxonLight = compile({
  name: "zyraxon-light",
  type: "light",
  fg: "#24292f",
  bg: "#ffffff",
  colors: { "editor.background": "#ffffff", "editor.foreground": "#24292f" },
  tokenColors: [
    { scope: ["comment", "punctuation.definition.comment"], settings: { color: "#6e7781", italic: true } },
    { scope: ["string", "punctuation.definition.string"], settings: { color: "#0a7d33" } },
    { scope: ["string.regexp", "string.template"], settings: { color: "#0b6b5b" } },
    { scope: ["constant.numeric", "constant.language", "constant.character.escape"], settings: { color: "#8250df" } },
    { scope: ["keyword", "keyword.control", "storage"], settings: { color: "#cf222e" } },
    { scope: ["keyword.operator", "punctuation.separator"], settings: { color: "#953800" } },
    { scope: ["entity.name.function", "support.function"], settings: { color: "#8250df" } },
    { scope: ["entity.name.type", "support.type", "support.class"], settings: { color: "#0550ae" } },
    { scope: ["variable", "variable.other", "variable.parameter"], settings: { color: "#24292f" } },
    { scope: ["entity.name.tag", "punctuation.definition.tag"], settings: { color: "#116329" } },
    { scope: ["entity.other.attribute-name"], settings: { color: "#0550ae" } },
    { scope: ["markup.heading"], settings: { color: "#0550ae", bold: true } },
    { scope: ["markup.inserted"], settings: { color: "#116329" } },
    { scope: ["markup.deleted"], settings: { color: "#cf222e" } },
    { scope: ["punctuation", "meta.brace"], settings: { color: "#57606a" } },
  ],
})

const midnight = compile({
  name: "midnight",
  type: "dark",
  fg: "#e6e6e6",
  bg: "#101018",
  tokenColors: [
    { scope: ["comment"], settings: { color: "#6b7280", italic: true } },
    { scope: ["string"], settings: { color: "#7ee787" } },
    { scope: ["constant", "constant.numeric"], settings: { color: "#d2a8ff" } },
    { scope: ["keyword", "storage"], settings: { color: "#ff7b72" } },
    { scope: ["entity.name.function"], settings: { color: "#d2a8ff" } },
    { scope: ["entity.name.type", "support.class"], settings: { color: "#79c0ff" } },
    { scope: ["entity.name.tag"], settings: { color: "#7ee787" } },
    { scope: ["entity.other.attribute-name"], settings: { color: "#79c0ff" } },
    { scope: ["markup.heading"], settings: { color: "#79c0ff", bold: true } },
  ],
})

const paper = compile({
  name: "paper",
  type: "light",
  fg: "#1f2328",
  bg: "#fbfaf7",
  tokenColors: [
    { scope: ["comment"], settings: { color: "#8c959f", italic: true } },
    { scope: ["string"], settings: { color: "#1a7f37" } },
    { scope: ["constant.numeric", "constant.language"], settings: { color: "#6639ba" } },
    { scope: ["keyword", "storage"], settings: { color: "#b35900" } },
    { scope: ["entity.name.function"], settings: { color: "#6639ba" } },
    { scope: ["entity.name.type", "support.class"], settings: { color: "#0969da" } },
    { scope: ["entity.name.tag"], settings: { color: "#1a7f37" } },
    { scope: ["markup.heading"], settings: { color: "#0969da", bold: true } },
  ],
})

export const bundledThemes: Record<string, ThemeRegistration> = {
  "zyraxon-dark": zyraxonDark,
  "zyraxon-light": zyraxonLight,
  midnight,
  paper,
}

export const bundledThemeNames = Object.keys(bundledThemes)

export function normalizeTheme(input: Theme | ThemeRegistration): Theme {
  if ("rules" in input && "fg" in input && "bg" in input) return input
  return compile(input)
}

/**
 * Resolve a token colour from its scope stack.
 *
 * Deeper (more specific) scopes win; within the same specificity the later
 * theme rule wins, which matches how TextMate themes are authored.
 */
export function resolveStyle(theme: Theme, scopes: readonly string[]): TokenStyle {
  let best: { specificity: number; order: number; style: TokenStyle } | undefined
  for (let order = 0; order < theme.rules.length; order++) {
    const rule = theme.rules[order]!
    for (const scopeRule of rule.scopes) {
      for (let depth = 0; depth < scopes.length; depth++) {
        const scope = scopes[depth]!
        if (scope === scopeRule || scope.startsWith(`${scopeRule}.`)) {
          const specificity = scopeRule.split(".").length * 100 + depth
          if (!best || specificity > best.specificity || (specificity === best.specificity && order > best.order)) {
            best = { specificity, order, style: rule.style }
          }
        }
      }
    }
  }
  return best?.style ?? {}
}

export function fontStyleCode(style: TokenStyle): number | undefined {
  let code = 0
  if (style.italic) code |= 1
  if (style.bold) code |= 2
  if (style.underline) code |= 4
  if (typeof style.fontStyle === "number") code |= style.fontStyle
  return code === 0 ? undefined : code
}
