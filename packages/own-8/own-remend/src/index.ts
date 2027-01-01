// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Complete partially streamed Markdown.
 *
 * A model streaming tokens emits `**bold` before `bold**`; rendering that
 * intermediate state shows a literal asterisk. `remend` appends the closing
 * delimiters for the constructs that are currently open, so every intermediate
 * frame renders correctly.
 */

export interface RemendOptions {
  readonly linkMode?: "protocol" | "text-only"
  readonly images?: boolean
  readonly bold?: boolean
  readonly italic?: boolean
  readonly strikethrough?: boolean
  readonly inlineCode?: boolean
  readonly codeBlock?: boolean
  readonly katex?: boolean
  readonly linkProtocol?: string
}

export interface RemendMetricsSnapshot {
  completions: number
  writes: number
  characters: number
  durationMs: number
}

export class RemendMetrics {
  completions = 0
  writes = 0
  characters = 0
  durationMs = 0

  snapshot(): RemendMetricsSnapshot {
    return {
      completions: this.completions,
      writes: this.writes,
      characters: this.characters,
      durationMs: this.durationMs,
    }
  }

  reset(): void {
    this.completions = 0
    this.writes = 0
    this.characters = 0
    this.durationMs = 0
  }
}

const DEFAULTS: Required<Omit<RemendOptions, "linkProtocol">> & { linkProtocol: string } = {
  linkMode: "protocol",
  images: true,
  bold: true,
  italic: true,
  strikethrough: true,
  inlineCode: true,
  codeBlock: true,
  katex: true,
  linkProtocol: "https://",
}

interface FenceInfo {
  open: boolean
  marker: string
  /** Text with fenced regions replaced by spaces (same length). */
  masked: string
}

function maskFences(text: string): FenceInfo {
  const lines = text.split("\n")
  let open = false
  let marker = ""
  let masked = ""
  let offset = 0
  for (const line of lines) {
    const trimmed = line.trimStart()
    const match = /^(`{3,}|~{3,})/.exec(trimmed)
    let replaced = line
    if (match) {
      const run = match[1]!
      if (!open) {
        open = true
        marker = run
        replaced = " ".repeat(line.length)
      } else if (run[0] === marker[0] && run.length >= marker.length) {
        open = false
        marker = ""
        replaced = " ".repeat(line.length)
      }
    }
    if (open && !match) replaced = " ".repeat(line.length)
    masked += replaced + (offset + line.length < text.length ? "\n" : "")
    offset += line.length + 1
  }
  return { open, marker, masked }
}

/** Replace inline code spans with spaces so delimiters inside code are ignored. */
function maskInlineCode(text: string): string {
  return text.replace(/(`+)([\s\S]*?)\1/g, (match) => " ".repeat(match.length))
}

function countDelimiter(text: string, delimiter: string): number {
  let count = 0
  let index = 0
  while (true) {
    const found = text.indexOf(delimiter, index)
    if (found === -1) break
    if (found > 0 && text[found - 1] === "\\") {
      index = found + delimiter.length
      continue
    }
    count++
    index = found + delimiter.length
  }
  return count
}

function countOpeners(text: string, delimiter: string): number {
  let count = 0
  let index = 0
  while (true) {
    const found = text.indexOf(delimiter, index)
    if (found === -1) break
    const escaped = found > 0 && text[found - 1] === "\\"
    const next = text[found + delimiter.length] ?? ""
    if (!escaped && next !== "" && !/\s/.test(next)) count++
    index = found + delimiter.length
  }
  return count
}

function countClosers(text: string, delimiter: string): number {
  let count = 0
  let index = 0
  while (true) {
    const found = text.indexOf(delimiter, index)
    if (found === -1) break
    const escaped = found > 0 && text[found - 1] === "\\"
    const previous = found > 0 ? text[found - 1]! : ""
    if (!escaped && previous !== "" && !/\s/.test(previous)) count++
    index = found + delimiter.length
  }
  return count
}

function openEmphasis(text: string, delimiter: string): boolean {
  return countOpeners(text, delimiter) > countClosers(text, delimiter)
}

function openInlineCodeRun(text: string): string | null {
  let index = 0
  let open: string | null = null
  while (index < text.length) {
    if (text[index] !== "`") {
      index++
      continue
    }
    let end = index
    while (end < text.length && text[end] === "`") end++
    const run = text.slice(index, end)
    if (open === null) open = run
    else if (run.length === open.length) open = null
    index = end
  }
  return open
}

function unbalancedLink(text: string, image: boolean): string | null {
  const openToken = image ? "![" : "["
  let index = text.lastIndexOf(openToken)
  if (index === -1) return null
  if (!image && index > 0 && text[index - 1] === "!") return null
  const rest = text.slice(index + openToken.length)
  if (rest.includes("](")) {
    if (rest.includes(")")) return null
    return ")"
  }
  if (rest.includes("]")) return null
  return "]"
}

/**
 * Complete open Markdown constructs in `text`.
 *
 * The returned string always starts with the input; only closing delimiters
 * (and, in `protocol` mode, an empty link target) are appended.
 */
export function remend(text: string, options: RemendOptions = {}): string {
  if (!text) return text
  const config = { ...DEFAULTS, ...options }
  const fences = maskFences(text)
  let output = text
  let suffix = ""

  if (fences.open && config.codeBlock) {
    if (!output.endsWith("\n")) suffix += "\n"
    suffix += fences.marker
    return output + suffix
  }

  const masked = maskInlineCode(fences.masked)
  if (config.inlineCode) {
    const open = openInlineCodeRun(fences.masked)
    if (open) suffix += open
  }

  const withoutStrong = masked.replace(/\*\*|__/g, "")
  if (config.bold) {
    if (openEmphasis(masked, "**")) suffix += "**"
    else if (openEmphasis(masked, "__")) suffix += "__"
  }
  if (config.strikethrough && openEmphasis(withoutStrong, "~~")) suffix += "~~"
  if (config.italic) {
    const withoutStrike = withoutStrong.replace(/~~/g, "")
    if (openEmphasis(withoutStrike, "*")) suffix += "*"
    else if (openEmphasis(withoutStrike, "_")) suffix += "_"
  }

  if (config.images) {
    const image = unbalancedLink(masked, true)
    if (image === "]") suffix += config.linkMode === "protocol" ? `](${config.linkProtocol}` : "]"
    else if (image === ")") suffix += ")"
  }
  const link = unbalancedLink(masked, false)
  if (link === "]") suffix += config.linkMode === "protocol" ? `](${config.linkProtocol}` : "]"
  else if (link === ")") suffix += ")"

  if (config.katex) {
    const doubleDollars = countDelimiter(masked, "$$")
    if (doubleDollars % 2 === 1) suffix += "$$"
    else {
      const singleDollars = countDelimiter(masked.replace(/\$\$/g, ""), "$")
      if (singleDollars % 2 === 1) suffix += "$"
    }
  }

  return output + suffix
}

/** Streaming wrapper that re-completes the buffer on every chunk. */
export class RemendStream {
  readonly #options: RemendOptions
  readonly metrics?: RemendMetrics
  #buffer = ""

  constructor(options: RemendOptions = {}, metrics?: RemendMetrics) {
    this.#options = options
    this.metrics = metrics
  }

  get text(): string {
    return this.#buffer
  }

  get completed(): string {
    return remend(this.#buffer, this.#options)
  }

  write(chunk: string): string {
    const started = performance.now()
    this.#buffer += chunk
    const completed = remend(this.#buffer, this.#options)
    if (this.metrics) {
      this.metrics.writes++
      this.metrics.characters += chunk.length
      if (completed.length > this.#buffer.length) this.metrics.completions++
      this.metrics.durationMs += performance.now() - started
    }
    return completed
  }

  reset(): void {
    this.#buffer = ""
  }
}

export function createRemendStream(options: RemendOptions = {}, metrics?: RemendMetrics): RemendStream {
  return new RemendStream(options, metrics)
}

export default remend
