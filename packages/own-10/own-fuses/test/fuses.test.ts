// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  FUSE_MAGIC,
  FUSE_TABLE,
  FuseError,
  FuseState,
  HARDENING_FUSES,
  findFuseWire,
  flipFuses,
  hardeningProfile,
  patchFusesFile,
  planFuseChanges,
  readFuses,
  verifyFuses,
  type FuseMap,
} from '../src/index.ts'

const dirs: string[] = []
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
})

function fakeBinary(states: FuseState[], version = 1, prefix = 'MZ-electron-binary'): Uint8Array {
  const magic = new TextEncoder().encode(FUSE_MAGIC)
  const prefixBytes = new TextEncoder().encode(prefix)
  const binary = new Uint8Array(prefixBytes.length + magic.length + 2 + states.length + 16)
  binary.set(prefixBytes, 0)
  binary.set(magic, prefixBytes.length)
  binary[prefixBytes.length + magic.length] = version
  binary[prefixBytes.length + magic.length + 1] = states.length
  states.forEach((state, index) => {
    binary[prefixBytes.length + magic.length + 2 + index] = state
  })
  return binary
}

describe('findFuseWire', () => {
  test('locates the wire and reports the fuse count', () => {
    const binary = fakeBinary([FuseState.Enable, FuseState.Disable])
    const location = findFuseWire(binary)!
    expect(location.version).toBe(1)
    expect(location.fuseCount).toBe(2)
    expect(location.wireOffset).toBe(location.offset + FUSE_MAGIC.length + 2)
  })

  test('returns undefined when the magic is absent', () => {
    expect(findFuseWire(new Uint8Array(64))).toBeUndefined()
  })

  test('ignores implausible fuse counts', () => {
    const magic = new TextEncoder().encode(FUSE_MAGIC)
    const binary = new Uint8Array(magic.length + 2 + 4)
    binary.set(magic, 0)
    binary[magic.length] = 1
    binary[magic.length + 1] = 0
    expect(findFuseWire(binary)).toBeUndefined()
  })
})

describe('readFuses', () => {
  test('decodes enabled, disabled and removed states', () => {
    const binary = fakeBinary([FuseState.Enable, FuseState.Disable, FuseState.Removed, FuseState.Invalid])
    const { fuses } = readFuses(binary)
    expect(fuses.RunAsNode).toBe('enable')
    expect(fuses.EnableCookieEncryption).toBe('disable')
    expect(fuses.EnableNodeOptionsEnvironmentVariable).toBe('removed')
    expect(fuses.EnableNodeCliInspectArguments).toBe('invalid')
  })

  test('throws when no wire exists', () => {
    expect(() => readFuses(new Uint8Array(8))).toThrow(FuseError)
  })
})

describe('planning and flipping', () => {
  test('plans only the differences', () => {
    const current: FuseMap = { RunAsNode: 'enable', OnlyLoadAppFromAsar: 'disable' }
    const desired: FuseMap = { RunAsNode: 'disable', OnlyLoadAppFromAsar: 'disable', EnableCookieEncryption: 'enable' }
    expect(planFuseChanges(current, desired)).toEqual([
      { fuse: 'RunAsNode', state: 'disable' },
      { fuse: 'EnableCookieEncryption', state: 'enable' },
    ])
  })

  test('flips fuses without mutating the input and verifies the result', () => {
    const original = fakeBinary(new Array(FUSE_TABLE.length).fill(FuseState.Enable))
    const snapshot = Uint8Array.from(original)
    const result = flipFuses(original, [
      { fuse: 'RunAsNode', state: 'disable' },
      { fuse: 'OnlyLoadAppFromAsar', state: 'enable' },
    ])
    expect(original).toEqual(snapshot)
    expect(result.before.RunAsNode).toBe('enable')
    expect(result.after.RunAsNode).toBe('disable')
    expect(result.after.OnlyLoadAppFromAsar).toBe('enable')
    expect(result.changed).toHaveLength(2)
    expect(verifyFuses(result.binary, { RunAsNode: 'disable' })).toEqual([])
    expect(verifyFuses(result.binary, { RunAsNode: 'enable' })).toEqual([{ fuse: 'RunAsNode', state: 'enable' }])
  })

  test('rejects fuses that are not present in the binary', () => {
    const binary = fakeBinary([FuseState.Enable])
    expect(() => flipFuses(binary, [{ fuse: 'OnlyLoadAppFromAsar', state: 'enable' }])).toThrow('not present')
    expect(() => flipFuses(binary, [{ fuse: 'NotAFuse' as never, state: 'enable' }])).toThrow('not present')
  })

  test('hardening profile disables privileged fuses and enables integrity', () => {
    const profile = hardeningProfile()
    expect(profile.RunAsNode).toBe('disable')
    expect(profile.EnableNodeOptionsEnvironmentVariable).toBe('disable')
    expect(profile.EnableEmbeddedAsarIntegrityValidation).toBe('enable')
    expect(profile.OnlyLoadAppFromAsar).toBe('enable')
    expect(profile.EnableCookieEncryption).toBe('enable')
    for (const fuse of HARDENING_FUSES) expect(profile[fuse]).toBeDefined()
    expect(hardeningProfile({ RunAsNode: 'enable' }).RunAsNode).toBe('enable')
  })
})

describe('patchFusesFile', () => {
  test('patches a file in place and is idempotent', () => {
    const dir = mkdtempSync(join(tmpdir(), 'own-fuses-'))
    dirs.push(dir)
    const path = join(dir, 'electron')
    writeFileSync(path, fakeBinary(new Array(FUSE_TABLE.length).fill(FuseState.Enable)))

    const first = patchFusesFile(path, { RunAsNode: 'disable' })
    expect(first.changed).toEqual([{ fuse: 'RunAsNode', state: 'disable' }])
    const reread = readFuses(new Uint8Array(readFileSync(path))).fuses
    expect(reread.RunAsNode).toBe('disable')

    const second = patchFusesFile(path, { RunAsNode: 'disable' })
    expect(second.changed).toEqual([])
  })
})
