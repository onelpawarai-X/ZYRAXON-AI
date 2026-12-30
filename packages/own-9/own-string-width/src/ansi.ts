// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Minimal ANSI/VT escape scanner used by the width calculator.
 *
 * Recognises CSI (with intermediate bytes), OSC (BEL or ST terminated), DCS,
 * SOS, PM, APC and single character escapes so that escape sequences never
 * contribute to display width.
 */

const ESC = 0x1b
const BEL = 0x07
const ST_END = 0x5c // '\'
const C1_CSI = 0x9b
const C1_OSC = 0x9d
const C1_ST = 0x9c

export interface AnsiSegment {
  kind: 'text' | 'escape'
  value: string
}

/** Split a string into printable text and escape sequence segments. */
export function scanAnsi(input: string): AnsiSegment[] {
  const segments: AnsiSegment[] = []
  let textStart = 0
  let index = 0

  const flush = (end: number) => {
    if (end > textStart) segments.push({ kind: 'text', value: input.slice(textStart, end) })
  }

  while (index < input.length) {
    const code = input.charCodeAt(index)
    if (code !== ESC && code !== C1_CSI && code !== C1_OSC) {
      index++
      continue
    }

    flush(index)
    const start = index
    index++

    if (code === ESC && index < input.length) {
      const kind = input.charCodeAt(index)
      if (kind === 0x5b /* [ */) {
        index++
        while (index < input.length) {
          const byte = input.charCodeAt(index)
          index++
          if (byte >= 0x40 && byte <= 0x7e) break
        }
      } else if (kind === 0x5d || kind === 0x50 || kind === 0x58 || kind === 0x5e || kind === 0x5f) {
        index++
        while (index < input.length) {
          const byte = input.charCodeAt(index)
          if (byte === BEL) {
            index++
            break
          }
          if (byte === ESC && input.charCodeAt(index + 1) === ST_END) {
            index += 2
            break
          }
          if (byte === C1_ST) {
            index++
            break
          }
          index++
        }
      } else {
        index++
      }
    } else {
      while (index < input.length) {
        const byte = input.charCodeAt(index)
        index++
        if (code === C1_OSC) {
          if (byte === BEL || byte === C1_ST) break
        } else if (byte >= 0x40 && byte <= 0x7e) break
      }
    }

    segments.push({ kind: 'escape', value: input.slice(start, index) })
    textStart = index
  }

  flush(input.length)
  return segments
}

export function hasAnsi(input: string): boolean {
  return input.includes('\u001b') || input.includes('\u009b') || input.includes('\u009d')
}

export function stripAnsi(input: string): string {
  if (!hasAnsi(input)) return input
  let output = ''
  for (const segment of scanAnsi(input)) if (segment.kind === 'text') output += segment.value
  return output
}
