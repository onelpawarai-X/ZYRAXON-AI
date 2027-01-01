// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import { backendsFor, Clipboard, createClipboard, osc52, type Exec } from '../src/index.ts'

function recorder(handler: (command: string, args: string[], input?: string) => string) {
  const calls: Array<{ command: string; args: string[]; input?: string }> = []
  const exec: Exec = async (command, args, options) => {
    calls.push({ command, args, input: options?.input })
    return handler(command, args, options?.input)
  }
  return { calls, exec }
}

describe('backends', () => {
  test('platform specific ordering', () => {
    expect(backendsFor('darwin', {})[0]!.name).toBe('pbcopy')
    expect(backendsFor('win32', {})[0]!.name).toBe('powershell')
    expect(backendsFor('linux', { XDG_SESSION_TYPE: 'wayland' })[0]!.name).toBe('wl')
    expect(backendsFor('linux', {})[0]!.name).toBe('xclip')
  })

  test('wayland detection also honours WAYLAND_DISPLAY', () => {
    expect(backendsFor('linux', { WAYLAND_DISPLAY: 'wayland-0' })[0]!.name).toBe('wl')
  })
})

describe('osc52', () => {
  test('encodes the payload as base64', () => {
    expect(osc52('hi')).toBe(`\u001b]52;c;${Buffer.from('hi').toString('base64')}\u0007`)
    expect(osc52('hi', 'p')).toContain(']52;p;')
  })
})

describe('Clipboard', () => {
  test('reads through the first working backend', async () => {
    const { calls, exec } = recorder(() => 'pasted')
    const clipboard = new Clipboard({ exec, platform: 'darwin' })
    expect(await clipboard.read()).toBe('pasted')
    expect(calls[0]).toEqual({ command: 'pbpaste', args: [], input: undefined })
    expect(clipboard.metrics.reads).toBe(1)
  })

  test('writes pass the text on stdin', async () => {
    const { calls, exec } = recorder(() => '')
    const clipboard = new Clipboard({ exec, platform: 'darwin' })
    await clipboard.write('copied')
    const writeCall = calls.find((call) => call.command === 'pbcopy')
    expect(writeCall?.input).toBe('copied')
    expect(clipboard.metrics.writes).toBe(1)
  })

  test('falls through failing backends', async () => {
    const { calls, exec } = recorder((command) => {
      if (command === 'xclip') throw new Error('missing binary')
      return 'ok'
    })
    const clipboard = new Clipboard({ exec, platform: 'linux' })
    expect(await clipboard.read()).toBe('ok')
    expect(calls.map((call) => call.command)).toEqual(['xclip', 'xsel', 'xsel'])
    expect(clipboard.metrics.failures).toBe(1)
  })

  test('detection result is cached', async () => {
    const { calls, exec } = recorder(() => 'x')
    const clipboard = new Clipboard({ exec, platform: 'darwin' })
    await clipboard.read()
    await clipboard.read()
    expect(calls.filter((call) => call.command === 'pbpaste')).toHaveLength(3)
  })

  test('isSupported reports false when every backend fails', async () => {
    const { exec } = recorder(() => {
      throw new Error('nope')
    })
    const clipboard = new Clipboard({ exec, platform: 'linux' })
    expect(await clipboard.isSupported()).toBe(false)
  })

  test('write falls back to OSC 52', async () => {
    const { exec } = recorder(() => {
      throw new Error('nope')
    })
    const chunks: string[] = []
    const clipboard = new Clipboard({ exec, platform: 'linux', stdout: { write: (chunk: string) => chunks.push(chunk) } })
    await clipboard.write('fallback')
    expect(chunks.join('')).toContain(']52;c;')
    expect(clipboard.metrics.fallbacks).toBe(1)
  })

  test('osc fallback can be disabled', async () => {
    const { exec } = recorder(() => {
      throw new Error('nope')
    })
    const clipboard = new Clipboard({ exec, platform: 'linux', oscFallback: false })
    await expect(clipboard.write('x')).rejects.toThrow(/no backend available/)
  })

  test('read fails without a backend', async () => {
    const { exec } = recorder(() => {
      throw new Error('nope')
    })
    const clipboard = new Clipboard({ exec, platform: 'linux' })
    await expect(clipboard.read()).rejects.toThrow(/no backend available/)
  })

  test('writeOsc52 writes directly', () => {
    const chunks: string[] = []
    createClipboard({ exec: async () => '' }).writeOsc52('direct', { write: (chunk: string) => chunks.push(chunk) })
    expect(chunks.join('')).toContain(Buffer.from('direct').toString('base64'))
  })
})
