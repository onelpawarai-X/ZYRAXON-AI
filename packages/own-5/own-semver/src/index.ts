// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Semantic Versioning 2.0.0 functional API built on the core classes.
 */

import {
  ANY,
  Comparator,
  MAX_SAFE_INTEGER,
  Range,
  SEMVER_SPEC_VERSION,
  SemVer,
  compare as compareWithOperator,
  compareIdentifiers,
  normalizeOptions,
  parseRange,
  rcompareIdentifiers,
  setBounds,
  testSet,
  type Options,
  type ReleaseType,
} from "./core.ts"

export * from "./core.ts"

export const RELEASE_TYPES: ReleaseType[] = [
  "major",
  "minor",
  "patch",
  "premajor",
  "preminor",
  "prepatch",
  "prerelease",
]

/** Parses a version, returning `null` instead of throwing. */
export function parse(version: string | SemVer | null | undefined, options?: Options | boolean): SemVer | null {
  if (version instanceof SemVer) return version
  if (typeof version !== "string") return null
  try {
    return new SemVer(version, options)
  } catch {
    return null
  }
}

/** Returns the normalised version string, or `null`. */
export function valid(version: string | SemVer | null | undefined, options?: Options | boolean): string | null {
  return parse(version, options)?.version ?? null
}

/** Trims whitespace and leading `=`/`v` characters before validating. */
export function clean(version: string | SemVer | null | undefined, options?: Options | boolean): string | null {
  if (typeof version !== "string") return null
  const cleaned = version.trim().replace(/^[=v]+/, "")
  return parse(cleaned, options)?.version ?? null
}

/** Increments a version and returns the new version string. */
export function inc(
  version: string | SemVer,
  release: ReleaseType,
  options?: Options | boolean,
  identifier?: string,
  identifierBase?: false | 0 | 1,
): string | null {
  const parsed = parse(version, options)
  if (!parsed) return null
  const incremented = parsed.inc(release, identifier, identifierBase)
  return incremented ? incremented.version : null
}

/** Describes the most significant difference between two versions. */
export function diff(version1: string | SemVer, version2: string | SemVer): ReleaseType | null {
  const v1 = parse(version1)
  const v2 = parse(version2)
  if (!v1 || !v2) return null
  if (v1.compare(v2) === 0) return null
  const hasPrerelease = v1.prerelease.length > 0 || v2.prerelease.length > 0
  const prefix = hasPrerelease ? "pre" : ""
  for (const key of ["major", "minor", "patch"] as const) {
    if (v1[key] !== v2[key]) return `${prefix}${key}` as ReleaseType
  }
  return hasPrerelease ? "prerelease" : null
}

export function major(version: string | SemVer, options?: Options | boolean): number {
  return new SemVer(version, options).major
}

export function minor(version: string | SemVer, options?: Options | boolean): number {
  return new SemVer(version, options).minor
}

export function patch(version: string | SemVer, options?: Options | boolean): number {
  return new SemVer(version, options).patch
}

export function prerelease(version: string | SemVer, options?: Options | boolean): Array<string | number> | null {
  return new SemVer(version, options).prerelease
}

export function compare(a: string | SemVer, b: string | SemVer, options?: Options | boolean): -1 | 0 | 1 {
  return new SemVer(a, options).compare(new SemVer(b, options))
}

export function rcompare(a: string | SemVer, b: string | SemVer, options?: Options | boolean): -1 | 0 | 1 {
  return compare(b, a, options)
}

export function compareLoose(a: string | SemVer, b: string | SemVer): -1 | 0 | 1 {
  return compare(a, b, { loose: true })
}

export function compareBuild(a: string | SemVer, b: string | SemVer, options?: Options | boolean): -1 | 0 | 1 {
  const left = new SemVer(a, options)
  const right = new SemVer(b, options)
  return (left.compare(right) || left.compareBuild(right)) as -1 | 0 | 1
}

export function sort<T extends string | SemVer>(versions: readonly T[], options?: Options | boolean): T[] {
  return [...versions].sort((a, b) => compareBuild(a, b, options))
}

export function rsort<T extends string | SemVer>(versions: readonly T[], options?: Options | boolean): T[] {
  return [...versions].sort((a, b) => compareBuild(b, a, options))
}

export function gt(a: string | SemVer, b: string | SemVer, options?: Options | boolean): boolean {
  return compare(a, b, options) > 0
}

export function lt(a: string | SemVer, b: string | SemVer, options?: Options | boolean): boolean {
  return compare(a, b, options) < 0
}

export function eq(a: string | SemVer, b: string | SemVer, options?: Options | boolean): boolean {
  return compare(a, b, options) === 0
}

export function neq(a: string | SemVer, b: string | SemVer, options?: Options | boolean): boolean {
  return compare(a, b, options) !== 0
}

export function gte(a: string | SemVer, b: string | SemVer, options?: Options | boolean): boolean {
  return compare(a, b, options) >= 0
}

export function lte(a: string | SemVer, b: string | SemVer, options?: Options | boolean): boolean {
  return compare(a, b, options) <= 0
}

export function cmp(a: string | SemVer, operator: string, b: string | SemVer, options?: Options | boolean): boolean {
  return compareWithOperator(a, operator, b, options)
}

const COERCE = /(^|[^\d])(\d{1,16})(?:\.(\d{1,16}))?(?:\.(\d{1,16}))?(?:$|[^\d])/

/** Extracts the first (or last, with `rtl`) version-like substring. */
export function coerce(version: string | number | SemVer, options?: Options | boolean): SemVer | null {
  if (version instanceof SemVer) return version
  const input = String(version)
  const opts = normalizeOptions(options)

  let match: RegExpExecArray | null = null
  if (opts.rtl) {
    const re = new RegExp(COERCE.source, "g")
    let candidate: RegExpExecArray | null
    while ((candidate = re.exec(input))) {
      match = candidate
      if (candidate.index === re.lastIndex) re.lastIndex++
    }
  } else {
    match = COERCE.exec(input)
  }
  if (!match) return null

  const parts = [Number(match[2]), Number(match[3] ?? 0), Number(match[4] ?? 0)]
  if (parts.some((part) => !Number.isSafeInteger(part) || part > MAX_SAFE_INTEGER)) return null
  return new SemVer(parts.join("."), opts)
}

/** Whether a version satisfies a range. */
export function satisfies(
  version: string | SemVer | null | undefined,
  range: string | Range,
  options?: Options | boolean,
): boolean {
  try {
    return new Range(range, options).test(version ?? null)
  } catch {
    return false
  }
}

/** Highest version satisfying the range. */
export function maxSatisfying<T extends string | SemVer>(
  versions: readonly T[],
  range: string | Range,
  options?: Options | boolean,
): T | null {
  let max: T | null = null
  let maxVersion: SemVer | null = null
  for (const version of versions) {
    if (!satisfies(version, range, options)) continue
    const parsed = new SemVer(version, options)
    if (!maxVersion || parsed.compare(maxVersion) > 0) {
      max = version
      maxVersion = parsed
    }
  }
  return max
}

/** Lowest version satisfying the range. */
export function minSatisfying<T extends string | SemVer>(
  versions: readonly T[],
  range: string | Range,
  options?: Options | boolean,
): T | null {
  let min: T | null = null
  let minVersion: SemVer | null = null
  for (const version of versions) {
    if (!satisfies(version, range, options)) continue
    const parsed = new SemVer(version, options)
    if (!minVersion || parsed.compare(minVersion) < 0) {
      min = version
      minVersion = parsed
    }
  }
  return min
}

/** Lowest version that can satisfy the range. */
export function minVersion(range: string | Range, options?: Options | boolean): SemVer | null {
  const parsed = range instanceof Range ? range : new Range(range, options)
  for (const set of parsed.set) {
    const { lower, lowerInclusive } = setBounds(set)
    const candidates: SemVer[] = []
    if (!lower) {
      candidates.push(new SemVer("0.0.0"), new SemVer("0.0.0-0"))
    } else {
      candidates.push(new SemVer(lower.version))
      if (!lowerInclusive) {
        const bumped = new SemVer(lower.version)
        bumped.inc("patch")
        candidates.push(bumped, new SemVer(`${lower.major}.${lower.minor}.${lower.patch}-0`))
      }
    }
    candidates.sort((a, b) => a.compare(b))
    for (const candidate of candidates) if (parsed.test(candidate)) return candidate
  }
  return null
}

/** Validates a range, returning the original string or `null`. */
export function validRange(range: string | Range | null | undefined, options?: Options | boolean): string | null {
  if (range instanceof Range) return range.raw
  if (typeof range !== "string") return null
  try {
    return new Range(range, options).raw || "*"
  } catch {
    return null
  }
}

/**
 * Whether a version lies entirely outside a range (`hilo = ">"` above it,
 * `hilo = "<"` below it).
 */
export function outside(
  version: string | SemVer,
  range: string | Range,
  hilo: ">" | "<",
  options?: Options | boolean,
): boolean {
  const parsed = range instanceof Range ? range : new Range(range, options)
  const target = new SemVer(version, options)
  if (parsed.test(target)) return false

  for (const set of parsed.set) {
    const bounds = setBounds(set)
    if (hilo === ">") {
      if (!bounds.upper) return false
      const order = target.compare(bounds.upper)
      if (order < 0) return false
      if (order === 0 && bounds.upperInclusive) return false
    } else {
      if (!bounds.lower) return false
      const order = target.compare(bounds.lower)
      if (order > 0) return false
      if (order === 0 && bounds.lowerInclusive) return false
    }
  }
  return true
}

export function gtr(version: string | SemVer, range: string | Range, options?: Options | boolean): boolean {
  return outside(version, range, ">", options)
}

export function ltr(version: string | SemVer, range: string | Range, options?: Options | boolean): boolean {
  return outside(version, range, "<", options)
}

/** Whether two ranges overlap. */
export function intersects(
  range1: string | Range,
  range2: string | Range,
  options?: Options | boolean,
): boolean {
  return new Range(range1, options).intersects(new Range(range2, options), options)
}

/** Whether every version allowed by `sub` is also allowed by `dom`. */
export function subset(
  sub: string | Range,
  dom: string | Range,
  options?: Options | boolean,
): boolean {
  const subRange = new Range(sub, options)
  const domRange = new Range(dom, options)

  return subRange.set.every((subSet) =>
    domRange.set.some((domSet) => {
      const subBounds = setBounds(subSet)
      const domBounds = setBounds(domSet)
      if (domBounds.lower) {
        if (!subBounds.lower) return false
        const order = domBounds.lower.compare(subBounds.lower)
        if (order > 0) return false
        if (order === 0 && !domBounds.lowerInclusive && subBounds.lowerInclusive) return false
      }
      if (domBounds.upper) {
        if (!subBounds.upper) return false
        const order = domBounds.upper.compare(subBounds.upper)
        if (order < 0) return false
        if (order === 0 && !domBounds.upperInclusive && subBounds.upperInclusive) return false
      }
      // A sub-range that admits prereleases needs a dom set that admits them too.
      const subPrerelease = subSet.some((comparator) => comparator.semver !== ANY && comparator.semver.prerelease.length > 0)
      const domPrerelease = domSet.some((comparator) => comparator.semver !== ANY && comparator.semver.prerelease.length > 0)
      if (subPrerelease && !domPrerelease && !domRange.includePrerelease) return false
      return true
    }),
  )
}

/**
 * Returns a simpler range that matches exactly the same versions from the given
 * list, falling back to the original range when no simpler form is equivalent.
 */
export function simplifyRange(
  versions: readonly string[],
  range: string | Range,
  options?: Options | boolean,
): string {
  const parsed = range instanceof Range ? range : new Range(range, options)
  const matched = versions.filter((version) => parsed.test(version)).sort((a, b) => compare(a, b))
  if (!matched.length) return "<0.0.0-0"
  if (matched.length === versions.length) return "*"
  const candidate = `>=${matched[0]} <=${matched[matched.length - 1]}`
  const candidateRange = new Range(candidate, options)
  const equivalent = versions.every((version) => candidateRange.test(version) === parsed.test(version))
  return equivalent ? candidate : parsed.raw || "*"
}

export interface SemverApi {
  parse: typeof parse
  valid: typeof valid
  clean: typeof clean
  inc: typeof inc
  diff: typeof diff
  major: typeof major
  minor: typeof minor
  patch: typeof patch
  prerelease: typeof prerelease
  compare: typeof compare
  rcompare: typeof rcompare
  compareLoose: typeof compareLoose
  compareBuild: typeof compareBuild
  sort: typeof sort
  rsort: typeof rsort
  gt: typeof gt
  lt: typeof lt
  eq: typeof eq
  neq: typeof neq
  gte: typeof gte
  lte: typeof lte
  cmp: typeof cmp
  coerce: typeof coerce
  satisfies: typeof satisfies
  maxSatisfying: typeof maxSatisfying
  minSatisfying: typeof minSatisfying
  minVersion: typeof minVersion
  validRange: typeof validRange
  outside: typeof outside
  gtr: typeof gtr
  ltr: typeof ltr
  intersects: typeof intersects
  subset: typeof subset
  simplifyRange: typeof simplifyRange
  parseRange: typeof parseRange
  SemVer: typeof SemVer
  Range: typeof Range
  Comparator: typeof Comparator
  compareIdentifiers: typeof compareIdentifiers
  rcompareIdentifiers: typeof rcompareIdentifiers
  RELEASE_TYPES: ReleaseType[]
  SEMVER_SPEC_VERSION: string
}

const semver: SemverApi = {
  parse,
  valid,
  clean,
  inc,
  diff,
  major,
  minor,
  patch,
  prerelease,
  compare,
  rcompare,
  compareLoose,
  compareBuild,
  sort,
  rsort,
  gt,
  lt,
  eq,
  neq,
  gte,
  lte,
  cmp,
  coerce,
  satisfies,
  maxSatisfying,
  minSatisfying,
  minVersion,
  validRange,
  outside,
  gtr,
  ltr,
  intersects,
  subset,
  simplifyRange,
  parseRange,
  SemVer,
  Range,
  Comparator,
  compareIdentifiers,
  rcompareIdentifiers,
  RELEASE_TYPES,
  SEMVER_SPEC_VERSION,
}

export default semver
