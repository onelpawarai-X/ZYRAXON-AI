// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * `@zyraxon-ai/own-clack-prompts` — interactive terminal prompts.
 *
 * ```ts
 * import { intro, text, select, outro, createStdioIO } from '@zyraxon-ai/own-clack-prompts'
 * const io = createStdioIO()
 * intro('zyraxon setup')
 * const name = await text({ message: 'Project name', placeholder: 'my-app' }, io)
 * ```
 */
export { cancelSymbol, isCancel, MemoryIO, StdioIO, toPromptKey } from './io.ts'
export type { PromptIO, PromptKey, PromptResult } from './io.ts'

export {
  applyTextKey,
  box,
  confirm,
  deleteAt,
  deleteBefore,
  insertAt,
  multiselect,
  password,
  renderPassword,
  renderText,
  select,
  spinner,
  text,
} from './prompts.ts'
export type {
  BasePromptOptions,
  ConfirmOptions,
  MultiSelectOptions,
  PromptState,
  SelectOption,
  SelectOptions,
  SpinnerHandle,
  TextOptions,
} from './prompts.ts'

import { StdioIO, type PromptIO } from './io.ts'

export function createStdioIO(): PromptIO {
  return new StdioIO()
}

export interface GroupSteps<T extends Record<string, unknown>> {
  [key: string]: (results: Partial<T>) => Promise<T[keyof T] | symbol>
}

/**
 * Run prompts in sequence, passing accumulated results to each step. Cancelling
 * any step aborts the group and returns the cancel sentinel.
 */
export async function group<T extends Record<string, unknown>>(
  steps: GroupSteps<T>,
): Promise<Partial<T> | symbol> {
  const results: Partial<T> = {}
  for (const [key, step] of Object.entries(steps)) {
    const value = await step(results)
    if (typeof value === 'symbol') return value
    ;(results as Record<string, unknown>)[key] = value
  }
  return results
}

/** Dim text helper. */
export const dim = (text: string): string => `\u001b[2m${text}\u001b[22m`
export const bold = (text: string): string => `\u001b[1m${text}\u001b[22m`
export const red = (text: string): string => `\u001b[31m${text}\u001b[39m`
export const green = (text: string): string => `\u001b[32m${text}\u001b[39m`
export const cyan = (text: string): string => `\u001b[36m${text}\u001b[39m`
export const gray = (text: string): string => `\u001b[90m${text}\u001b[39m`

/** Write a banner line. */
export function intro(title: string, io: PromptIO = new StdioIO()): void {
  io.write(`\n${gray('┌')} ${bold(title)}\n`)
}

/** Write a closing line. */
export function outro(message: string, io: PromptIO = new StdioIO()): void {
  io.write(`${gray('└')} ${message}\n\n`)
}

export type LogLevel = 'info' | 'success' | 'warn' | 'error' | 'step'

const LOG_SYMBOLS: Record<LogLevel, string> = {
  info: cyan('ℹ'),
  success: green('✔'),
  warn: '\u001b[33m▲\u001b[39m',
  error: red('✖'),
  step: gray('›'),
}

export function log(level: LogLevel, message: string, io: PromptIO = new StdioIO()): void {
  io.write(`${LOG_SYMBOLS[level]} ${message}\n`)
}

export function note(body: string, title = '', io: PromptIO = new StdioIO()): void {
  const lines = body.split('\n')
  const width = Math.max(0, ...lines.map((line) => line.length), title.length)
  const top = title ? `┌  ${title} ${'─'.repeat(Math.max(0, width - title.length))}┐` : `┌${'─'.repeat(width + 2)}┐`
  const bottom = `└${'─'.repeat(width + 2)}┘`
  io.write(`${top}\n${lines.map((line) => `│  ${line.padEnd(width)} │`).join('\n')}\n${bottom}\n`)
}

export function cancel(message: string, io: PromptIO = new StdioIO()): void {
  io.write(`${red('■')} ${message}\n`)
}
