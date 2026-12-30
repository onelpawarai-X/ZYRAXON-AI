// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Prompt engine.
 *
 * Prompts are pluggable: each one is a state machine that consumes key events
 * and renders itself. The engine owns the interaction loop, question sequencing
 * (`when` / `skip`), answer accumulation and the final result mapping.
 */
import { stringWidth, truncate } from '@zyraxon-ai/own-string-width'

export interface KeyEvent {
  name: string
  ctrl?: boolean
  shift?: boolean
  meta?: boolean
  /** Printable characters produced by the key. */
  input?: string
}

export interface KeySource {
  next(): Promise<KeyEvent>
}

export interface RenderTarget {
  write(text: string): void
  /** Whether the target supports cursor movement and colour. */
  readonly interactive: boolean
}

export const CANCEL = Symbol.for('zyraxon.enquirer.cancel')

export class EnquirerCancelError extends Error {
  readonly questionName: string
  constructor(name: string) {
    super(`prompt cancelled: ${name}`)
    this.name = 'EnquirerCancelError'
    this.questionName = name
  }
}

export type ValidateFn = (value: unknown, state: PromptState) => boolean | string
export type FormatFn = (value: unknown) => string
export type ResultFn = (value: unknown) => unknown

export interface PromptState {
  value: unknown
  cursor: number
  index: number
  selected: Set<number>
  done: boolean
  cancelled: boolean
  error?: string
  submitted: boolean
  /** Rendered lines from the previous frame, used to erase. */
  previousLines: number
}

export function createState(overrides: Partial<PromptState> = {}): PromptState {
  return {
    value: '',
    cursor: 0,
    index: 0,
    selected: new Set<number>(),
    done: false,
    cancelled: false,
    submitted: false,
    previousLines: 0,
    ...overrides,
  }
}

export interface Question {
  name: string
  type?: string
  message: string | ((answers: Record<string, unknown>) => string)
  initial?: unknown
  choices?: Array<string | { name?: string; message?: string; value?: unknown; disabled?: boolean }>
  validate?: ValidateFn
  format?: FormatFn
  result?: ResultFn
  when?: boolean | ((answers: Record<string, unknown>) => boolean)
  skip?: boolean | ((answers: Record<string, unknown>) => boolean)
  hint?: string
}

export abstract class Prompt {
  readonly name: string
  readonly question: Question
  readonly state: PromptState
  abstract readonly type: string

  constructor(question: Question, state: PromptState = createState()) {
    this.name = question.name
    this.question = question
    this.state = state
  }

  get message(): string {
    return typeof this.question.message === 'function' ? this.question.message({}) : this.question.message
  }

  /** Apply a key press, mutating state. */
  abstract keypress(key: KeyEvent): void

  /** Render the prompt body (without trailing newline). */
  abstract render(): string

  /** Render the submitted answer. */
  renderAnswer(): string {
    const formatted = this.question.format ? this.question.format(this.state.value) : String(this.state.value)
    return `${symbols.success} ${this.message} ${formatted}`
  }

  cancel(): void {
    this.state.cancelled = true
    this.state.done = true
  }

  submit(): void {
    const error = this.question.validate?.(this.state.value, this.state)
    if (typeof error === 'string') {
      this.state.error = error
      return
    }
    if (error === false) {
      this.state.error = 'invalid value'
      return
    }
    this.state.submitted = true
    this.state.done = true
  }
}

export const symbols = {
  pointer: '❯',
  question: '?',
  success: '✔',
  error: '✖',
  cancelled: '✖',
  checked: '◉',
  unchecked: '◯',
} as const

const dim = (text: string): string => `\u001b[2m${text}\u001b[22m`
const red = (text: string): string => `\u001b[31m${text}\u001b[39m`
const green = (text: string): string => `\u001b[32m${text}\u001b[39m`
const cyan = (text: string): string => `\u001b[36m${text}\u001b[39m`

function applyEditing(state: PromptState, key: KeyEvent): void {
  const value = String(state.value)
  if (key.name === 'left') state.cursor = Math.max(0, state.cursor - 1)
  else if (key.name === 'right') state.cursor = Math.min(value.length, state.cursor + 1)
  else if (key.name === 'home') state.cursor = 0
  else if (key.name === 'end') state.cursor = value.length
  else if (key.name === 'backspace') {
    if (state.cursor > 0) {
      state.value = value.slice(0, state.cursor - 1) + value.slice(state.cursor)
      state.cursor--
    }
  } else if (key.name === 'delete') {
    state.value = value.slice(0, state.cursor) + value.slice(state.cursor + 1)
  } else if (key.ctrl && key.name === 'u') {
    state.value = ''
    state.cursor = 0
  } else if (key.input && !key.ctrl && !key.meta) {
    state.value = value.slice(0, state.cursor) + key.input + value.slice(state.cursor)
    state.cursor += key.input.length
  }
  state.error = undefined
}

export class InputPrompt extends Prompt {
  readonly type: string = 'input'

  constructor(question: Question, state: PromptState = createState()) {
    super(question, state)
    if (state.value === '' && question.initial !== undefined) {
      state.value = String(question.initial)
      state.cursor = String(question.initial).length
    }
  }

  keypress(key: KeyEvent): void {
    if (key.ctrl && key.name === 'c') return this.cancel()
    if (key.name === 'enter') return this.submit()
    applyEditing(this.state, key)
  }

  render(): string {
    const value = String(this.state.value)
    const placeholder = value === '' && this.question.initial === undefined ? dim('') : value
    const hint = this.question.hint ? ` ${dim(this.question.hint)}` : ''
    const error = this.state.error ? `\n${red(this.state.error)}` : ''
    return `${cyan(symbols.question)} ${this.message}${hint}\n${cyan(symbols.pointer)} ${placeholder}${error}`
  }
}

export class NumberPrompt extends InputPrompt {
  override readonly type = 'number'

  override keypress(key: KeyEvent): void {
    if (key.input && !/[0-9.-]/.test(key.input)) return
    super.keypress(key)
  }

  override submit(): void {
    const parsed = Number(this.state.value)
    if (String(this.state.value).trim() === '' || Number.isNaN(parsed)) {
      this.state.error = 'expected a number'
      return
    }
    this.state.value = parsed
    super.submit()
  }
}

export class PasswordPrompt extends InputPrompt {
  override readonly type = 'password'

  override render(): string {
    return `${cyan(symbols.question)} ${this.message}\n${cyan(symbols.pointer)} ${'*'.repeat(String(this.state.value).length)}`
  }
}

export class ConfirmPrompt extends Prompt {
  readonly type = 'confirm'

  constructor(question: Question, state: PromptState = createState()) {
    super(question, state)
    if (typeof state.value !== 'boolean') state.value = question.initial === true
  }

  keypress(key: KeyEvent): void {
    if (key.ctrl && key.name === 'c') return this.cancel()
    if (key.name === 'y') {
      this.state.value = true
      return this.submit()
    }
    if (key.name === 'n') {
      this.state.value = false
      return this.submit()
    }
    if (['left', 'right', 'tab', 'space'].includes(key.name)) {
      this.state.value = !this.state.value
      return
    }
    if (key.name === 'enter') this.submit()
  }

  render(): string {
    const yes = this.state.value === true ? green('yes') : dim('yes')
    const no = this.state.value === false ? green('no') : dim('no')
    return `${cyan(symbols.question)} ${this.message} ${yes} / ${no}`
  }

  override renderAnswer(): string {
    const value = this.state.value === true ? 'yes' : 'no'
    return `${symbols.success} ${this.message} ${green(value)}`
  }
}

export interface Choice {
  name: string
  value: unknown
  disabled: boolean
  hint?: string
}

export function normalizeChoices(question: Question): Choice[] {
  return (question.choices ?? []).map((choice) => {
    if (typeof choice === 'string') return { name: choice, value: choice, disabled: false }
    return {
      name: choice.name ?? choice.message ?? String(choice.value),
      value: choice.value ?? choice.name ?? choice.message,
      disabled: choice.disabled ?? false,
      hint: (choice as { hint?: string }).hint,
    }
  })
}

export class SelectPrompt extends Prompt {
  readonly type: string = 'select'
  readonly choices: Choice[]

  constructor(question: Question, state: PromptState = createState()) {
    super(question, state)
    this.choices = normalizeChoices(question)
    if (this.choices.length === 0) throw new RangeError('select: choices must not be empty')
    const initialIndex = this.choices.findIndex((choice) => choice.value === question.initial)
    this.state.index = initialIndex >= 0 ? initialIndex : this.firstEnabled(0, 1)
  }

  protected firstEnabled(start: number, direction: 1 | -1): number {
    let index = start
    for (let guard = 0; guard < this.choices.length; guard++) {
      if (!this.choices[index]!.disabled) return index
      index = (index + direction + this.choices.length) % this.choices.length
    }
    return start
  }

  keypress(key: KeyEvent): void {
    if (key.ctrl && key.name === 'c') return this.cancel()
    if (key.name === 'up') {
      this.state.index = this.firstEnabled((this.state.index - 1 + this.choices.length) % this.choices.length, -1)
      return
    }
    if (key.name === 'down' || key.name === 'tab') {
      this.state.index = this.firstEnabled((this.state.index + 1) % this.choices.length, 1)
      return
    }
    if (key.name === 'enter') {
      const choice = this.choices[this.state.index]!
      if (choice.disabled) return
      this.state.value = choice.value
      return this.submit()
    }
  }

  render(): string {
    const lines = [`${cyan(symbols.question)} ${this.message}`]
    this.choices.forEach((choice, index) => {
      const pointer = index === this.state.index ? cyan(symbols.pointer) : ' '
      const label = choice.disabled ? dim(choice.name) : choice.name
      const hint = choice.hint ? ` ${dim(`(${choice.hint})`)}` : ''
      lines.push(`${pointer} ${label}${hint}`)
    })
    if (this.state.error) lines.push(red(this.state.error))
    return lines.join('\n')
  }

  override renderAnswer(): string {
    const choice = this.choices.find((entry) => entry.value === this.state.value)
    return `${symbols.success} ${this.message} ${green(choice?.name ?? String(this.state.value))}`
  }
}

export class MultiSelectPrompt extends SelectPrompt {
  override readonly type = 'multiselect'

  override keypress(key: KeyEvent): void {
    if (key.ctrl && key.name === 'c') return this.cancel()
    if (key.name === 'up') {
      this.state.index = this.firstEnabled((this.state.index - 1 + this.choices.length) % this.choices.length, -1)
      return
    }
    if (key.name === 'down' || key.name === 'tab') {
      this.state.index = this.firstEnabled((this.state.index + 1) % this.choices.length, 1)
      return
    }
    if (key.name === 'space') {
      if (!this.choices[this.state.index]!.disabled) {
        if (this.state.selected.has(this.state.index)) this.state.selected.delete(this.state.index)
        else this.state.selected.add(this.state.index)
      }
      return
    }
    if (key.name === 'a') {
      this.choices.forEach((choice, index) => {
        if (!choice.disabled) this.state.selected.add(index)
      })
      return
    }
    if (key.name === 'enter') {
      this.state.value = [...this.state.selected]
        .sort((a, b) => a - b)
        .map((index) => this.choices[index]!.value)
      return this.submit()
    }
  }

  override render(): string {
    const lines = [`${cyan(symbols.question)} ${this.message}`]
    this.choices.forEach((choice, index) => {
      const pointer = index === this.state.index ? cyan(symbols.pointer) : ' '
      const mark = this.state.selected.has(index) ? green(symbols.checked) : symbols.unchecked
      lines.push(`${pointer} ${mark} ${choice.disabled ? dim(choice.name) : choice.name}`)
    })
    return lines.join('\n')
  }

  override renderAnswer(): string {
    const names = [...this.state.selected]
      .sort((a, b) => a - b)
      .map((index) => this.choices[index]!.name)
    return `${symbols.success} ${this.message} ${green(names.join(', ') || 'none')}`
  }
}

export type PromptFactory = (question: Question, state?: PromptState) => Prompt

/** Prompt engine: registers types, sequences questions and collects answers. */
export class Enquirer {
  private types = new Map<string, PromptFactory>()
  private readonly source: KeySource
  private readonly target: RenderTarget
  readonly answers: Record<string, unknown> = {}

  constructor(source: KeySource, target: RenderTarget) {
    this.source = source
    this.target = target
    this.register('input', (question, state) => new InputPrompt(question, state))
    this.register('text', (question, state) => new InputPrompt(question, state))
    this.register('number', (question, state) => new NumberPrompt(question, state))
    this.register('password', (question, state) => new PasswordPrompt(question, state))
    this.register('confirm', (question, state) => new ConfirmPrompt(question, state))
    this.register('select', (question, state) => new SelectPrompt(question, state))
    this.register('multiselect', (question, state) => new MultiSelectPrompt(question, state))
  }

  register(type: string, factory: PromptFactory): this {
    this.types.set(type, factory)
    return this
  }

  /** Create a prompt without running it (useful for testing a type). */
  create(question: Question): Prompt {
    const factory = this.types.get(question.type ?? 'input')
    if (!factory) throw new TypeError(`unknown prompt type: ${question.type}`)
    return factory(question, createState({ value: question.initial ?? '' }))
  }

  /** Erase the previous frame and write the next one. */
  private paint(prompt: Prompt, final = false): void {
    const body = final ? prompt.renderAnswer() : prompt.render()
    if (this.target.interactive && prompt.state.previousLines > 0) {
      this.target.write(`\u001b[${prompt.state.previousLines}A\u001b[0J`)
    }
    this.target.write(`${body}\n`)
    prompt.state.previousLines = body.split('\n').length
  }

  async ask(question: Question): Promise<unknown> {
    const prompt = this.create(question)
    this.paint(prompt)
    while (!prompt.state.done) {
      const key = await this.source.next()
      prompt.keypress(key)
      if (prompt.state.done) break
      this.paint(prompt)
    }
    if (prompt.state.cancelled) {
      this.paint(prompt, true)
      return CANCEL
    }
    this.paint(prompt, true)
    const value = question.result ? question.result(prompt.state.value) : prompt.state.value
    this.answers[question.name] = value
    return value
  }

  async prompt(questions: Question[]): Promise<Record<string, unknown>> {
    for (const question of questions) {
      if (question.when === false) continue
      if (typeof question.when === 'function' && !question.when(this.answers)) continue
      if (question.skip === true) continue
      if (typeof question.skip === 'function' && question.skip(this.answers)) continue
      const answer = await this.ask(question)
      if (answer === CANCEL) return this.answers
    }
    return this.answers
  }
}

/** Key source backed by a fixed script (tests, fixtures, recorded sessions). */
export class ScriptedKeys implements KeySource {
  private readonly keys: KeyEvent[]
  constructor(keys: Array<KeyEvent | string>) {
    this.keys = keys.map((key) => (typeof key === 'string' ? { name: key, input: key.length === 1 ? key : undefined } : key))
  }

  async next(): Promise<KeyEvent> {
    const key = this.keys.shift()
    if (!key) throw new Error('ScriptedKeys: exhausted')
    return key
  }

  get remaining(): number {
    return this.keys.length
  }
}

/** Render target that collects output. */
export class BufferTarget implements RenderTarget {
  readonly interactive: boolean
  readonly chunks: string[] = []
  constructor(interactive = false) {
    this.interactive = interactive
  }

  write(text: string): void {
    this.chunks.push(text)
  }

  get text(): string {
    return this.chunks.join('')
  }
}

/** Centre text inside a width, never exceeding it. */
export function center(text: string, width: number): string {
  const truncated = stringWidth(text) > width ? truncate(text, width, '') : text
  const padding = Math.max(0, Math.floor((width - stringWidth(truncated)) / 2))
  return `${' '.repeat(padding)}${truncated}`
}

export function enquirer(source: KeySource, target: RenderTarget): Enquirer {
  return new Enquirer(source, target)
}
