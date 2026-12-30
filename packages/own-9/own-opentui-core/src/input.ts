// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Keyboard, mouse and paste parsing for terminal input streams.
 *
 * Handles legacy escape sequences (CSI/SS3), xterm modifier encoding, SGR mouse
 * reporting, bracketed paste and multi-byte UTF-8. A stateful `InputParser`
 * keeps incomplete sequences buffered between chunks.
 */

export interface KeyEvent {
  type: 'key'
  /** Normalised key name: `a`, `enter`, `up`, `f5`, `space`, `é`, … */
  name: string
  /** Raw sequence that produced the event. */
  sequence: string
  ctrl: boolean
  shift: boolean
  meta: boolean
}

export interface MouseEvent {
  type: 'mouse'
  action: 'press' | 'release' | 'move' | 'scroll'
  button: number
  x: number
  y: number
  /** Positive for wheel up, negative for wheel down. */
  scroll?: number
  ctrl: boolean
  shift: boolean
  meta: boolean
}

export interface PasteEvent {
  type: 'paste'
  text: string
}

export interface FocusEvent {
  type: 'focus'
  focused: boolean
}

export type InputEvent = KeyEvent | MouseEvent | PasteEvent | FocusEvent

export interface ParseOptions {
  /** Emit mouse events from SGR sequences (default `true`). */
  mouse?: boolean
}

const CONTROL_NAMES: Record<number, string> = {
  0x00: 'space',
  0x09: 'tab',
  0x0a: 'enter',
  0x0d: 'enter',
  0x1b: 'escape',
  0x7f: 'backspace',
  0x08: 'backspace',
  0x20: 'space',
}

const CSI_FINAL: Record<string, string> = {
  A: 'up',
  B: 'down',
  C: 'right',
  D: 'left',
  H: 'home',
  F: 'end',
  E: 'clear',
  Z: 'tab',
  P: 'f1',
  Q: 'f2',
  R: 'f3',
  S: 'f4',
}

const CSI_TILDE: Record<number, string> = {
  1: 'home',
  2: 'insert',
  3: 'delete',
  4: 'end',
  5: 'pageup',
  6: 'pagedown',
  7: 'home',
  8: 'end',
  11: 'f1',
  12: 'f2',
  13: 'f3',
  14: 'f4',
  15: 'f5',
  17: 'f6',
  18: 'f7',
  19: 'f8',
  20: 'f9',
  21: 'f10',
  23: 'f11',
  24: 'f12',
}

function modifiers(value: number): { shift: boolean; meta: boolean; ctrl: boolean } {
  const flags = value - 1
  return { shift: (flags & 1) !== 0, meta: (flags & 2) !== 0, ctrl: (flags & 4) !== 0 }
}

function decodeUtf8(chunk: string, index: number): { text: string; length: number } | undefined {
  const code = chunk.codePointAt(index)
  if (code === undefined) return undefined
  const text = String.fromCodePoint(code)
  return { text, length: text.length }
}

/**
 * Parse a chunk of raw terminal input. Returns the events found and the number of
 * characters that belong to an incomplete trailing sequence.
 */
export function parseInput(chunk: string, options: ParseOptions = {}): { events: InputEvent[]; rest: string } {
  const mouse = options.mouse ?? true
  const events: InputEvent[] = []
  let index = 0

  while (index < chunk.length) {
    const char = chunk[index]!
    const code = chunk.charCodeAt(index)

    if (char === '\u001b') {
      // Bracketed paste
      if (chunk.startsWith('\u001b[200~', index)) {
        const end = chunk.indexOf('\u001b[201~', index + 6)
        if (end === -1) return { events, rest: chunk.slice(index) }
        events.push({ type: 'paste', text: chunk.slice(index + 6, end) })
        index = end + 6
        continue
      }
      // Focus reporting
      if (chunk.startsWith('\u001b[I', index)) {
        events.push({ type: 'focus', focused: true })
        index += 3
        continue
      }
      if (chunk.startsWith('\u001b[O', index)) {
        events.push({ type: 'focus', focused: false })
        index += 3
        continue
      }
      // SGR mouse: ESC [ < b ; x ; y M|m
      if (mouse && chunk.startsWith('\u001b[<', index)) {
        const match = /^\u001b\[<(\d+);(\d+);(\d+)([Mm])/.exec(chunk.slice(index))
        if (!match) return { events, rest: chunk.slice(index) }
        const button = Number(match[1])
        const x = Number(match[2]) - 1
        const y = Number(match[3]) - 1
        const shift = (button & 4) !== 0
        const meta = (button & 8) !== 0
        const ctrl = (button & 16) !== 0
        const motion = (button & 32) !== 0
        const wheel = (button & 64) !== 0
        const base = button & 0b11
        if (wheel) {
          events.push({
            type: 'mouse',
            action: 'scroll',
            button: base,
            x,
            y,
            scroll: base === 0 ? 1 : -1,
            ctrl,
            shift,
            meta,
          })
        } else {
          events.push({
            type: 'mouse',
            action: match[4] === 'm' ? 'release' : motion ? 'move' : 'press',
            button: base,
            x,
            y,
            ctrl,
            shift,
            meta,
          })
        }
        index += match[0].length
        continue
      }
      // CSI
      if (chunk[index + 1] === '[') {
        const match = /^\u001b\[([0-9;]*)([A-Za-z~])/.exec(chunk.slice(index))
        if (!match) return { events, rest: chunk.slice(index) }
        const params = match[1]!.split(';').filter((part) => part !== '').map(Number)
        const final = match[2]!
        const modifierValue = params.length > 1 ? params[params.length - 1]! : 1
        const mods = modifiers(modifierValue || 1)
        const sequence = match[0]
        if (final === '~') {
          const name = CSI_TILDE[params[0] ?? 0]
          if (name) events.push({ type: 'key', name, sequence, ...mods })
        } else if (final === 'u') {
          // Kitty keyboard protocol: CSI codepoint ; modifiers u
          const codePoint = params[0] ?? 0
          const name = codePoint === 0x20 ? 'space' : String.fromCodePoint(codePoint)
          events.push({ type: 'key', name, sequence, ...mods })
        } else {
          const name = CSI_FINAL[final]
          if (name) events.push({ type: 'key', name, sequence, ...mods })
        }
        index += sequence.length
        continue
      }
      // SS3: ESC O A
      if (chunk[index + 1] === 'O') {
        const final = chunk[index + 2]
        if (final === undefined) return { events, rest: chunk.slice(index) }
        const name = CSI_FINAL[final]
        if (name) events.push({ type: 'key', name, sequence: chunk.slice(index, index + 3), ctrl: false, shift: false, meta: false })
        index += 3
        continue
      }
      // Alt + character
      const decoded = decodeUtf8(chunk, index + 1)
      if (!decoded) return { events, rest: chunk.slice(index) }
      events.push({
        type: 'key',
        name: decoded.text === ' ' ? 'space' : decoded.text,
        sequence: chunk.slice(index, index + 1 + decoded.length),
        ctrl: false,
        shift: false,
        meta: true,
      })
      index += 1 + decoded.length
      continue
    }

    if (code < 0x20 || code === 0x7f) {
      const name = CONTROL_NAMES[code] ?? String.fromCharCode(code + 96)
      events.push({
        type: 'key',
        name,
        sequence: char,
        ctrl: code !== 0x09 && code !== 0x0a && code !== 0x0d && code !== 0x1b,
        shift: false,
        meta: false,
      })
      index++
      continue
    }

    const decoded = decodeUtf8(chunk, index)!
    events.push({
      type: 'key',
      name: decoded.text === ' ' ? 'space' : decoded.text,
      sequence: decoded.text,
      ctrl: false,
      shift: /[A-Z]/.test(decoded.text),
      meta: false,
    })
    index += decoded.length
  }

  return { events, rest: '' }
}

/** Stateful parser that buffers partial escape sequences across reads. */
export class InputParser {
  private buffer = ''
  private readonly options: ParseOptions

  constructor(options: ParseOptions = {}) {
    this.options = options
  }

  write(chunk: string): InputEvent[] {
    const { events, rest } = parseInput(this.buffer + chunk, this.options)
    this.buffer = rest
    return events
  }

  get pending(): string {
    return this.buffer
  }

  reset(): void {
    this.buffer = ''
  }
}

/** Enable/disable the terminal modes the renderer relies on. */
export function enableTerminalModes(mouse = true, focus = true): string {
  let output = '\u001b[?1049h\u001b[?25l\u001b[?7l'
  if (mouse) output += '\u001b[?1000h\u001b[?1002h\u001b[?1006h'
  if (focus) output += '\u001b[?1004h'
  output += '\u001b[?2004h'
  return output
}

export function disableTerminalModes(mouse = true, focus = true): string {
  let output = '\u001b[?2004l'
  if (focus) output += '\u001b[?1004l'
  if (mouse) output += '\u001b[?1006l\u001b[?1002l\u001b[?1000l'
  output += '\u001b[?7h\u001b[?25h\u001b[?1049l'
  return output
}
