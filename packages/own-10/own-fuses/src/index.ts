// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Electron fuse reader and writer.
 *
 * Fuses are single-byte switches embedded in the Electron binary that control
 * security-relevant behaviour (RunAsNode, asar integrity, NODE_OPTIONS, ...).
 * This module locates the fuse wire, decodes it, plans changes and patches the
 * binary while verifying the result.
 */
import { readFileSync, writeFileSync } from 'node:fs'

export const FUSE_MAGIC = 'dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX'

export enum FuseState {
  Enable = 0x30,
  Disable = 0x31,
  Removed = 0x90,
  Invalid = 0x91,
}

export type FuseName =
  | 'RunAsNode'
  | 'EnableCookieEncryption'
  | 'EnableNodeOptionsEnvironmentVariable'
  | 'EnableNodeCliInspectArguments'
  | 'EnableEmbeddedAsarIntegrityValidation'
  | 'OnlyLoadAppFromAsar'
  | 'LoadBrowserProcessSpecificV8Snapshot'
  | 'GrantFileProtocolExtraPrivileges'
  | 'EnableBlinkFeatures'

export const FUSE_TABLE: readonly FuseName[] = [
  'RunAsNode',
  'EnableCookieEncryption',
  'EnableNodeOptionsEnvironmentVariable',
  'EnableNodeCliInspectArguments',
  'EnableEmbeddedAsarIntegrityValidation',
  'OnlyLoadAppFromAsar',
  'LoadBrowserProcessSpecificV8Snapshot',
  'GrantFileProtocolExtraPrivileges',
  'EnableBlinkFeatures',
]

export const FuseV1Options = Object.fromEntries(FUSE_TABLE.map((name, index) => [name, index])) as Record<
  Exclude<FuseName, 'EnableBlinkFeatures'>,
  number
>

export const FuseV2Options = Object.fromEntries(FUSE_TABLE.map((name, index) => [name, index])) as Record<
  FuseName,
  number
>

/** Fuses that weaken the runtime when enabled; the defaults disable them. */
export const HARDENING_FUSES: readonly FuseName[] = [
  'RunAsNode',
  'EnableNodeOptionsEnvironmentVariable',
  'EnableNodeCliInspectArguments',
  'EnableEmbeddedAsarIntegrityValidation',
  'OnlyLoadAppFromAsar',
  'GrantFileProtocolExtraPrivileges',
]

export type FuseWire = 'enable' | 'disable' | 'removed' | 'invalid'
export type FuseMap = Partial<Record<FuseName, FuseWire>>

export interface FuseLocation {
  /** Offset of the magic marker inside the binary. */
  offset: number
  version: number
  fuseCount: number
  /** Offset of the first fuse byte. */
  wireOffset: number
}

export class FuseError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'FuseError'
  }
}

function stateToWire(state: FuseState): FuseWire {
  switch (state) {
    case FuseState.Enable:
      return 'enable'
    case FuseState.Disable:
      return 'disable'
    case FuseState.Removed:
      return 'removed'
    default:
      return 'invalid'
  }
}

function wireToState(wire: FuseWire): FuseState {
  switch (wire) {
    case 'enable':
      return FuseState.Enable
    case 'disable':
      return FuseState.Disable
    case 'removed':
      return FuseState.Removed
    default:
      return FuseState.Invalid
  }
}

export function findFuseWire(binary: Uint8Array): FuseLocation | undefined {
  const magic = new TextEncoder().encode(FUSE_MAGIC)
  const limit = binary.length - magic.length - 2
  outer: for (let offset = 0; offset <= limit; offset++) {
    for (let index = 0; index < magic.length; index++) {
      if (binary[offset + index] !== magic[index]) continue outer
    }
    const version = binary[offset + magic.length]!
    const fuseCount = binary[offset + magic.length + 1]!
    if (fuseCount === 0 || fuseCount > 64) continue
    return { offset, version, fuseCount, wireOffset: offset + magic.length + 2 }
  }
  return undefined
}

export function readFuses(binary: Uint8Array): { location: FuseLocation; fuses: FuseMap } {
  const location = findFuseWire(binary)
  if (!location) throw new FuseError('fuse wire not found in binary')
  const fuses: FuseMap = {}
  for (let index = 0; index < location.fuseCount; index++) {
    const name = FUSE_TABLE[index]
    if (!name) continue
    fuses[name] = stateToWire(binary[location.wireOffset + index] as FuseState)
  }
  return { location, fuses }
}

export interface FuseChange {
  fuse: FuseName
  state: FuseWire
}

export interface PatchResult {
  binary: Uint8Array
  changed: FuseChange[]
  before: FuseMap
  after: FuseMap
}

/** Compute the changes needed to move from `current` to `desired`. */
export function planFuseChanges(current: FuseMap, desired: FuseMap): FuseChange[] {
  const changes: FuseChange[] = []
  for (const [fuse, state] of Object.entries(desired) as [FuseName, FuseWire][]) {
    if (current[fuse] === state) continue
    changes.push({ fuse, state })
  }
  return changes
}

/**
 * Patch fuses in a copy of the binary. The input is never mutated; the result is
 * verified by re-reading the wire.
 */
export function flipFuses(binary: Uint8Array, changes: readonly FuseChange[]): PatchResult {
  const { location, fuses } = readFuses(binary)
  const copy = new Uint8Array(binary)
  for (const change of changes) {
    const index = FUSE_TABLE.indexOf(change.fuse)
    if (index === -1 || index >= location.fuseCount) {
      throw new FuseError(`fuse ${change.fuse} is not present in this binary (${location.fuseCount} fuses)`)
    }
    copy[location.wireOffset + index] = wireToState(change.state)
  }
  const after = readFuses(copy).fuses
  for (const change of changes) {
    if (after[change.fuse] !== change.state) {
      throw new FuseError(`failed to set fuse ${change.fuse} to ${change.state}`)
    }
  }
  return { binary: copy, changed: [...changes], before: fuses, after }
}

/** Verify that every expectation holds; returns the mismatches. */
export function verifyFuses(binary: Uint8Array, expected: FuseMap): FuseChange[] {
  const { fuses } = readFuses(binary)
  const mismatches: FuseChange[] = []
  for (const [fuse, state] of Object.entries(expected) as [FuseName, FuseWire][]) {
    if (fuses[fuse] !== state) mismatches.push({ fuse, state })
  }
  return mismatches
}

/** Default hardening profile applied to packaged desktop builds. */
export function hardeningProfile(extra: FuseMap = {}): FuseMap {
  const profile: FuseMap = {
    EnableCookieEncryption: 'enable',
    EnableEmbeddedAsarIntegrityValidation: 'enable',
    OnlyLoadAppFromAsar: 'enable',
  }
  for (const fuse of HARDENING_FUSES) {
    if (fuse === 'EnableEmbeddedAsarIntegrityValidation' || fuse === 'OnlyLoadAppFromAsar') continue
    profile[fuse] = 'disable'
  }
  return { ...profile, ...extra }
}

export function patchFusesFile(path: string, desired: FuseMap): PatchResult {
  const binary = new Uint8Array(readFileSync(path))
  const { fuses } = readFuses(binary)
  const changes = planFuseChanges(fuses, desired)
  if (changes.length === 0) return { binary, changed: [], before: fuses, after: fuses }
  const result = flipFuses(binary, changes)
  writeFileSync(path, result.binary)
  return result
}
