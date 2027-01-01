// Copyright (c) 2027 onelpawarai. All rights reserved.

import type { Grammar, Rule } from "./types"

/**
 * Grammars are written in a TextMate-like shape: ordered rules, `begin`/`end`
 * regions, `captures` and `include` references. They are resolved into flat
 * rule lists by the tokenizer.
 */

const JS_KEYWORDS =
  "const|let|var|function|return|if|else|for|while|do|switch|case|default|break|continue|class|extends|super|new|delete|typeof|instanceof|in|of|void|yield|await|async|import|export|from|as|try|catch|finally|throw|debugger|with|this"

const JS_TYPES =
  "interface|type|enum|namespace|declare|implements|abstract|public|private|protected|readonly|static|override|satisfies|keyof|infer|is"

const COMMON_NUMBER = String.raw`\b(?:0[xX][\da-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?)n?\b`

const jsRules: Rule[] = [
  {
    match: String.raw`//.*`,
    name: "comment.line.double-slash.js",
  },
  {
    begin: String.raw`/\*`,
    end: String.raw`\*/`,
    name: "comment.block.js",
    lineSafe: false,
  },
  {
    begin: String.raw`/`,
    end: String.raw`/[dgimsuvy]*`,
    name: "string.regexp.js",
    contentName: "string.regexp.js",
    patterns: [{ match: String.raw`\\.`, name: "constant.character.escape.js" }],
    lineSafe: true,
  },
  {
    begin: String.raw`"`,
    end: String.raw`"`,
    name: "string.quoted.double.js",
    patterns: [
      { match: String.raw`\\.`, name: "constant.character.escape.js" },
      { match: String.raw`\$\{[^}]*\}`, name: "meta.template.expression.js" },
    ],
    lineSafe: true,
  },
  {
    begin: String.raw`'`,
    end: String.raw`'`,
    name: "string.quoted.single.js",
    patterns: [{ match: String.raw`\\.`, name: "constant.character.escape.js" }],
    lineSafe: true,
  },
  {
    begin: "`",
    end: "`",
    name: "string.template.js",
    patterns: [
      { match: String.raw`\\.`, name: "constant.character.escape.js" },
      { begin: String.raw`\$\{`, end: String.raw`\}`, name: "meta.template.expression.js", patterns: [{ include: "$self" }] },
    ],
    lineSafe: false,
  },
  { match: COMMON_NUMBER, name: "constant.numeric.js" },
  { match: String.raw`\b(?:true|false|null|undefined|NaN|Infinity)\b`, name: "constant.language.js" },
  { match: String.raw`\b(?:${JS_KEYWORDS})\b`, name: "keyword.control.js" },
  { match: String.raw`\b(?:${JS_TYPES})\b`, name: "storage.type.js" },
  {
    match: String.raw`\b(class|interface|type|enum|namespace)\s+([A-Za-z_$][\w$]*)`,
    name: "meta.class.js",
    captures: {
      "1": "storage.type.js",
      "2": "entity.name.type.class.js",
    },
  },
  {
    match: String.raw`\b(function|def)\s+([A-Za-z_$][\w$]*)`,
    name: "meta.function.js",
    captures: {
      "1": "storage.type.function.js",
      "2": "entity.name.function.js",
    },
  },
  {
    match: String.raw`\b([A-Za-z_$][\w$]*)\s*(?=\()`,
    name: "entity.name.function.call.js",
  },
  { match: String.raw`\b([A-Z][A-Za-z0-9_$]*)\b`, name: "support.class.js" },
  { match: String.raw`\b([a-z_$][\w$]*)\s*(?=:(?!:))`, name: "meta.object-literal.key.js" },
  { match: String.raw`\b[A-Za-z_$][\w$]*\b`, name: "variable.other.js" },
  {
    match: String.raw`(?:===|!==|==|!=|<=|>=|&&|\|\||\?\?|\?\.|\*\*|=>|[+\-*/%&|^~!<>=]=?|\+\+|--)`,
    name: "keyword.operator.js",
  },
  { match: String.raw`[{}()[\]]`, name: "meta.brace.js" },
  { match: String.raw`[;,.:]`, name: "punctuation.separator.js" },
]

const cssRules: Rule[] = [
  { match: String.raw`/\*.*?\*/`, name: "comment.block.css" },
  { begin: String.raw`"`, end: String.raw`"`, name: "string.quoted.double.css", lineSafe: true },
  { begin: String.raw`'`, end: String.raw`'`, name: "string.quoted.single.css", lineSafe: true },
  { match: String.raw`@[\w-]+`, name: "keyword.control.at-rule.css" },
  { match: String.raw`!important`, name: "keyword.other.important.css" },
  { match: String.raw`#[\da-fA-F]{3,8}\b`, name: "constant.other.color.css" },
  { match: String.raw`\b\d+(?:\.\d+)?(?:px|em|rem|vh|vw|%|s|ms|deg|fr|ch|ex|pt|cm|mm)?\b`, name: "constant.numeric.css" },
  {
    match: String.raw`([\w-]+)(\s*)(:)`,
    name: "meta.property.css",
    captures: {
      "1": "support.type.property-name.css",
      "3": "punctuation.separator.key-value.css",
    },
  },
  { match: String.raw`\.[\w-]+`, name: "entity.other.attribute-name.class.css" },
  { match: String.raw`#[\w-]+`, name: "entity.other.attribute-name.id.css" },
  { match: String.raw`::?[\w-]+`, name: "entity.other.attribute-name.pseudo-class.css" },
  { match: String.raw`\b[\w-]+(?=\()`, name: "support.function.css" },
  { match: String.raw`[{}();:,]`, name: "punctuation.css" },
  { match: String.raw`[>+~*]`, name: "keyword.operator.css" },
  { match: String.raw`\b[a-zA-Z][\w-]*\b`, name: "support.type.property-value.css" },
]

const htmlRules: Rule[] = [
  { begin: String.raw`<!--`, end: String.raw`-->`, name: "comment.block.html" },
  { match: String.raw`<!DOCTYPE[^>]*>`, name: "meta.doctype.html" },
  {
    begin: String.raw`(</?)([a-zA-Z][\w:-]*)`,
    end: String.raw`(/?>)`,
    name: "meta.tag.html",
    beginCaptures: {
      "1": "punctuation.definition.tag.begin.html",
      "2": "entity.name.tag.html",
    },
    endCaptures: { "1": "punctuation.definition.tag.end.html" },
    patterns: [
      { match: String.raw`([a-zA-Z_:][\w:.-]*)(\s*)(=)`, name: "meta.attribute.html", captures: { "1": "entity.other.attribute-name.html", "3": "punctuation.separator.key-value.html" } },
      { begin: String.raw`"`, end: String.raw`"`, name: "string.quoted.double.html", lineSafe: true },
      { begin: String.raw`'`, end: String.raw`'`, name: "string.quoted.single.html", lineSafe: true },
      { match: String.raw`[^\s"'=<>/]+`, name: "string.unquoted.html" },
    ],
    lineSafe: false,
  },
  { match: String.raw`&[a-zA-Z][\w]*;|&#\d+;|&#x[\da-fA-F]+;`, name: "constant.character.entity.html" },
  { match: String.raw`[^<&]+`, name: "text.html" },
]

const jsonRules: Rule[] = [
  { match: String.raw`"(?:\\.|[^"\\])*"(?=\s*:)`, name: "support.type.property-name.json" },
  { match: String.raw`"(?:\\.|[^"\\])*"`, name: "string.quoted.double.json" },
  { match: String.raw`\b(?:true|false|null)\b`, name: "constant.language.json" },
  { match: String.raw`-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b`, name: "constant.numeric.json" },
  { match: String.raw`[{}\[\]]`, name: "meta.brace.json" },
  { match: String.raw`[,:]`, name: "punctuation.separator.json" },
  { match: String.raw`//.*`, name: "comment.line.json" },
]

const pythonRules: Rule[] = [
  { match: String.raw`#.*`, name: "comment.line.number-sign.python" },
  { begin: String.raw`"""`, end: String.raw`"""`, name: "string.quoted.triple.python", lineSafe: false },
  { begin: String.raw`'''`, end: String.raw`'''`, name: "string.quoted.triple.python", lineSafe: false },
  { begin: String.raw`"`, end: String.raw`"`, name: "string.quoted.double.python", patterns: [{ match: String.raw`\\.`, name: "constant.character.escape.python" }], lineSafe: true },
  { begin: String.raw`'`, end: String.raw`'`, name: "string.quoted.single.python", patterns: [{ match: String.raw`\\.`, name: "constant.character.escape.python" }], lineSafe: true },
  { match: String.raw`@[\w.]+`, name: "meta.decorator.python" },
  {
    match: String.raw`\b(def|class)\s+([A-Za-z_]\w*)`,
    name: "meta.function.python",
    captures: { "1": "storage.type.function.python", "2": "entity.name.function.python" },
  },
  {
    match: String.raw`\b(?:import|from|as|if|elif|else|for|while|try|except|finally|with|return|yield|raise|pass|break|continue|lambda|and|or|not|in|is|async|await|global|nonlocal|assert|del|match|case)\b`,
    name: "keyword.control.python",
  },
  { match: String.raw`\b(?:True|False|None|NotImplemented|Ellipsis)\b`, name: "constant.language.python" },
  { match: String.raw`\b(?:print|len|range|str|int|float|list|dict|set|tuple|sum|min|max|open|enumerate|zip|map|filter|isinstance|type|super|object)\b`, name: "support.function.builtin.python" },
  { match: COMMON_NUMBER, name: "constant.numeric.python" },
  { match: String.raw`\b[A-Za-z_]\w*(?=\()`, name: "entity.name.function.call.python" },
  { match: String.raw`\b[A-Z]\w*\b`, name: "support.class.python" },
  { match: String.raw`\b[A-Za-z_]\w*\b`, name: "variable.other.python" },
  { match: String.raw`(?:==|!=|<=|>=|\/\/|\*\*|[-+*/%&|^~<>]=?|=)`, name: "keyword.operator.python" },
  { match: String.raw`[{}()[\]]`, name: "meta.brace.python" },
  { match: String.raw`[.,;:]`, name: "punctuation.separator.python" },
]

const bashRules: Rule[] = [
  { match: String.raw`#.*`, name: "comment.line.number-sign.shell" },
  { begin: String.raw`"`, end: String.raw`"`, name: "string.quoted.double.shell", patterns: [{ match: String.raw`\$\{[^}]*\}|\$[\w@#?$!*-]+`, name: "variable.other.shell" }, { match: String.raw`\\.`, name: "constant.character.escape.shell" }], lineSafe: true },
  { begin: String.raw`'`, end: String.raw`'`, name: "string.quoted.single.shell", lineSafe: true },
  { match: String.raw`\$\{[^}]*\}|\$[\w@#?$!*-]+`, name: "variable.other.shell" },
  {
    match: String.raw`\b(?:if|then|else|elif|fi|for|while|until|do|done|case|esac|function|return|local|export|readonly|declare|source|echo|printf|read|exit|set|unset|shift|trap|eval|exec)\b`,
    name: "keyword.control.shell",
  },
  { match: String.raw`\b(?:true|false)\b`, name: "constant.language.shell" },
  { match: String.raw`\b\d+\b`, name: "constant.numeric.shell" },
  { match: String.raw`(?:&&|\|\||[|&;<>()]|>>|<<)`, name: "keyword.operator.shell" },
  { match: String.raw`--?[\w-]+`, name: "variable.parameter.option.shell" },
  { match: String.raw`\b[a-zA-Z_][\w.-]*(?=\s)`, name: "entity.name.command.shell" },
]

const markdownRules: Rule[] = [
  { match: String.raw`^#{1,6} .*$`, name: "markup.heading.markdown" },
  { begin: "^```.*$", end: "^```$", name: "markup.fenced_code.block.markdown", lineSafe: false },
  { match: String.raw`^>.*$`, name: "markup.quote.markdown" },
  { match: String.raw`^\s*[-*+]\s`, name: "punctuation.definition.list.begin.markdown" },
  { match: String.raw`^\s*\d+\.\s`, name: "punctuation.definition.list.begin.markdown" },
  { match: String.raw`^---+$|^\*\*\*+$`, name: "meta.separator.markdown" },
  { match: "`[^`]+`", name: "markup.inline.raw.markdown" },
  { match: String.raw`\*\*[^*]+\*\*|__[^_]+__`, name: "markup.bold.markdown" },
  { match: String.raw`\*[^*]+\*|_[^_]+_`, name: "markup.italic.markdown" },
  { match: String.raw`!?\[[^\]]*\]\([^)]*\)`, name: "meta.link.markdown" },
  { match: String.raw`<[^>]+>`, name: "meta.tag.markdown" },
]

const yamlRules: Rule[] = [
  { match: String.raw`#.*`, name: "comment.line.number-sign.yaml" },
  { match: String.raw`^---$|^\.\.\.$`, name: "meta.separator.yaml" },
  { match: String.raw`^(\s*)([\w.-]+)(\s*)(:)`, name: "meta.key.yaml", captures: { "2": "support.type.property-name.yaml", "4": "punctuation.separator.key-value.yaml" } },
  { match: String.raw`^\s*-\s`, name: "punctuation.definition.sequence.yaml" },
  { match: String.raw`"(?:\\.|[^"\\])*"|'(?:''|[^'])*'`, name: "string.quoted.yaml" },
  { match: String.raw`\b(?:true|false|null|yes|no|on|off|~)\b`, name: "constant.language.yaml" },
  { match: String.raw`\b\d+(?:\.\d+)?\b`, name: "constant.numeric.yaml" },
  { match: String.raw`[&*][\w-]+`, name: "variable.other.anchor.yaml" },
  { match: String.raw`[|>][-+]?`, name: "keyword.operator.block-scalar.yaml" },
  { match: String.raw`[^\s#:]+`, name: "string.unquoted.yaml" },
]

const diffRules: Rule[] = [
  { match: String.raw`^diff --git.*$`, name: "meta.diff.header.git" },
  { match: String.raw`^index .*$`, name: "meta.diff.index" },
  { match: String.raw`^--- .*$`, name: "meta.diff.header.from-file" },
  { match: String.raw`^\+\+\+ .*$`, name: "meta.diff.header.to-file" },
  { match: String.raw`^@@.*@@.*$`, name: "meta.diff.range" },
  { match: String.raw`^\+.*$`, name: "markup.inserted.diff" },
  { match: String.raw`^-.*$`, name: "markup.deleted.diff" },
  { match: String.raw`^!.*$`, name: "markup.changed.diff" },
  { match: String.raw`^ .*$`, name: "meta.diff.context" },
]

const sqlRules: Rule[] = [
  { match: String.raw`--.*$`, name: "comment.line.double-dash.sql" },
  { begin: String.raw`/\*`, end: String.raw`\*/`, name: "comment.block.sql", lineSafe: false },
  { begin: String.raw`'`, end: String.raw`'`, name: "string.quoted.single.sql", patterns: [{ match: String.raw`''`, name: "constant.character.escape.sql" }], lineSafe: true },
  {
    match: String.raw`\b(?:SELECT|FROM|WHERE|INSERT|INTO|VALUES|UPDATE|SET|DELETE|CREATE|TABLE|ALTER|DROP|INDEX|JOIN|LEFT|RIGHT|INNER|OUTER|ON|GROUP|BY|ORDER|HAVING|LIMIT|OFFSET|AS|AND|OR|NOT|NULL|IS|IN|EXISTS|BETWEEN|LIKE|DISTINCT|UNION|ALL|CASE|WHEN|THEN|ELSE|END|PRIMARY|KEY|FOREIGN|REFERENCES|DEFAULT|CONSTRAINT|WITH|RETURNING)\b`,
    name: "keyword.control.sql",
  },
  { match: String.raw`\b(?:COUNT|SUM|AVG|MIN|MAX|COALESCE|NOW|DATE|CAST|CONCAT|LOWER|UPPER|TRIM|ROUND|ABS)\b`, name: "support.function.sql" },
  { match: String.raw`\b(?:INT|INTEGER|TEXT|VARCHAR|CHAR|BOOLEAN|DATE|TIMESTAMP|NUMERIC|DECIMAL|REAL|BIGINT|UUID|JSON|JSONB)\b`, name: "storage.type.sql" },
  { match: COMMON_NUMBER, name: "constant.numeric.sql" },
  { match: String.raw`[=<>!]+|\|\||[+\-*/%]`, name: "keyword.operator.sql" },
  { match: String.raw`[(),;.]`, name: "punctuation.separator.sql" },
]

const jsxRules: Rule[] = [
  ...jsRules.slice(0, 9),
  {
    begin: String.raw`(<)([A-Z][\w.]*)`,
    end: String.raw`(/?>)`,
    name: "meta.tag.jsx",
    beginCaptures: { "1": "punctuation.definition.tag.begin.jsx", "2": "entity.name.tag.jsx" },
    endCaptures: { "1": "punctuation.definition.tag.end.jsx" },
    patterns: [
      { match: String.raw`([a-zA-Z_][\w-]*)(\s*)(=)`, name: "meta.attribute.jsx", captures: { "1": "entity.other.attribute-name.jsx", "3": "punctuation.separator.key-value.jsx" } },
      { begin: String.raw`"`, end: String.raw`"`, name: "string.quoted.double.jsx", lineSafe: true },
      { begin: String.raw`\{`, end: String.raw`\}`, name: "meta.embedded.expression.jsx", patterns: [{ include: "$self" }] },
    ],
    lineSafe: false,
  },
  ...jsRules.slice(9),
]

export const bundledGrammars: Record<string, Grammar> = {
  plaintext: {
    name: "plaintext",
    scopeName: "text.plain",
    aliases: ["text", "txt"],
    patterns: [],
    lineSafe: true,
  },
  json: {
    name: "json",
    scopeName: "source.json",
    aliases: ["jsonc"],
    patterns: jsonRules,
    lineSafe: true,
  },
  javascript: {
    name: "javascript",
    scopeName: "source.js",
    aliases: ["js", "mjs", "cjs"],
    patterns: jsRules,
  },
  typescript: {
    name: "typescript",
    scopeName: "source.ts",
    aliases: ["ts", "mts", "cts"],
    patterns: jsRules,
  },
  jsx: {
    name: "jsx",
    scopeName: "source.jsx",
    patterns: jsxRules,
  },
  tsx: {
    name: "tsx",
    scopeName: "source.tsx",
    patterns: jsxRules,
  },
  html: {
    name: "html",
    scopeName: "text.html.basic",
    aliases: ["htm", "xml", "vue", "svelte"],
    patterns: htmlRules,
  },
  css: {
    name: "css",
    scopeName: "source.css",
    aliases: ["scss", "less"],
    patterns: cssRules,
    lineSafe: true,
  },
  python: {
    name: "python",
    scopeName: "source.python",
    aliases: ["py"],
    patterns: pythonRules,
    lineSafe: true,
  },
  bash: {
    name: "bash",
    scopeName: "source.shell",
    aliases: ["sh", "shell", "zsh"],
    patterns: bashRules,
    lineSafe: true,
  },
  markdown: {
    name: "markdown",
    scopeName: "text.html.markdown",
    aliases: ["md", "mdx"],
    patterns: markdownRules,
    lineSafe: true,
  },
  yaml: {
    name: "yaml",
    scopeName: "source.yaml",
    aliases: ["yml"],
    patterns: yamlRules,
    lineSafe: true,
  },
  diff: {
    name: "diff",
    scopeName: "source.diff",
    aliases: ["patch"],
    patterns: diffRules,
    lineSafe: true,
  },
  sql: {
    name: "sql",
    scopeName: "source.sql",
    patterns: sqlRules,
    lineSafe: true,
  },
}

export const bundledGrammarNames = Object.keys(bundledGrammars)

export function grammarFor(lang: string): Grammar | undefined {
  const normalized = lang.toLowerCase()
  if (bundledGrammars[normalized]) return bundledGrammars[normalized]
  for (const grammar of Object.values(bundledGrammars)) {
    if (grammar.aliases?.includes(normalized)) return grammar
  }
  return undefined
}

/** Grammar rule lists reused by other packages (for example Markdown fences). */
export const grammarRuleSets = {
  javascript: jsRules,
  typescript: jsRules,
  jsx: jsxRules,
  tsx: jsxRules,
  css: cssRules,
  html: htmlRules,
  json: jsonRules,
  python: pythonRules,
  bash: bashRules,
  yaml: yamlRules,
  diff: diffRules,
  sql: sqlRules,
  markdown: markdownRules,
}
