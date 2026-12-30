// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { dataPath, ensureConfigDir, ensureDataDir, ensureDir, resolveXdg, xdgDirectoryNames } from '../src/index.ts'

const home = '/home/tester'

describe('linux defaults', () => {
  test('falls back to ~/.local/share and ~/.config', () => {
    const paths = resolveXdg({ env: {}, platform: 'linux', home })
    expect(paths).toEqual({
      data: '/home/tester/.local/share',
      config: '/home/tester/.config',
      cache: '/home/tester/.cache',
      state: '/home/tester/.local/state',
      runtime: '/tmp',
    })
  })

  test('XDG variables win over defaults', () => {
    const paths = resolveXdg({
      env: {
        XDG_DATA_HOME: '/data',
        XDG_CONFIG_HOME: '/conf',
        XDG_CACHE_HOME: '/cache',
        XDG_STATE_HOME: '/state',
        XDG_RUNTIME_DIR: '/run/user/1000',
      },
      platform: 'linux',
      home,
    })
    expect(paths).toEqual({ data: '/data', config: '/conf', cache: '/cache', state: '/state', runtime: '/run/user/1000' })
  })

  test('relative values are ignored', () => {
    const paths = resolveXdg({ env: { XDG_DATA_HOME: 'relative/path' }, platform: 'linux', home })
    expect(paths.data).toBe('/home/tester/.local/share')
  })

  test('trailing separators are stripped', () => {
    const paths = resolveXdg({ env: { XDG_DATA_HOME: '/data/' }, platform: 'linux', home })
    expect(paths.data).toBe('/data')
  })
})

describe('platform fallbacks', () => {
  test('macOS uses Library directories', () => {
    const paths = resolveXdg({ env: {}, platform: 'darwin', home })
    expect(paths.data).toBe('/home/tester/Library/Application Support')
    expect(paths.cache).toBe('/home/tester/Library/Caches')
  })

  test('Windows uses APPDATA and LOCALAPPDATA', () => {
    const paths = resolveXdg({
      env: { APPDATA: 'C:\\Users\\tester\\AppData\\Roaming', LOCALAPPDATA: 'C:\\Users\\tester\\AppData\\Local' },
      platform: 'win32',
      home: 'C:\\Users\\tester',
    })
    expect(paths.data).toBe('C:\\Users\\tester\\AppData\\Roaming')
    expect(paths.cache).toContain('AppData')
  })
})

describe('helpers', () => {
  test('path helpers join segments', () => {
    const base = resolveXdg()
    expect(dataPath('zyraxon', 'state.json')).toBe(join(base.data, 'zyraxon', 'state.json'))
  })

  test('directory names are stable', () => {
    expect(xdgDirectoryNames).toEqual(['data', 'config', 'cache', 'state', 'runtime'])
  })

  test('ensureDir creates nested directories', () => {
    const root = mkdtempSync(join(tmpdir(), 'xdg-'))
    try {
      const target = ensureDir(join(root, 'a', 'b'))
      expect(existsSync(target)).toBe(true)
      expect(ensureDataDir('zyraxon')).toContain('zyraxon')
      expect(ensureConfigDir('zyraxon')).toContain('zyraxon')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
