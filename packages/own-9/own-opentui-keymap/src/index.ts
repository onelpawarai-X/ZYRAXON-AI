// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Keybinding engine for terminal applications.
 *
 * Features: single keys, modifier combos, multi-key sequences with a timeout,
 * leaders, modal layers, conflict detection, help generation and metrics.
 */

export interface KeyCombo {
  key: string
  ctrl: boolean
  shift: boolean
  alt: boolean
  meta: boolean
}

export interface KeyEventLike {
  name: string
  ctrl?: boolean
  shift?: boolean
  meta?: boolean
  alt?: boolean
}

export interface Binding {
  /** Normalised combo string, e.g. `ctrl+shift+p` or `g g`. */
  combo: string
  keys: KeyCombo[]
  handler: (event: KeyEventLike) => void | boolean
  description?: string
  mode?: string
  /** When false the event keeps bubbling (default `true`). */
  preventDefault?: boolean
}

export interface KeymapOptions {
  /** Milliseconds allowed between sequence steps (default `1000`). */
  sequenceTimeout?: number
  /** Leader combo that prefixes sequences (e.g. `ctrl+space`). */
  leader?: string
}

export interface HandleResult {
  matched: boolean
  binding?: Binding
  /** True when the input is a valid prefix of a longer sequence. */
  pending: boolean
  /** Sequence accumulated so far, space separated. */
  sequence: string
  /** True when the handler asked to stop propagation. */
  preventDefault: boolean
}

export interface KeymapMetrics {
  handled: number
  missed: number
  pending: number
  timeouts: number
  bindings: number
}

const MODIFIER_ALIASES: Record<string, 'ctrl' | 'shift' | 'alt' | 'meta'> = {
  ctrl: 'ctrl',
  control: 'ctrl',
  shift: 'shift',
  alt: 'alt',
  opt: 'alt',
  option: 'alt',
  meta: 'meta',
  cmd: 'meta',
  command: 'meta',
  super: 'meta',
}

const KEY_ALIASES: Record<string, string> = {
  esc: 'escape',
  escape: 'escape',
  return: 'enter',
  enter: 'enter',
  space: 'space',
  tab: 'tab',
  backspace: 'backspace',
  bs: 'backspace',
  del: 'delete',
  delete: 'delete',
  ins: 'insert',
  insert: 'insert',
  up: 'up',
  down: 'down',
  left: 'left',
  right: 'right',
  home: 'home',
  end: 'end',
  pageup: 'pageup',
  pgup: 'pageup',
  pagedown: 'pagedown',
  pgdn: 'pagedown',
  plus: '+',
  minus: '-',
}

/** Parse a combo like `ctrl+shift+a`, `alt+left` or `f5`. */
export function parseKeyCombo(input: string): KeyCombo {
  const parts = input
    .trim()
    .toLowerCase()
    .split('+')
    .filter((part) => part !== '')
  const combo: KeyCombo = { key: '', ctrl: false, shift: false, alt: false, meta: false }
  for (const part of parts) {
    const modifier = MODIFIER_ALIASES[part]
    if (modifier) {
      combo[modifier] = true
      continue
    }
    combo.key = KEY_ALIASES[part] ?? part
  }
  if (combo.key === '') throw new TypeError(`invalid key combo: ${input}`)
  return combo
}

/** Serialise a combo back to canonical form. */
export function formatKeyCombo(combo: KeyCombo): string {
  const parts: string[] = []
  if (combo.ctrl) parts.push('ctrl')
  if (combo.alt) parts.push('alt')
  if (combo.shift) parts.push('shift')
  if (combo.meta) parts.push('meta')
  parts.push(combo.key)
  return parts.join('+')
}

export function normalizeEvent(event: KeyEventLike): KeyCombo {
  return {
    key: (KEY_ALIASES[event.name.toLowerCase()] ?? event.name.toLowerCase()) as string,
    ctrl: Boolean(event.ctrl),
    shift: Boolean(event.shift),
    alt: Boolean(event.alt),
    meta: Boolean(event.meta),
  }
}

export function combosEqual(a: KeyCombo, b: KeyCombo): boolean {
  return a.key === b.key && a.ctrl === b.ctrl && a.shift === b.shift && a.alt === b.alt && a.meta === b.meta
}

export class Keymap {
  private bindings: Binding[] = []
  private modeStack: string[] = ['default']
  private pending: KeyCombo[] = []
  private pendingAt = 0
  private leader: KeyCombo | undefined
  private readonly options: KeymapOptions
  readonly metrics: KeymapMetrics = { handled: 0, missed: 0, pending: 0, timeouts: 0, bindings: 0 }

  constructor(options: KeymapOptions = {}) {
    this.options = options
    if (options.leader) this.leader = parseKeyCombo(options.leader)
  }

  get mode(): string {
    return this.modeStack[this.modeStack.length - 1] ?? 'default'
  }

  setLeader(combo: string | undefined): this {
    this.leader = combo ? parseKeyCombo(combo) : undefined
    return this
  }

  pushMode(mode: string): this {
    this.modeStack.push(mode)
    return this
  }

  popMode(): string | undefined {
    if (this.modeStack.length <= 1) return undefined
    return this.modeStack.pop()
  }

  setMode(mode: string): this {
    this.modeStack = [mode]
    return this
  }

  /** Register a binding. Combos may be space separated for sequences. */
  bind(combo: string, handler: Binding['handler'], options: Omit<Binding, 'combo' | 'keys' | 'handler'> = {}): this {
    const keys = combo
      .trim()
      .split(/\s+/)
      .map((part) => parseKeyCombo(part))
    const binding: Binding = {
      combo: keys.map(formatKeyCombo).join(' '),
      keys,
      handler,
      description: options.description,
      mode: options.mode,
      preventDefault: options.preventDefault ?? true,
    }
    this.bindings.push(binding)
    this.metrics.bindings = this.bindings.length
    return this
  }

  unbind(combo: string): this {
    const target = combo
      .trim()
      .split(/\s+/)
      .map((part) => formatKeyCombo(parseKeyCombo(part)))
      .join(' ')
    this.bindings = this.bindings.filter((binding) => binding.combo !== target)
    this.metrics.bindings = this.bindings.length
    return this
  }

  list(): Binding[] {
    return [...this.bindings]
  }

  /** Duplicate combos in the same mode. */
  conflicts(): Array<{ combo: string; count: number }> {
    const counts = new Map<string, number>()
    for (const binding of this.bindings) {
      const key = `${binding.mode ?? '*'}:${binding.combo}`
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    return [...counts.entries()]
      .filter(([, count]) => count > 1)
      .map(([key, count]) => ({ combo: key.slice(key.indexOf(':') + 1), count }))
  }

  /** Sorted help entries for the active mode (and global bindings). */
  help(mode = this.mode): Array<{ combo: string; description: string }> {
    return this.bindings
      .filter((binding) => !binding.mode || binding.mode === mode)
      .filter((binding) => Boolean(binding.description))
      .map((binding) => ({ combo: binding.combo, description: binding.description! }))
      .sort((a, b) => a.combo.localeCompare(b.combo))
  }

  /** Reset any partially matched sequence. */
  reset(): void {
    this.pending = []
    this.pendingAt = 0
  }

  get pendingSequence(): string {
    return this.pending.map(formatKeyCombo).join(' ')
  }

  /**
   * Feed a key event. `now` (ms) drives sequence timeouts deterministically.
   */
  handle(event: KeyEventLike, now = Date.now()): HandleResult {
    const combo = normalizeEvent(event)
    if (this.pending.length > 0 && now - this.pendingAt > (this.options.sequenceTimeout ?? 1000)) {
      this.metrics.timeouts++
      this.reset()
    }

    const sequence = [...this.pending, combo]
    const mode = this.mode
    const candidates = this.bindings
      .filter((binding) => !binding.mode || binding.mode === mode)
      .sort((a, b) => Number(Boolean(b.mode)) - Number(Boolean(a.mode)))

    const exact = candidates.find(
      (binding) => binding.keys.length === sequence.length && binding.keys.every((key, index) => combosEqual(key, sequence[index]!)),
    )
    if (exact) {
      this.reset()
      this.metrics.handled++
      const result = exact.handler(event)
      return {
        matched: true,
        binding: exact,
        pending: false,
        sequence: sequence.map(formatKeyCombo).join(' '),
        preventDefault: result === false ? false : exact.preventDefault ?? true,
      }
    }

    const isPrefix = candidates.some(
      (binding) =>
        binding.keys.length > sequence.length &&
        sequence.every((key, index) => combosEqual(key, binding.keys[index]!)),
    )
    if (isPrefix) {
      this.pending = sequence
      this.pendingAt = now
      this.metrics.pending++
      return {
        matched: false,
        pending: true,
        sequence: sequence.map(formatKeyCombo).join(' '),
        preventDefault: false,
      }
    }

    this.metrics.missed++
    this.reset()
    return { matched: false, pending: false, sequence: sequence.map(formatKeyCombo).join(' '), preventDefault: false }
  }

  /** Expand a leader-prefixed combo, e.g. `leader+p` → `ctrl+space p`. */
  withLeader(combo: string): string {
    if (!this.leader) return combo
    return `${formatKeyCombo(this.leader)} ${combo}`
  }
}

export function createKeymap(options: KeymapOptions = {}): Keymap {
  return new Keymap(options)
}
