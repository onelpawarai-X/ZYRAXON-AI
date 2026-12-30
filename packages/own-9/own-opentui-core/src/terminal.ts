// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Terminal capability detection.
 */

export type ColorLevel = 0 | 1 | 2 | 3

export interface TerminalInfo {
  /** Detected columns. */
  columns: number
  /** Detected rows. */
  rows: number
  /** Colour level supported by the terminal. */
  level: ColorLevel
  /** Whether stdout is a TTY. */
  tty: boolean
  /** Unicode box drawing support. */
  unicode: boolean
  /** TERM value. */
  term: string
  /** Encoding, defaults to utf-8. */
  encoding: string
  /** True when the terminal reports mouse support (xterm family). */
  mouse: boolean
}

export interface DetectOptions {
  env?: Record<string, string | undefined>
  columns?: number
  rows?: number
  tty?: boolean
}

export function detectTerminal(options: DetectOptions = {}): TerminalInfo {
  const env = options.env ?? (typeof process !== 'undefined' ? process.env : {})
  const tty = options.tty ?? Boolean(typeof process !== 'undefined' && process.stdout?.isTTY)
  const columns = options.columns ?? (Number(env.COLUMNS) || process.stdout?.columns || 80)
  const rows = options.rows ?? (Number(env.LINES) || process.stdout?.rows || 24)
  const term = env.TERM ?? ''
  const colorterm = env.COLORTERM ?? ''

  let level: ColorLevel = 0
  if (env.FORCE_COLOR === '0' || 'NO_COLOR' in env) level = 0
  else if (env.FORCE_COLOR === '3' || colorterm === 'truecolor' || colorterm === '24bit') level = 3
  else if (env.FORCE_COLOR === '2' || /256/.test(term)) level = 2
  else if (env.FORCE_COLOR || (tty && term !== 'dumb')) level = 1

  const unicode = env.LANG !== undefined ? /utf-?8/i.test(env.LANG) || /utf-?8/i.test(env.LC_ALL ?? '') : true

  return {
    columns: Math.max(1, columns),
    rows: Math.max(1, rows),
    level,
    tty,
    unicode,
    term,
    encoding: env.LANG?.includes('UTF-8') ? 'utf-8' : 'utf-8',
    mouse: /xterm|screen|tmux|kitty|wezterm|alacritty/i.test(term) || env.TERM_PROGRAM !== undefined,
  }
}

/** Cursor and screen control sequences. */
export const control = {
  hideCursor: '\u001b[?25l',
  showCursor: '\u001b[?25h',
  enterAltScreen: '\u001b[?1049h',
  exitAltScreen: '\u001b[?1049l',
  clear: '\u001b[2J',
  clearLine: '\u001b[2K',
  home: '\u001b[H',
  reset: '\u001b[0m',
  cursorTo: (x: number, y: number): string => `\u001b[${y + 1};${x + 1}H`,
  setTitle: (title: string): string => `\u001b]0;${title}\u0007`,
  bell: '\u0007',
} as const
