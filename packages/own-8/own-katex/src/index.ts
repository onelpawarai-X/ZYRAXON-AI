// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * TeX math parser with HTML and MathML renderers.
 *
 * The parser is a recursive-descent Pratt-style reader over a TeX token
 * stream. It produces an AST with TeX-like node names, which both renderers
 * consume; errors carry source offsets so editors can point at the culprit.
 */

export const VERSION = "1.0.0"

export type OutputFormat = "html" | "mathml" | "htmlAndMathml"

interface ExpansionState {
  count: number
  depth: number
}

export interface KatexOptions {
  /** @internal shared macro expansion budget across nested parsers. */
  readonly expansion?: ExpansionState
  readonly displayMode?: boolean
  readonly output?: OutputFormat
  readonly throwOnError?: boolean
  readonly errorColor?: string
  readonly strict?: "ignore" | "warn" | "error" | ((code: string, message: string) => "ignore" | "warn" | "error")
  readonly macros?: Readonly<Record<string, string>>
  readonly maxExpand?: number
  readonly trust?: boolean
  readonly metrics?: MathMetrics
}

export interface MathMetricsSnapshot {
  expressions: number
  nodes: number
  warnings: number
  errors: number
  maxDepth: number
  durationMs: number
}

export class MathMetrics {
  expressions = 0
  nodes = 0
  warnings = 0
  errors = 0
  maxDepth = 0
  durationMs = 0

  snapshot(): MathMetricsSnapshot {
    return {
      expressions: this.expressions,
      nodes: this.nodes,
      warnings: this.warnings,
      errors: this.errors,
      maxDepth: this.maxDepth,
      durationMs: this.durationMs,
    }
  }

  reset(): void {
    this.expressions = 0
    this.nodes = 0
    this.warnings = 0
    this.errors = 0
    this.maxDepth = 0
    this.durationMs = 0
  }
}

export class ParseError extends Error {
  override name = "ParseError"
  readonly position: number

  constructor(message: string, position: number) {
    super(message)
    this.position = position
  }
}

// ---------------------------------------------------------------------------
// Symbols
// ---------------------------------------------------------------------------

interface SymbolSpec {
  readonly text: string
  readonly className?: string
  readonly mathml?: string
}

const GREEK: Record<string, string> = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ϵ", varepsilon: "ε", zeta: "ζ", eta: "η",
  theta: "θ", vartheta: "ϑ", iota: "ι", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π",
  varpi: "ϖ", rho: "ρ", varrho: "ϱ", sigma: "σ", varsigma: "ς", tau: "τ", upsilon: "υ", phi: "ϕ",
  varphi: "φ", chi: "χ", psi: "ψ", omega: "ω", Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ",
  Xi: "Ξ", Pi: "Π", Sigma: "Σ", Upsilon: "Υ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
}

const BINARY: Record<string, string> = {
  pm: "±", mp: "∓", times: "×", div: "÷", cdot: "⋅", ast: "∗", star: "⋆", circ: "∘", bullet: "∙",
  oplus: "⊕", ominus: "⊖", otimes: "⊗", oslash: "⊘", odot: "⊙", cup: "∪", cap: "∩", setminus: "∖",
  wedge: "∧", vee: "∨", land: "∧", lor: "∨", uplus: "⊎", sqcup: "⊔", sqcap: "⊓", amalg: "⨿",
}

const RELATION: Record<string, string> = {
  le: "≤", leq: "≤", ge: "≥", geq: "≥", ne: "≠", neq: "≠", approx: "≈", equiv: "≡", sim: "∼",
  simeq: "≃", cong: "≅", propto: "∝", subset: "⊂", supset: "⊃", subseteq: "⊆", supseteq: "⊇",
  in: "∈", notin: "∉", ni: "∋", to: "→", rightarrow: "→", leftarrow: "←", Rightarrow: "⇒",
  Leftarrow: "⇐", leftrightarrow: "↔", Leftrightarrow: "⇔", mapsto: "↦", implies: "⟹", iff: "⟺",
  perp: "⊥", parallel: "∥", mid: "∣", ll: "≪", gg: "≫", asymp: "≍", doteq: "≐", models: "⊨",
  vdash: "⊢", dashv: "⊣", smile: "⌣", frown: "⌢",
}

const ORDINARY: Record<string, string> = {
  infty: "∞", partial: "∂", nabla: "∇", forall: "∀", exists: "∃", nexists: "∄", neg: "¬", lnot: "¬",
  emptyset: "∅", varnothing: "∅", aleph: "ℵ", hbar: "ℏ", ell: "ℓ", wp: "℘", Re: "ℜ", Im: "ℑ",
  top: "⊤", bot: "⊥", angle: "∠", triangle: "△", square: "□", diamond: "⋄", checkmark: "✓",
  degree: "°", prime: "′", backslash: "∖", dagger: "†", ddagger: "‡", S: "§", P: "¶",
  ldots: "…", cdots: "⋯", vdots: "⋮", ddots: "⋱", dots: "…",
}

const BIG_OPERATORS: Record<string, { text: string; limits: boolean }> = {
  sum: { text: "∑", limits: true },
  prod: { text: "∏", limits: true },
  coprod: { text: "∐", limits: true },
  int: { text: "∫", limits: false },
  iint: { text: "∬", limits: false },
  iiint: { text: "∭", limits: false },
  oint: { text: "∮", limits: false },
  bigcup: { text: "⋃", limits: true },
  bigcap: { text: "⋂", limits: true },
  bigoplus: { text: "⨁", limits: true },
  bigotimes: { text: "⨂", limits: true },
  lim: { text: "lim", limits: true },
  limsup: { text: "lim sup", limits: true },
  liminf: { text: "lim inf", limits: true },
  sup: { text: "sup", limits: true },
  inf: { text: "inf", limits: true },
  max: { text: "max", limits: true },
  min: { text: "min", limits: true },
  argmax: { text: "arg max", limits: true },
  argmin: { text: "arg min", limits: true },
  det: { text: "det", limits: true },
  gcd: { text: "gcd", limits: true },
}

const FUNCTIONS = new Set([
  "sin", "cos", "tan", "cot", "sec", "csc", "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh",
  "log", "ln", "lg", "exp", "deg", "dim", "hom", "ker", "Pr",
])

const ACCENTS: Record<string, string> = {
  hat: "^",
  widehat: "^",
  bar: "¯",
  overline: "¯",
  vec: "→",
  overrightarrow: "→",
  dot: "˙",
  ddot: "¨",
  tilde: "~",
  widetilde: "~",
  check: "ˇ",
  breve: "˘",
  acute: "´",
  grave: "`",
}

const SPACES: Record<string, string> = {
  ",": "0.1667em",
  ":": "0.2222em",
  ";": "0.2778em",
  "!": "-0.1667em",
  " ": "0.25em",
  quad: "1em",
  qquad: "2em",
  enspace: "0.5em",
  thinspace: "0.1667em",
  medspace: "0.2222em",
  thickspace: "0.2778em",
  negthinspace: "-0.1667em",
}

const DELIMITERS: Record<string, string> = {
  "(": "(", ")": ")", "[": "[", "]": "]", "|": "|", ".": "", "/": "/", "\\{": "{", "\\}": "}",
  langle: "⟨", rangle: "⟩", lceil: "⌈", rceil: "⌉", lfloor: "⌊", rfloor: "⌋", vert: "|",
  Vert: "‖", lvert: "|", rvert: "|", lVert: "‖", rVert: "‖", uparrow: "↑", downarrow: "↓",
}

const TEXT_STYLES: Record<string, string> = {
  mathrm: "mathnormal",
  mathbf: "bold",
  mathit: "italic",
  mathbb: "double-struck",
  mathcal: "script",
  mathfrak: "fraktur",
  mathsf: "sans-serif",
  mathtt: "monospace",
  textrm: "normal",
  textbf: "bold",
  textit: "italic",
  text: "normal",
  textsf: "sans-serif",
  texttt: "monospace",
  emph: "italic",
}

// ---------------------------------------------------------------------------
// AST
// ---------------------------------------------------------------------------

export type MathNode =
  | { type: "ordgroup"; body: MathNode[] }
  | { type: "mathord"; text: string }
  | { type: "textord"; text: string }
  | { type: "atom"; family: "bin" | "rel" | "open" | "close" | "punct" | "inner"; text: string }
  | { type: "op"; text: string; limits: boolean }
  | { type: "frac"; numerator: MathNode[]; denominator: MathNode[]; variant: "frac" | "dfrac" | "tfrac" | "binom" }
  | { type: "sqrt"; body: MathNode[]; index?: MathNode[] }
  | { type: "supsub"; base: MathNode | MathNode[]; sup?: MathNode[]; sub?: MathNode[] }
  | { type: "accent"; label: string; body: MathNode[] }
  | { type: "styling"; style: string; body: MathNode[] }
  | { type: "text"; body: string; style: string }
  | { type: "spacing"; width: string }
  | { type: "array"; rows: MathNode[][][]; colAlign: string[]; environment: string; hlines: boolean[] }
  | { type: "leftright"; left: string; right: string; body: MathNode[] }
  | { type: "color"; color: string; body: MathNode[] }
  | { type: "rule"; width: string; height: string }
  | { type: "phantom"; body: MathNode[] }
  | { type: "operatorname"; text: string; limits: boolean }

// ---------------------------------------------------------------------------
// Tokenizer
// ---------------------------------------------------------------------------

type TokenType = "command" | "char" | "{" | "}" | "^" | "_" | "&" | "newline" | "eof" | "space"

interface Token {
  readonly type: TokenType
  readonly value: string
  readonly position: number
}

function tokenize(input: string): Token[] {
  const tokens: Token[] = []
  let index = 0
  while (index < input.length) {
    const char = input[index]!
    if (char === "\\") {
      const next = input[index + 1]
      if (next === undefined) {
        tokens.push({ type: "char", value: "\\", position: index })
        index++
        continue
      }
      if (/[A-Za-z]/.test(next)) {
        let end = index + 1
        while (end < input.length && /[A-Za-z]/.test(input[end]!)) end++
        tokens.push({ type: "command", value: input.slice(index + 1, end), position: index })
        index = end
        continue
      }
      if (next === "\\") {
        tokens.push({ type: "newline", value: "\\\\", position: index })
        index += 2
        continue
      }
      tokens.push({ type: "command", value: next, position: index })
      index += 2
      continue
    }
    if (char === "%") {
      while (index < input.length && input[index] !== "\n") index++
      continue
    }
    if (char === "{") tokens.push({ type: "{", value: "{", position: index })
    else if (char === "}") tokens.push({ type: "}", value: "}", position: index })
    else if (char === "^") tokens.push({ type: "^", value: "^", position: index })
    else if (char === "_") tokens.push({ type: "_", value: "_", position: index })
    else if (char === "&") tokens.push({ type: "&", value: "&", position: index })
    else if (/\s/.test(char)) {
      tokens.push({ type: "space", value: char, position: index })
      index++
      continue
    } else tokens.push({ type: "char", value: char, position: index })
    index++
  }
  tokens.push({ type: "eof", value: "", position: input.length })
  return tokens
}

// ---------------------------------------------------------------------------
// Parser
// ---------------------------------------------------------------------------

class Parser {
  readonly #tokens: Token[]
  #index = 0
  readonly #options: KatexOptions
  #expansionCount = 0
  #expansionState: ExpansionState
  #depth = 0
  readonly #metrics?: MathMetrics
  readonly #macros: Record<string, string>

  constructor(input: string, options: KatexOptions) {
    this.#tokens = tokenize(input)
    this.#options = options
    this.#metrics = options.metrics
    this.#expansionState = options.expansion ?? { count: 0, depth: 0 }
    this.#macros = Object.fromEntries(
      Object.entries(options.macros ?? {}).map(([name, value]) => [name.replace(/^\\/, ""), value]),
    )
  }

  get expansionCount(): number {
    return this.#expansionCount
  }

  parse(): MathNode[] {
    const body = this.parseExpression("eof")
    if (this.peek().type !== "eof") {
      throw new ParseError(`Unexpected token "${this.peek().value}"`, this.peek().position)
    }
    return body
  }

  private peek(offset = 0): Token {
    return this.#tokens[Math.min(this.#index + offset, this.#tokens.length - 1)]!
  }

  private next(): Token {
    const token = this.#tokens[this.#index]!
    if (this.#index < this.#tokens.length - 1) this.#index++
    return token
  }

  private expect(type: TokenType, message: string): Token {
    const token = this.peek()
    if (token.type !== type) throw new ParseError(message, token.position)
    return this.next()
  }

  private skipSpaces(): void {
    while (this.peek().type === "space") this.next()
  }

  private warn(code: string, message: string, position: number): void {
    const mode = this.#options.strict ?? "warn"
    const resolved = typeof mode === "function" ? mode(code, message) : mode
    if (resolved === "error") throw new ParseError(message, position)
    if (resolved === "warn" && this.#metrics) this.#metrics.warnings++
  }

  private count(node: MathNode): void {
    if (this.#metrics) this.#metrics.nodes++
    if (this.#depth > (this.#metrics?.maxDepth ?? 0)) {
      if (this.#metrics) this.#metrics.maxDepth = this.#depth
    }
    void node
  }

  parseExpression(until: "eof" | "}" | "right" | "]"): MathNode[] {
    const body: MathNode[] = []
    this.#depth++
    if (this.#depth > 400) throw new ParseError("Maximum parse depth exceeded", this.peek().position)
    while (true) {
      const token = this.peek()
      if (token.type === "eof") break
      if (until === "}" && token.type === "}") break
      if (until === "]" && token.type === "char" && token.value === "]") break
      if (until === "right" && token.type === "command" && token.value === "right") break
      if (token.type === "space") {
        this.next()
        continue
      }
      if (token.type === "}") throw new ParseError("Unexpected closing brace", token.position)
      if (token.type === "&" || token.type === "newline") break
      const node = this.parseAtomWithScripts()
      if (node) body.push(node)
    }
    this.#depth--
    return body
  }

  private parseAtomWithScripts(): MathNode | null {
    let base = this.parseAtom()
    if (!base) return null
    let sup: MathNode[] | undefined
    let sub: MathNode[] | undefined
    let primes = 0
    while (true) {
      const token = this.peek()
      if (token.type === "char" && token.value === "'") {
        this.next()
        primes++
        continue
      }
      if (token.type === "^") {
        this.next()
        sup = this.parseGroup("superscript")
        continue
      }
      if (token.type === "_") {
        this.next()
        sub = this.parseGroup("subscript")
        continue
      }
      break
    }
    if (primes > 0) {
      const primeText: MathNode = { type: "mathord", text: "′".repeat(primes) }
      sup = sup ? [primeText, ...sup] : [primeText]
    }
    if (!sup && !sub) return base
    const node: MathNode = { type: "supsub", base, ...(sup ? { sup } : {}), ...(sub ? { sub } : {}) }
    this.count(node)
    return node
  }

  private parseGroup(context: string): MathNode[] {
    this.skipSpaces()
    const token = this.peek()
    if (token.type === "{") {
      this.next()
      const body = this.parseExpression("}")
      this.expect("}", `Unclosed group in ${context}`)
      return body
    }
    if (token.type === "command" || token.type === "char") {
      const atom = this.parseAtom()
      return atom ? [atom] : []
    }
    throw new ParseError(`Expected group after ${context}`, token.position)
  }

  private parseOptionalArgument(): MathNode[] | undefined {
    if (this.peek().type === "char" && this.peek().value === "[") {
      this.next()
      const body = this.parseExpression("]")
      if (this.peek().type === "char" && this.peek().value === "]") this.next()
      return body
    }
    return undefined
  }

  private parseRawGroup(): string {
    this.skipSpaces()
    this.expect("{", "Expected a braced argument")
    let depth = 1
    let out = ""
    while (depth > 0) {
      const token = this.next()
      if (token.type === "eof") throw new ParseError("Unclosed braced argument", token.position)
      if (token.type === "{") depth++
      else if (token.type === "}") {
        depth--
        if (depth === 0) break
      }
      out += token.type === "command" ? `\\${token.value}` : token.value
    }
    return out
  }

  private parseAtom(): MathNode | null {
    const token = this.next()
    if (token.type === "char") {
      if (token.value === "\\") return { type: "mathord", text: "\\" }
      if (/[0-9.]/.test(token.value)) {
        const node: MathNode = { type: "textord", text: token.value }
        this.count(node)
        return node
      }
      if (/[A-Za-z]/.test(token.value)) {
        const node: MathNode = { type: "mathord", text: token.value }
        this.count(node)
        return node
      }
      if ("+-*/=<>!?:;,.()[]|".includes(token.value)) {
        const family = "+-*".includes(token.value)
          ? "bin"
          : "=<>!:".includes(token.value)
            ? "rel"
            : "()[]".includes(token.value)
              ? token.value === "(" || token.value === "["
                ? "open"
                : "close"
              : "punct"
        const node: MathNode = { type: "atom", family, text: token.value }
        this.count(node)
        return node
      }
      const node: MathNode = { type: "mathord", text: token.value }
      this.count(node)
      return node
    }
    if (token.type !== "command") {
      if (token.type === "{" || token.type === "^" || token.type === "_") {
        throw new ParseError(`Unexpected "${token.value}"`, token.position)
      }
      return null
    }
    return this.parseCommand(token)
  }

  private parseCommand(token: Token): MathNode | null {
    const name = token.value
    if (name in GREEK) return this.symbol({ type: "mathord", text: GREEK[name]! })
    if (name in BINARY) return this.symbol({ type: "atom", family: "bin", text: BINARY[name]! })
    if (name in RELATION) return this.symbol({ type: "atom", family: "rel", text: RELATION[name]! })
    if (name in ORDINARY) return this.symbol({ type: "mathord", text: ORDINARY[name]! })
    if (name in BIG_OPERATORS) {
      const spec = BIG_OPERATORS[name]!
      return this.symbol({ type: "op", text: spec.text, limits: spec.limits })
    }
    if (FUNCTIONS.has(name)) return this.symbol({ type: "op", text: name, limits: false })
    if (name in SPACES) {
      const node: MathNode = { type: "spacing", width: SPACES[name]! }
      this.count(node)
      return node
    }
    if (name in ACCENTS) {
      const body = this.parseGroup(`\\${name}`)
      const node: MathNode = { type: "accent", label: ACCENTS[name]!, body }
      this.count(node)
      return node
    }
    if (name in TEXT_STYLES) return this.parseStyled(name, TEXT_STYLES[name]!)

    switch (name) {
      case "frac":
      case "dfrac":
      case "tfrac":
      case "cfrac": {
        const numerator = this.parseGroup(`\\${name}`)
        const denominator = this.parseGroup(`\\${name}`)
        const variant = name === "dfrac" ? "dfrac" : name === "tfrac" ? "tfrac" : "frac"
        const node: MathNode = { type: "frac", numerator, denominator, variant }
        this.count(node)
        return node
      }
      case "binom":
      case "choose": {
        const numerator = this.parseGroup(`\\${name}`)
        const denominator = this.parseGroup(`\\${name}`)
        const node: MathNode = { type: "frac", numerator, denominator, variant: "binom" }
        this.count(node)
        return node
      }
      case "sqrt": {
        const index = this.parseOptionalArgument()
        const body = this.parseGroup("\\sqrt")
        const node: MathNode = { type: "sqrt", body, ...(index ? { index } : {}) }
        this.count(node)
        return node
      }
      case "left": {
        const left = this.parseDelimiter()
        const body = this.parseExpression("right")
        const rightToken = this.expect("command", "Missing \\right")
        if (rightToken.value !== "right") throw new ParseError("Expected \\right", rightToken.position)
        const right = this.parseDelimiter()
        const node: MathNode = { type: "leftright", left, right, body }
        this.count(node)
        return node
      }
      case "right":
        throw new ParseError("Unexpected \\right", token.position)
      case "middle":
        this.parseDelimiter()
        return null
      case "operatorname":
      case "operatorname*": {
        const text = this.parseRawGroup()
        const node: MathNode = { type: "operatorname", text, limits: name.endsWith("*") }
        this.count(node)
        return node
      }
      case "color": {
        const color = this.parseRawGroup()
        const body = this.parseGroup("\\color")
        const node: MathNode = { type: "color", color, body }
        this.count(node)
        return node
      }
      case "textcolor": {
        const color = this.parseRawGroup()
        const body = this.parseGroup("\\textcolor")
        const node: MathNode = { type: "color", color, body }
        this.count(node)
        return node
      }
      case "phantom":
      case "hphantom":
      case "vphantom": {
        const body = this.parseGroup(`\\${name}`)
        const node: MathNode = { type: "phantom", body }
        this.count(node)
        return node
      }
      case "rule": {
        const width = this.parseRawGroup()
        const height = this.parseRawGroup()
        const node: MathNode = { type: "rule", width, height }
        this.count(node)
        return node
      }
      case "begin":
        return this.parseEnvironment()
      case "end":
        throw new ParseError("Unexpected \\end", token.position)
      case "limits":
      case "nolimits":
      case "displaystyle":
      case "textstyle":
      case "scriptstyle":
      case "scriptscriptstyle":
      case "!":
      case "big":
      case "Big":
      case "bigg":
      case "Bigg":
      case "bigl":
      case "bigr":
      case "Bigl":
      case "Bigr":
      case "middle.":
        return null
      default:
        break
    }

    if (name in this.#macros) {
      const limit = this.#options.maxExpand ?? 1000
      if (this.#expansionState.count >= limit || this.#expansionState.depth >= 64) {
        throw new ParseError(`Macro expansion limit exceeded at \\${name}`, token.position)
      }
      this.#expansionState.count++
      this.#expansionState.depth++
      this.#expansionCount++
      try {
        const expansion = new Parser(this.#macros[name]!, { ...this.#options, expansion: this.#expansionState })
        return { type: "ordgroup", body: expansion.parse() }
      } finally {
        this.#expansionState.depth--
      }
    }

    this.warn("unknownSymbol", `Unknown command \\${name}`, token.position)
    return { type: "mathord", text: `\\${name}` }
  }

  private symbol(node: MathNode): MathNode {
    this.count(node)
    return node
  }

  private parseDelimiter(): string {
    this.skipSpaces()
    const token = this.next()
    if (token.type === "command") {
      const value = DELIMITERS[token.value]
      if (value === undefined) {
        this.warn("unknownSymbol", `Unknown delimiter \\${token.value}`, token.position)
        return ""
      }
      return value
    }
    if (token.type === "char") return DELIMITERS[token.value] ?? token.value
    throw new ParseError("Expected a delimiter", token.position)
  }

  private parseStyled(command: string, style: string): MathNode {
    if (style === "normal" || command.startsWith("text") || command === "emph") {
      const raw = this.parseRawGroup()
      const node: MathNode = { type: "text", body: raw, style }
      this.count(node)
      return node
    }
    const body = this.parseGroup(`\\${command}`)
    const node: MathNode = { type: "styling", style, body }
    this.count(node)
    return node
  }

  private parseEnvironment(): MathNode {
    const name = this.parseRawGroup()
    let explicitAlign: string[] | undefined
    if (name === "array" || name === "alignedat") {
      this.skipSpaces()
      if (this.peek().type === "{") {
        const spec = this.parseRawGroup()
        explicitAlign = [...spec].filter((char) => "lcr".includes(char))
        if (name === "alignedat" && explicitAlign.length === 0) explicitAlign = ["r", "l"]
      }
    }
    const rows: MathNode[][][] = []
    const hlines: boolean[] = []
    let colAlign: string[] = []
    let currentRow: MathNode[][] = []
    let currentCell: MathNode[] = []

    const pushCell = () => {
      currentRow.push(currentCell)
      currentCell = []
    }
    const pushRow = () => {
      pushCell()
      rows.push(currentRow)
      currentRow = []
    }

    while (true) {
      const token = this.peek()
      if (token.type === "eof") throw new ParseError(`Unclosed environment "${name}"`, token.position)
      if (token.type === "command" && token.value === "end") {
        this.next()
        const closing = this.parseRawGroup()
        if (closing !== name) throw new ParseError(`Expected \\end{${name}}, got \\end{${closing}}`, token.position)
        pushRow()
        break
      }
      if (token.type === "newline") {
        this.next()
        pushRow()
        continue
      }
      if (token.type === "&") {
        this.next()
        pushCell()
        continue
      }
      if (token.type === "command" && token.value === "hline") {
        this.next()
        hlines[rows.length] = true
        continue
      }
      if (token.type === "command" && token.value === "cr") {
        this.next()
        pushRow()
        continue
      }
      const node = this.parseAtomWithScripts()
      if (node) currentCell.push(node)
      else if (this.peek().type === "space") this.next()
    }

    switch (name) {
      case "matrix":
      case "smallmatrix":
        colAlign = ["c", "c"]
        break
      case "pmatrix":
      case "bmatrix":
      case "Bmatrix":
      case "vmatrix":
      case "Vmatrix":
        colAlign = ["c", "c"]
        break
      case "cases":
        colAlign = ["l", "l"]
        break
      case "aligned":
      case "align":
      case "align*":
      case "split":
      case "gathered":
        colAlign = ["r", "l"]
        break
      case "array":
        colAlign = explicitAlign && explicitAlign.length > 0 ? explicitAlign : ["c", "c"]
        break
      default:
        colAlign = ["c"]
        break
    }

    const node: MathNode = { type: "array", rows, colAlign, environment: name, hlines }
    this.count(node)
    return node
  }
}

// ---------------------------------------------------------------------------
// HTML renderer
// ---------------------------------------------------------------------------

const ESCAPE_MAP: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#x27;" }

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ESCAPE_MAP[char]!)
}

interface RenderState {
  readonly displayMode: boolean
  readonly metrics?: MathMetrics
  readonly strict: NonNullable<KatexOptions["strict"]>
}

function renderHtml(nodes: readonly MathNode[], state: RenderState): string {
  return nodes.map((node) => renderNode(node, state)).join("")
}

function classForFamily(family: string): string {
  return `m${family}`
}

function renderNode(node: MathNode, state: RenderState): string {
  switch (node.type) {
    case "ordgroup":
      return renderHtml(node.body, state)
    case "mathord":
      return `<span class="mord mathnormal">${escapeHtml(node.text)}</span>`
    case "textord":
      return `<span class="mord">${escapeHtml(node.text)}</span>`
    case "atom":
      return `<span class="${classForFamily(node.family)}">${escapeHtml(node.text)}</span>`
    case "op": {
      const limits = node.limits && state.displayMode
      return `<span class="mop${limits ? " op-limits" : ""}">${escapeHtml(node.text)}</span>`
    }
    case "operatorname":
      return `<span class="mop operatorname">${escapeHtml(node.text)}</span>`
    case "frac": {
      const numerator = renderHtml(node.numerator, state)
      const denominator = renderHtml(node.denominator, state)
      if (node.variant === "binom") {
        return `<span class="mord mfrac mbinom"><span class="vlist"><span class="vlist-t vlist-t2"><span class="vlist-r"><span class="vlist" style="height:1.2em"><span class="vlist-s">(</span><span class="frac-line" style="border-bottom-width:0"></span><span class="vlist-s">)</span></span></span></span></span><span class="mfrac-num">${numerator}</span><span class="mfrac-den">${denominator}</span></span>`
      }
      const sizing = node.variant === "dfrac" ? " display" : node.variant === "tfrac" ? " text" : ""
      return `<span class="mord mfrac${sizing}"><span class="mfrac-num">${numerator}</span><span class="frac-line" style="border-bottom-width:0.04em"></span><span class="mfrac-den">${denominator}</span></span>`
    }
    case "sqrt": {
      const index = node.index ? `<span class="root">${renderHtml(node.index, state)}</span>` : ""
      return `<span class="mord sqrt">${index}<span class="sqrt-sign">√</span><span class="vlist" style="border-top-width:0.04em">${renderHtml(node.body, state)}</span></span>`
    }
    case "supsub": {
      const base = Array.isArray(node.base) ? renderHtml(node.base, state) : renderNode(node.base, state)
      const sup = node.sup ? `<span class="msupsub-sup">${renderHtml(node.sup, state)}</span>` : ""
      const sub = node.sub ? `<span class="msupsub-sub">${renderHtml(node.sub, state)}</span>` : ""
      const layout = node.sup && node.sub ? "msupsub-both" : node.sup ? "msupsub-sup-only" : "msupsub-sub-only"
      return `<span class="mord ${layout}">${base}<span class="msupsub">${sup}${sub}</span></span>`
    }
    case "accent":
      return `<span class="mord accent"><span class="accent-body">${renderHtml(node.body, state)}</span><span class="accent-label">${escapeHtml(node.label)}</span></span>`
    case "styling":
      return `<span class="mord" style="font-family:var(--katex-${node.style},inherit)">${renderHtml(node.body, state)}</span>`
    case "text":
      return `<span class="mord text" style="font-style:${node.style === "italic" ? "italic" : "normal"};font-weight:${node.style === "bold" ? "bold" : "normal"}">${escapeHtml(node.body)}</span>`
    case "spacing":
      return `<span class="mspace" style="margin-right:${node.width}"></span>`
    case "array": {
      const rows = node.rows
        .filter((row) => row.some((cell) => cell.length > 0))
        .map((row, rowIndex) => {
          const cells = row
            .map((cell, cellIndex) => {
              const align = node.colAlign[cellIndex] ?? node.colAlign[node.colAlign.length - 1] ?? "c"
              return `<span class="mtd" style="text-align:${align === "l" ? "left" : align === "r" ? "right" : "center"}">${renderHtml(cell, state)}</span>`
            })
            .join("")
          const line = node.hlines[rowIndex] ? ' style="border-top:0.04em solid currentColor"' : ""
          return `<span class="mtr"${line}>${cells}</span>`
        })
        .join("")
      const wrapped = wrapDelimiters(node.environment, rows)
      return `<span class="mord mtable">${wrapped}</span>`
    }
    case "leftright":
      return `<span class="minner leftright"><span class="delimsizing left">${escapeHtml(node.left)}</span>${renderHtml(node.body, state)}<span class="delimsizing right">${escapeHtml(node.right)}</span></span>`
    case "color":
      return `<span class="mord" style="color:${escapeHtml(node.color)}">${renderHtml(node.body, state)}</span>`
    case "rule":
      return `<span class="rule" style="width:${escapeHtml(node.width)};height:${escapeHtml(node.height)};display:inline-block;background:currentColor"></span>`
    case "phantom":
      return `<span class="mord" style="visibility:hidden">${renderHtml(node.body, state)}</span>`
    default:
      return ""
  }
}

function wrapDelimiters(environment: string, rows: string): string {
  switch (environment) {
    case "pmatrix":
      return `<span class="delimsizing">(</span>${rows}<span class="delimsizing">)</span>`
    case "bmatrix":
      return `<span class="delimsizing">[</span>${rows}<span class="delimsizing">]</span>`
    case "Bmatrix":
      return `<span class="delimsizing">{</span>${rows}<span class="delimsizing">}</span>`
    case "vmatrix":
      return `<span class="delimsizing">|</span>${rows}<span class="delimsizing">|</span>`
    case "Vmatrix":
      return `<span class="delimsizing">‖</span>${rows}<span class="delimsizing">‖</span>`
    case "cases":
      return `<span class="delimsizing">{</span>${rows}`
    default:
      return rows
  }
}

// ---------------------------------------------------------------------------
// MathML renderer
// ---------------------------------------------------------------------------

function renderMathML(nodes: readonly MathNode[], displayMode: boolean, tex: string): string {
  const body = nodes.map(renderMathMLNode).join("")
  const display = displayMode ? ' display="block"' : ""
  return `<math xmlns="http://www.w3.org/1998/Math/MathML"${display}><semantics><mrow>${body}</mrow><annotation encoding="application/x-tex">${escapeHtml(tex)}</annotation></semantics></math>`
}

function renderMathMLNode(node: MathNode): string {
  switch (node.type) {
    case "ordgroup":
      return `<mrow>${node.body.map(renderMathMLNode).join("")}</mrow>`
    case "mathord":
    case "textord":
      return /^[A-Za-z]$/.test(node.text) ? `<mi>${escapeHtml(node.text)}</mi>` : `<mn>${escapeHtml(node.text)}</mn>`
    case "atom":
      return node.family === "bin" || node.family === "rel" ? `<mo>${escapeHtml(node.text)}</mo>` : `<mo>${escapeHtml(node.text)}</mo>`
    case "op":
      return `<mo>${escapeHtml(node.text)}</mo>`
    case "operatorname":
      return `<mi>${escapeHtml(node.text)}</mi>`
    case "frac":
      return `<mfrac>${`<mrow>${node.numerator.map(renderMathMLNode).join("")}</mrow>`}${`<mrow>${node.denominator.map(renderMathMLNode).join("")}</mrow>`}</mfrac>`
    case "sqrt":
      return node.index
        ? `<mroot>${`<mrow>${node.body.map(renderMathMLNode).join("")}</mrow>`}${`<mrow>${node.index.map(renderMathMLNode).join("")}</mrow>`}</mroot>`
        : `<msqrt>${node.body.map(renderMathMLNode).join("")}</msqrt>`
    case "supsub": {
      const base = Array.isArray(node.base)
        ? `<mrow>${node.base.map(renderMathMLNode).join("")}</mrow>`
        : renderMathMLNode(node.base)
      if (node.sup && node.sub) {
        return `<msubsup>${base}${`<mrow>${node.sub.map(renderMathMLNode).join("")}</mrow>`}${`<mrow>${node.sup.map(renderMathMLNode).join("")}</mrow>`}</msubsup>`
      }
      if (node.sup) return `<msup>${base}${`<mrow>${node.sup.map(renderMathMLNode).join("")}</mrow>`}</msup>`
      return `<msub>${base}${`<mrow>${node.sub!.map(renderMathMLNode).join("")}</mrow>`}</msub>`
    }
    case "accent":
      return `<mover accent="true">${`<mrow>${node.body.map(renderMathMLNode).join("")}</mrow>`}<mo>${escapeHtml(node.label)}</mo></mover>`
    case "styling": {
      const variant =
        node.style === "bold"
          ? "bold"
          : node.style === "double-struck"
            ? "double-struck"
            : node.style === "script"
              ? "script"
              : node.style === "fraktur"
                ? "fraktur"
                : node.style === "monospace"
                  ? "monospace"
                  : node.style === "sans-serif"
                    ? "sans-serif"
                    : "normal"
      return `<mstyle mathvariant="${variant}">${`<mrow>${node.body.map(renderMathMLNode).join("")}</mrow>`}</mstyle>`
    }
    case "text":
      return `<mtext>${escapeHtml(node.body)}</mtext>`
    case "spacing":
      return `<mspace width="${escapeHtml(node.width)}"></mspace>`
    case "array": {
      const rows = node.rows
        .filter((row) => row.some((cell) => cell.length > 0))
        .map((row) => `<mtr>${row.map((cell) => `<mtd>${cell.map(renderMathMLNode).join("")}</mtd>`).join("")}</mtr>`)
        .join("")
      return `<mtable>${rows}</mtable>`
    }
    case "leftright":
      return `<mrow><mo stretchy="true">${escapeHtml(node.left)}</mo>${node.body.map(renderMathMLNode).join("")}<mo stretchy="true">${escapeHtml(node.right)}</mo></mrow>`
    case "color":
      return `<mstyle mathcolor="${escapeHtml(node.color)}">${`<mrow>${node.body.map(renderMathMLNode).join("")}</mrow>`}</mstyle>`
    case "rule":
      return `<mspace width="${escapeHtml(node.width)}" height="${escapeHtml(node.height)}"></mspace>`
    case "phantom":
      return `<mphantom>${node.body.map(renderMathMLNode).join("")}</mphantom>`
    default:
      return ""
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export interface RenderResult {
  readonly html: string
  readonly mathml: string
  readonly tree: MathNode[]
}

/** Parse TeX into an AST. Throws `ParseError` on invalid input. */
export function parse(tex: string, options: KatexOptions = {}): MathNode[] {
  const parser = new Parser(tex, options)
  return parser.parse()
}

/** Render TeX to HTML, MathML, or both. */
export function renderToString(tex: string, options: KatexOptions = {}): string {
  const metrics = options.metrics
  const started = performance.now()
  const output = options.output ?? "htmlAndMathml"
  const displayMode = options.displayMode ?? false
  try {
    const tree = parse(tex, options)
    if (metrics) metrics.expressions++
    const state: RenderState = { displayMode, metrics, strict: options.strict ?? "warn" }
    const html = output === "mathml" ? "" : renderHtml(tree, state)
    const mathml = output === "html" ? "" : renderMathML(tree, displayMode, tex)
    const body =
      output === "htmlAndMathml"
        ? `<span class="katex-mathml">${mathml}</span><span class="katex-html" aria-hidden="true">${html}</span>`
        : output === "html"
          ? html
          : mathml
    if (output === "mathml") return mathml
    const wrapperClass = displayMode ? "katex-display" : "katex"
    return `<span class="${wrapperClass}">${body}</span>`
  } catch (error) {
    if (metrics) metrics.errors++
    if (options.throwOnError ?? true) throw error
    const message = error instanceof Error ? error.message : String(error)
    const color = options.errorColor ?? "#cc0000"
    return `<span class="katex-error" title="${escapeHtml(message)}" style="color:${color}">${escapeHtml(tex)}</span>`
  } finally {
    if (metrics) metrics.durationMs += performance.now() - started
  }
}

/** Render into a DOM-like target (`innerHTML` sink). */
export function render(tex: string, element: { innerHTML: string }, options: KatexOptions = {}): void {
  element.innerHTML = renderToString(tex, options)
}

/** Structured render for callers that want the AST and both serialisations. */
export function renderToResult(tex: string, options: KatexOptions = {}): RenderResult {
  const tree = parse(tex, options)
  const state: RenderState = { displayMode: options.displayMode ?? false, metrics: options.metrics, strict: options.strict ?? "warn" }
  return {
    tree,
    html: renderHtml(tree, state),
    mathml: renderMathML(tree, options.displayMode ?? false, tex),
  }
}

/** TeX commands known to this implementation (useful for editors and docs). */
export function supportedCommands(): string[] {
  return [
    ...Object.keys(GREEK),
    ...Object.keys(BINARY),
    ...Object.keys(RELATION),
    ...Object.keys(ORDINARY),
    ...Object.keys(BIG_OPERATORS),
    ...Object.keys(ACCENTS),
    ...Object.keys(SPACES),
    ...FUNCTIONS,
    "frac",
    "dfrac",
    "tfrac",
    "binom",
    "sqrt",
    "left",
    "right",
    "text",
    "mathbf",
    "mathbb",
    "mathcal",
    "mathfrak",
    "operatorname",
    "color",
    "textcolor",
    "begin",
    "end",
    "phantom",
    "rule",
  ].sort()
}

export const katex = { renderToString, render, parse, renderToResult, supportedCommands, version: VERSION }
