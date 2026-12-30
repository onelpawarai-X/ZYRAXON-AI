// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Prompt primitives.
 *
 * Every prompt is a pure state machine driven by `PromptKey` events plus a
 * renderer that turns state into a string. That split keeps the interaction
 * logic fully testable while the IO layer stays replaceable.
 */
import { stringWidth, truncate } from '@zyraxon-ai/own-string-width'
import { cancelSymbol, type PromptIO, type PromptKey, type PromptResult } from './io.ts'

export interface BasePromptOptions {
  message: string
  /** Rendered before the message (default `◆`). */
  symbol?: string
  placeholder?: string
  initialValue?: string
}

export interface TextOptions extends BasePromptOptions {
  defaultValue?: string
  /** Return an error string to reject the submitted value. */
  validate?: (value: string) => string | undefined
}

export interface ConfirmOptions extends BasePromptOptions {
  defaultValue?: boolean
  active?: string
  inactive?: string
}

export interface SelectOption<T = string> {
  value: T
  label?: string
  hint?: string
  disabled?: boolean
}

export interface SelectOptions<T = string> extends BasePromptOptions {
  options: Array<SelectOption<T>>
  maxItems?: number
}

export interface MultiSelectOptions<T = string> extends SelectOptions<T> {
  required?: boolean
}

export interface PromptState {
  message: string
  value: string
  cursor: number
  error?: string
  submitted: boolean
  cancelled: boolean
}

const SYMBOLS = {
  active: '◆',
  submitted: '◇',
  error: '▲',
  cancelled: '■',
  pointer: '›',
  checkboxOn: '◼',
  checkboxOff: '◻',
} as const

/** Insert a character at the cursor. */
export function insertAt(value: string, cursor: number, input: string): { value: string; cursor: number } {
  const next = value.slice(0, cursor) + input + value.slice(cursor)
  return { value: next, cursor: cursor + input.length }
}

export function deleteBefore(value: string, cursor: number): { value: string; cursor: number } {
  if (cursor === 0) return { value, cursor }
  return { value: value.slice(0, cursor - 1) + value.slice(cursor), cursor: cursor - 1 }
}

export function deleteAt(value: string, cursor: number): { value: string; cursor: number } {
  if (cursor >= value.length) return { value, cursor }
  return { value: value.slice(0, cursor) + value.slice(cursor + 1), cursor }
}

/** Render the text prompt line. */
export function renderText(state: PromptState, options: { placeholder?: string; symbol?: string } = {}): string {
  const symbol = state.error ? SYMBOLS.error : state.submitted ? SYMBOLS.submitted : (options.symbol ?? SYMBOLS.active)
  const message = `${symbol} ${state.message}`
  if (state.cancelled) return `${message} (cancelled)\n`
  const value = state.value === '' && options.placeholder ? `\u001b[2m${options.placeholder}\u001b[22m` : state.value
  const error = state.error ? `\n\u001b[31m${state.error}\u001b[39m` : ''
  return `${message}\n  ${value}${error}\n`
}

/** Masked rendering for passwords. */
export function renderPassword(state: PromptState, mask = '•'): string {
  return renderText({ ...state, value: mask.repeat(state.value.length) })
}

/** Apply a key to a text buffer. */
export function applyTextKey(state: PromptState, key: PromptKey): PromptState {
  if (key.ctrl && key.name === 'c') return { ...state, cancelled: true }
  if (key.name === 'enter') return { ...state, submitted: true }
  if (key.name === 'backspace') {
    const next = deleteBefore(state.value, state.cursor)
    return { ...state, ...next, error: undefined }
  }
  if (key.name === 'delete') {
    const next = deleteAt(state.value, state.cursor)
    return { ...state, ...next, error: undefined }
  }
  if (key.name === 'left') return { ...state, cursor: Math.max(0, state.cursor - 1) }
  if (key.name === 'right') return { ...state, cursor: Math.min(state.value.length, state.cursor + 1) }
  if (key.name === 'home' || (key.ctrl && key.name === 'a')) return { ...state, cursor: 0 }
  if (key.name === 'end' || (key.ctrl && key.name === 'e')) return { ...state, cursor: state.value.length }
  if (key.ctrl && key.name === 'u') return { ...state, value: '', cursor: 0 }
  if (key.input && !key.ctrl && !key.meta) {
    const next = insertAt(state.value, state.cursor, key.input)
    return { ...state, ...next, error: undefined }
  }
  return state
}

/** Ask for a line of text. */
export async function text(options: TextOptions, io: PromptIO): Promise<PromptResult<string>> {
  let state: PromptState = {
    message: options.message,
    value: options.initialValue ?? '',
    cursor: (options.initialValue ?? '').length,
    submitted: false,
    cancelled: false,
  }
  io.write(renderText(state, { placeholder: options.placeholder, symbol: options.symbol }))
  for (;;) {
    const key = await io.readKey()
    state = applyTextKey(state, key)
    if (state.cancelled) {
      io.write(renderText(state, { symbol: options.symbol }))
      return cancelSymbol
    }
    if (state.submitted) {
      const value = state.value === '' ? (options.defaultValue ?? '') : state.value
      const error = options.validate?.(value)
      if (error) {
        state = { ...state, submitted: false, error }
        io.write(renderText(state, { placeholder: options.placeholder, symbol: options.symbol }))
        continue
      }
      io.write(renderText({ ...state, value, submitted: true }, { symbol: options.symbol }))
      return value
    }
    io.write(renderText(state, { placeholder: options.placeholder, symbol: options.symbol }))
  }
}

/** Ask for a password. */
export async function password(options: TextOptions, io: PromptIO, mask = '•'): Promise<PromptResult<string>> {
  let state: PromptState = { message: options.message, value: '', cursor: 0, submitted: false, cancelled: false }
  io.write(renderPassword(state, mask))
  for (;;) {
    const key = await io.readKey()
    state = applyTextKey(state, key)
    if (state.cancelled) {
      io.write(`${SYMBOLS.cancelled} ${options.message} (cancelled)\n`)
      return cancelSymbol
    }
    if (state.submitted) {
      const error = options.validate?.(state.value)
      if (error) {
        state = { ...state, submitted: false, error }
        io.write(renderPassword(state, mask))
        continue
      }
      io.write(`${SYMBOLS.submitted} ${options.message}\n`)
      return state.value
    }
    io.write(renderPassword(state, mask))
  }
}

/** Yes/no confirmation. */
export async function confirm(options: ConfirmOptions, io: PromptIO): Promise<PromptResult<boolean>> {
  let value = options.defaultValue ?? false
  const render = () => {
    const active = options.active ?? 'Yes'
    const inactive = options.inactive ?? 'No'
    const [yes, no] = value ? [`${active}`, inactive] : [active, `${inactive}`]
    const underline = (label: string) => `\u001b[4m${label}\u001b[24m`
    return `${SYMBOLS.active} ${options.message} ${underline(yes)} / ${no}\n`
  }
  io.write(render())
  for (;;) {
    const key = await io.readKey()
    if (key.ctrl && key.name === 'c') return cancelSymbol
    if (key.name === 'left' || key.name === 'right' || key.name === 'tab' || key.name === 'space') {
      value = !value
      io.write(render())
      continue
    }
    if (key.name === 'y') return true
    if (key.name === 'n') return false
    if (key.name === 'enter') return value
  }
}

/** Single choice selection. */
export async function select<T>(options: SelectOptions<T>, io: PromptIO): Promise<PromptResult<T>> {
  const items = options.options
  if (items.length === 0) throw new RangeError('select: options must not be empty')
  let index = Math.max(0, items.findIndex((item) => !item.disabled))
  const maxItems = options.maxItems ?? items.length

  const render = () => {
    const start = Math.max(0, Math.min(index - Math.floor(maxItems / 2), items.length - maxItems))
    const window = items.slice(start, start + maxItems)
    const lines = [`${SYMBOLS.active} ${options.message}`]
    window.forEach((item, offset) => {
      const selected = start + offset === index
      const pointer = selected ? SYMBOLS.pointer : ' '
      const hint = item.hint ? ` \u001b[2m(${item.hint})\u001b[22m` : ''
      const label = item.label ?? String(item.value)
      lines.push(`  ${pointer} ${item.disabled ? `\u001b[2m${label}\u001b[22m` : label}${hint}`)
    })
    return `${lines.join('\n')}\n`
  }

  io.write(render())
  for (;;) {
    const key = await io.readKey()
    if (key.ctrl && key.name === 'c') return cancelSymbol
    if (key.name === 'up') {
      index = (index - 1 + items.length) % items.length
      if (items[index]!.disabled) index = (index - 1 + items.length) % items.length
      io.write(render())
      continue
    }
    if (key.name === 'down' || key.name === 'tab') {
      index = (index + 1) % items.length
      if (items[index]!.disabled) index = (index + 1) % items.length
      io.write(render())
      continue
    }
    if (key.name === 'enter') {
      const item = items[index]!
      if (item.disabled) continue
      io.write(`${SYMBOLS.submitted} ${options.message} ${item.label ?? String(item.value)}\n`)
      return item.value
    }
    if (/^[1-9]$/.test(key.name)) {
      const candidate = items[Number(key.name) - 1]
      if (candidate && !candidate.disabled) {
        io.write(`${SYMBOLS.submitted} ${options.message} ${candidate.label ?? String(candidate.value)}\n`)
        return candidate.value
      }
    }
  }
}

/** Multiple choice selection. */
export async function multiselect<T>(
  options: MultiSelectOptions<T>,
  io: PromptIO,
): Promise<PromptResult<T[]>> {
  const items = options.options
  if (items.length === 0) throw new RangeError('multiselect: options must not be empty')
  const selected = new Set<number>()
  let index = 0
  const maxItems = options.maxItems ?? items.length

  const render = () => {
    const start = Math.max(0, Math.min(index - Math.floor(maxItems / 2), Math.max(0, items.length - maxItems)))
    const window = items.slice(start, start + maxItems)
    const lines = [`${SYMBOLS.active} ${options.message}`]
    window.forEach((item, offset) => {
      const position = start + offset
      const pointer = position === index ? SYMBOLS.pointer : ' '
      const box = selected.has(position) ? SYMBOLS.checkboxOn : SYMBOLS.checkboxOff
      const label = item.label ?? String(item.value)
      lines.push(`  ${pointer} ${box} ${item.disabled ? `\u001b[2m${label}\u001b[22m` : label}`)
    })
    return `${lines.join('\n')}\n`
  }

  io.write(render())
  for (;;) {
    const key = await io.readKey()
    if (key.ctrl && key.name === 'c') return cancelSymbol
    if (key.name === 'up') {
      index = (index - 1 + items.length) % items.length
      io.write(render())
      continue
    }
    if (key.name === 'down') {
      index = (index + 1) % items.length
      io.write(render())
      continue
    }
    if (key.name === 'space') {
      if (selected.has(index)) selected.delete(index)
      else if (!items[index]!.disabled) selected.add(index)
      io.write(render())
      continue
    }
    if (key.name === 'a') {
      items.forEach((item, position) => {
        if (!item.disabled) selected.add(position)
      })
      io.write(render())
      continue
    }
    if (key.name === 'enter') {
      if (options.required && selected.size === 0) continue
      const values = [...selected].sort((a, b) => a - b).map((position) => items[position]!.value)
      io.write(`${SYMBOLS.submitted} ${options.message} ${values.map(String).join(', ')}\n`)
      return values
    }
  }
}

export interface SpinnerHandle {
  message: string
  start(message?: string): void
  stop(message?: string, code?: number): void
  update(message: string): void
}

/** Lightweight spinner that only writes when the IO is interactive. */
export function spinner(io: PromptIO): SpinnerHandle {
  let timer: ReturnType<typeof setInterval> | undefined
  let frame = 0
  const frames = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']
  const handle: SpinnerHandle = {
    message: '',
    start(message = '') {
      handle.message = message
      if (!io.interactive) return
      timer = setInterval(() => {
        io.write(`\r\u001b[2K${frames[frame++ % frames.length]} ${handle.message}`)
      }, 80)
    },
    update(message: string) {
      handle.message = message
    },
    stop(message = '', code = 0) {
      if (timer) clearInterval(timer)
      timer = undefined
      if (io.interactive) io.write(`\r\u001b[2K${code === 0 ? SYMBOLS.submitted : SYMBOLS.cancelled} ${message}\n`)
      handle.message = message
    },
  }
  return handle
}

/** Terminal formatting helpers shared by prompts. */
export function box(lines: string[], width?: number): string {
  const inner = width ?? Math.max(...lines.map((line) => stringWidth(line))) + 2
  const top = `┌${'─'.repeat(inner)}┐`
  const bottom = `└${'─'.repeat(inner)}┘`
  const body = lines.map((line) => `│ ${truncate(line, inner - 2).padEnd(inner - 2)} │`)
  return [top, ...body, bottom].join('\n')
}
