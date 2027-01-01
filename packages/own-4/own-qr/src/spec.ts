// Copyright (c) 2027 onelpawarai. All rights reserved.

export type EcLevel = "L" | "M" | "Q" | "H"

export interface BlockSpec {
  ecCodewords: number
  groups: Array<{ count: number; dataCodewords: number }>
}

/** Format-info encoding of each EC level (2 bits). */
export const EC_LEVEL_BITS: Record<EcLevel, number> = { L: 1, M: 0, Q: 3, H: 2 }
export const EC_LEVELS: EcLevel[] = ["L", "M", "Q", "H"]
export const EC_LEVEL_FROM_BITS: Record<number, EcLevel> = { 1: "L", 0: "M", 3: "Q", 2: "H" }

/** Block layout per version (1-10) and EC level, from ISO/IEC 18004 table 9. */
export const BLOCKS: Record<number, Record<EcLevel, BlockSpec>> = {
  1: {
    L: { ecCodewords: 7, groups: [{ count: 1, dataCodewords: 19 }] },
    M: { ecCodewords: 10, groups: [{ count: 1, dataCodewords: 16 }] },
    Q: { ecCodewords: 13, groups: [{ count: 1, dataCodewords: 13 }] },
    H: { ecCodewords: 17, groups: [{ count: 1, dataCodewords: 9 }] },
  },
  2: {
    L: { ecCodewords: 10, groups: [{ count: 1, dataCodewords: 34 }] },
    M: { ecCodewords: 16, groups: [{ count: 1, dataCodewords: 28 }] },
    Q: { ecCodewords: 22, groups: [{ count: 1, dataCodewords: 22 }] },
    H: { ecCodewords: 28, groups: [{ count: 1, dataCodewords: 16 }] },
  },
  3: {
    L: { ecCodewords: 15, groups: [{ count: 1, dataCodewords: 55 }] },
    M: { ecCodewords: 26, groups: [{ count: 1, dataCodewords: 44 }] },
    Q: { ecCodewords: 18, groups: [{ count: 2, dataCodewords: 17 }] },
    H: { ecCodewords: 22, groups: [{ count: 2, dataCodewords: 13 }] },
  },
  4: {
    L: { ecCodewords: 20, groups: [{ count: 1, dataCodewords: 80 }] },
    M: { ecCodewords: 18, groups: [{ count: 2, dataCodewords: 32 }] },
    Q: { ecCodewords: 26, groups: [{ count: 2, dataCodewords: 24 }] },
    H: { ecCodewords: 16, groups: [{ count: 4, dataCodewords: 9 }] },
  },
  5: {
    L: { ecCodewords: 26, groups: [{ count: 1, dataCodewords: 108 }] },
    M: { ecCodewords: 24, groups: [{ count: 2, dataCodewords: 43 }] },
    Q: { ecCodewords: 18, groups: [{ count: 2, dataCodewords: 15 }, { count: 2, dataCodewords: 16 }] },
    H: { ecCodewords: 22, groups: [{ count: 2, dataCodewords: 11 }, { count: 2, dataCodewords: 12 }] },
  },
  6: {
    L: { ecCodewords: 18, groups: [{ count: 2, dataCodewords: 68 }] },
    M: { ecCodewords: 16, groups: [{ count: 4, dataCodewords: 27 }] },
    Q: { ecCodewords: 24, groups: [{ count: 4, dataCodewords: 19 }] },
    H: { ecCodewords: 28, groups: [{ count: 4, dataCodewords: 15 }] },
  },
  7: {
    L: { ecCodewords: 20, groups: [{ count: 2, dataCodewords: 78 }] },
    M: { ecCodewords: 18, groups: [{ count: 4, dataCodewords: 31 }] },
    Q: { ecCodewords: 18, groups: [{ count: 2, dataCodewords: 14 }, { count: 4, dataCodewords: 15 }] },
    H: { ecCodewords: 26, groups: [{ count: 4, dataCodewords: 13 }, { count: 1, dataCodewords: 14 }] },
  },
  8: {
    L: { ecCodewords: 24, groups: [{ count: 2, dataCodewords: 97 }] },
    M: { ecCodewords: 22, groups: [{ count: 2, dataCodewords: 38 }, { count: 2, dataCodewords: 39 }] },
    Q: { ecCodewords: 22, groups: [{ count: 4, dataCodewords: 18 }, { count: 2, dataCodewords: 19 }] },
    H: { ecCodewords: 26, groups: [{ count: 4, dataCodewords: 14 }, { count: 2, dataCodewords: 15 }] },
  },
  9: {
    L: { ecCodewords: 30, groups: [{ count: 2, dataCodewords: 116 }] },
    M: { ecCodewords: 22, groups: [{ count: 3, dataCodewords: 36 }, { count: 2, dataCodewords: 37 }] },
    Q: { ecCodewords: 20, groups: [{ count: 4, dataCodewords: 16 }, { count: 4, dataCodewords: 17 }] },
    H: { ecCodewords: 24, groups: [{ count: 4, dataCodewords: 12 }, { count: 4, dataCodewords: 13 }] },
  },
  10: {
    L: { ecCodewords: 18, groups: [{ count: 2, dataCodewords: 68 }, { count: 2, dataCodewords: 69 }] },
    M: { ecCodewords: 26, groups: [{ count: 4, dataCodewords: 43 }, { count: 1, dataCodewords: 44 }] },
    Q: { ecCodewords: 24, groups: [{ count: 6, dataCodewords: 19 }, { count: 2, dataCodewords: 20 }] },
    H: { ecCodewords: 28, groups: [{ count: 6, dataCodewords: 15 }, { count: 2, dataCodewords: 16 }] },
  },
}

export const MAX_SUPPORTED_VERSION = 10

export function sizeForVersion(version: number): number {
  return version * 4 + 17
}

/** Total codewords (data + EC) for a version, derived from the module count. */
export function totalCodewords(version: number): number {
  let result = (16 * version + 128) * version + 64
  if (version >= 2) {
    const alignment = Math.floor(version / 7) + 2
    result -= (25 * alignment - 10) * alignment - 55
    if (version >= 7) result -= 36
  }
  return Math.floor(result / 8)
}

export function alignmentPositions(version: number): number[] {
  if (version === 1) return []
  const count = Math.floor(version / 7) + 2
  const step = Math.floor((version * 8 + count * 3 + 5) / (count * 4 - 4)) * 2
  const result = [6]
  for (let position = sizeForVersion(version) - 7; result.length < count; position -= step) result.splice(1, 0, position)
  return result
}

export function dataCodewordCount(version: number, level: EcLevel): number {
  const spec = BLOCKS[version]?.[level]
  if (!spec) throw new Error(`no block layout for version ${version} level ${level}`)
  return spec.groups.reduce((sum, group) => sum + group.count * group.dataCodewords, 0)
}

/** Validates the block table against the module-derived codeword count. */
export function assertSpec(version: number, level: EcLevel): BlockSpec {
  const spec = BLOCKS[version]?.[level]
  if (!spec) throw new Error(`unsupported QR version ${version}`)
  const blocks = spec.groups.reduce((sum, group) => sum + group.count, 0)
  const total = spec.groups.reduce((sum, group) => sum + group.count * (group.dataCodewords + spec.ecCodewords), 0)
  if (total !== totalCodewords(version)) throw new Error(`QR spec mismatch for version ${version}-${level}: ${total} != ${totalCodewords(version)}`)
  if (blocks <= 0) throw new Error("QR spec has no blocks")
  return spec
}

export function blocksFor(version: number, level: EcLevel): Array<{ dataCodewords: number; ecCodewords: number }> {
  const spec = assertSpec(version, level)
  const blocks: Array<{ dataCodewords: number; ecCodewords: number }> = []
  for (const group of spec.groups) {
    for (let index = 0; index < group.count; index += 1) blocks.push({ dataCodewords: group.dataCodewords, ecCodewords: spec.ecCodewords })
  }
  return blocks
}
