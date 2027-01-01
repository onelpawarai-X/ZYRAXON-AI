// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import {
  colorNames,
  colors,
  createColors,
  detectColorSupport,
  hexToRgb,
  paint,
  rgbToAnsi256,
  rgbToHex,
  strip,
  supportsColor,
} from '../src/index.ts'

const ESC = '\u001b'
const reset = `${ESC}[0m`

describe('detectColorSupport', () => {
  test('FORCE_COLOR selects the level', () => {
    expect(detectColorSupport({ FORCE_COLOR: '0' }).level).toBe(0)
    expect(detectColorSupport({ FORCE_COLOR: '1' }).level).toBe(1)
    expect(detectColorSupport({ FORCE_COLOR: '2' }).level).toBe(2)
    expect(detectColorSupport({ FORCE_COLOR: '3' }).level).toBe(3)
    expect(detectColorSupport({ FORCE_COLOR: 'true' }).level).toBe(1)
  })

  test('NO_COLOR disables color', () => {
    expect(detectColorSupport({ NO_COLOR: '1' }, true).level).toBe(0)
  })

  test('COLORTERM truecolor wins over TERM', () => {
    expect(detectColorSupport({ COLORTERM: 'truecolor' }, true).level).toBe(3)
    expect(detectColorSupport({ COLORTERM: '24bit' }, true).level).toBe(3)
  })

  test('TERM=dumb disables color even on a TTY', () => {
    expect(detectColorSupport({ TERM: 'dumb' }, true).level).toBe(0)
  })

  test('non TTY streams get no color', () => {
    expect(detectColorSupport({}, false).level).toBe(0)
    expect(supportsColor({}, false)).toBe(false)
  })

  test('256 color terminals report level 2', () => {
    expect(detectColorSupport({ TERM: 'xterm-256color' }, true).level).toBe(2)
    expect(detectColorSupport({ TERM: 'xterm' }, true).level).toBe(1)
  })

  test('support flags follow the level', () => {
    const support = detectColorSupport({ FORCE_COLOR: '3' })
    expect(support).toEqual({ level: 3, basic: true, ansi256: true, truecolor: true })
  })
})

describe('color math', () => {
  test('hexToRgb parses short and long form', () => {
    expect(hexToRgb('#fff')).toEqual([255, 255, 255])
    expect(hexToRgb('00d1ff')).toEqual([0, 209, 255])
    expect(() => hexToRgb('#12')).toThrow(TypeError)
  })

  test('rgbToHex round trips', () => {
    expect(rgbToHex(0, 209, 255)).toBe('#00d1ff')
    expect(rgbToHex(300, -5, 12)).toBe('#ff000c')
  })

  test('rgbToAnsi256 maps greys and colors', () => {
    expect(rgbToAnsi256(0, 0, 0)).toBe(16)
    expect(rgbToAnsi256(255, 255, 255)).toBe(231)
    expect(rgbToAnsi256(255, 0, 0)).toBe(196)
  })
})

describe('styles', () => {
  test('named colors emit SGR sequences', () => {
    const ansi = createColors({ enabled: true, level: 1 })
    expect(ansi.red('x')).toBe(`${ESC}[31mx${ESC}[39m`)
    expect(ansi.bgBlue('x')).toBe(`${ESC}[44mx${ESC}[49m`)
    expect(ansi.bold('x')).toBe(`${ESC}[1mx${ESC}[22m`)
  })

  test('disabled instances return the input untouched', () => {
    const plain = createColors({ enabled: false })
    expect(plain.red('x')).toBe('x')
    expect(plain.red.enabled).toBe(false)
  })

  test('level 0 strips styles even when enabled', () => {
    const plain = createColors({ enabled: true, level: 0 })
    expect(plain.red('x')).toBe('x')
    expect(plain.isSupported).toBe(false)
  })

  test('chained styles compose in order', () => {
    const ansi = createColors({ enabled: true, level: 1 })
    expect(ansi.bold.red!('x')).toBe(`${ESC}[1m${ESC}[31mx${ESC}[39m${ESC}[22m`)
  })

  test('nesting re-opens the outer style after inner resets', () => {
    const ansi = createColors({ enabled: true, level: 1 })
    const inner = ansi.blue('b')
    const outer = ansi.red(`a${inner}c`)
    expect(outer).toBe(`${ESC}[31ma${ESC}[34mb${ESC}[39m${ESC}[31mc${ESC}[39m`)
  })

  test('truecolor rgb uses 38;2 when the level allows it', () => {
    const ansi = createColors({ enabled: true, level: 3 })
    expect(ansi.rgb(1, 2, 3)('x')).toBe(`${ESC}[38;2;1;2;3mx${ESC}[39m`)
  })

  test('rgb downgrades to 256 colors below level 3', () => {
    const ansi = createColors({ enabled: true, level: 2 })
    expect(ansi.rgb(255, 0, 0)('x')).toBe(`${ESC}[38;5;196mx${ESC}[39m`)
  })

  test('256 color styles downgrade to basic colors at level 1', () => {
    const ansi = createColors({ enabled: true, level: 1 })
    const styled = ansi.ansi256(196)('x')
    expect(styled).toMatch(/^\u001b\[3[0-7]mx\u001b\[39m$/)
  })

  test('hex helpers use rgb', () => {
    const ansi = createColors({ enabled: true, level: 3 })
    expect(ansi.hex('#00d1ff')('x')).toBe(`${ESC}[38;2;0;209;255mx${ESC}[39m`)
    expect(ansi.bgHex('#000')('x')).toBe(`${ESC}[48;2;0;0;0mx${ESC}[49m`)
  })

  test('enable, disable and setLevel mutate the instance', () => {
    const ansi = createColors({ enabled: false, level: 1 })
    ansi.enable()
    expect(ansi.red('x')).toContain(`${ESC}[31m`)
    ansi.disable()
    expect(ansi.red('x')).toBe('x')
    ansi.setLevel(0)
    expect(ansi.level).toBe(0)
    expect(ansi.enabled).toBe(false)
  })

  test('unknown style names are undefined', () => {
    const ansi = createColors({ enabled: true, level: 1 })
    expect((ansi as unknown as Record<string, unknown>).notAColor).toBeUndefined()
  })

  test('custom styles and themes', () => {
    const ansi = createColors({ enabled: true, level: 1 })
    ansi.setTheme('brand', { primary: { open: `${ESC}[36m`, close: `${ESC}[39m`, level: 1 } })
    expect((ansi as unknown as Record<string, (input: string) => string>).primary!('x')).toBe(`${ESC}[36mx${ESC}[39m`)
    expect(ansi.theme('brand').primary!('y')).toBe(`${ESC}[36my${ESC}[39m`)
    expect(ansi.style({ open: `${ESC}[4m`, close: `${ESC}[24m`, level: 1 })('z')).toBe(`${ESC}[4mz${ESC}[24m`)
  })

  test('colorNames lists the palettes', () => {
    expect(colorNames.foreground).toContain('red')
    expect(colorNames.background).toContain('bgRed')
    expect(colorNames.modifiers).toContain('bold')
  })
})

describe('helpers', () => {
  test('strip removes SGR sequences only', () => {
    expect(strip(`${ESC}[31mred${ESC}[0m`)).toBe('red')
    expect(strip('plain')).toBe('plain')
  })

  test('paint re-opens around resets and closes at the end', () => {
    expect(paint('a', '', '')).toBe('a')
    expect(paint('', `${ESC}[1m`, reset)).toBe('')
    expect(paint(`a${reset}b`, `${ESC}[1m`, reset)).toBe(`${ESC}[1ma${reset}${ESC}[1mb${reset}`)
  })

  test('default instance exists', () => {
    expect(typeof colors.red).toBe('function')
    expect(typeof colors.level).toBe('number')
  })
})
