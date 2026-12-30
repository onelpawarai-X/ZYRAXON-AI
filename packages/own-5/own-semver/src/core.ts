// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Semantic Versioning 2.0.0 core: versions, comparators and ranges.
 */

export interface Options {
  loose?: boolean
  includePrerelease?: boolean
  rtl?: boolean
}

export type ReleaseType = "major" | "minor" | "patch" | "premajor" | "preminor" | "prepatch" | "prerelease"

export const SEMVER_SPEC_VERSION = "2.0.0"
export const MAX_LENGTH = 256
export const MAX_SAFE_INTEGER = Number.MAX_SAFE_INTEGER

const NUMERIC = "0|[1-9]\\d*"
const NON_NUMERIC = "\\d*[a-zA-Z-][a-zA-Z0-9-]*"
const PRERELEASE_IDENTIFIER = `(?:${NUMERIC}|${NON_NUMERIC})`
const BUILD_IDENTIFIER = "[0-9A-Za-z-]+"
const FULL_PLAIN = `v?(${NUMERIC})\\.(${NUMERIC})\\.(${NUMERIC})`
const FULL = `${FULL_PLAIN}(?:-(${PRERELEASE_IDENTIFIER}(?:\\.${PRERELEASE_IDENTIFIER})*))?(?:\\+(${BUILD_IDENTIFIER}(?:\\.${BUILD_IDENTIFIER})*))?`
const LOOSE_PLAIN = `[v=\\s]*(\\d+)(?:\\.(\\d+)(?:\\.(\\d+)(?:\\.(\\d+))?)?)?`
const LOOSE = `${LOOSE_PLAIN}(?:-?(${PRERELEASE_IDENTIFIER}(?:\\.${PRERELEASE_IDENTIFIER})*))?(?:\\+(${BUILD_IDENTIFIER}(?:\\.${BUILD_IDENTIFIER})*))?`

const RE_FULL = new RegExp(`^${FULL}$`)
const RE_LOOSE = new RegExp(`^${LOOSE}$`)

export function normalizeOptions(options?: Options | boolean): Options {
  if (!options) return {}
  if (typeof options === "boolean") return { loose: options }
  return options
}

function parseIdentifier(identifier: string): string | number {
  if (/^[0-9]+$/.test(identifier)) {
    const value = Number(identifier)
    return Number.isSafeInteger(value) ? value : identifier
  }
  return identifier
}

/** Compares two prerelease identifiers following SemVer 2.0.0 rules. */
export function compareIdentifiers(a: string | number | null | undefined, b: string | number | null | undefined): number {
  const left = a ?? ""
  const right = b ?? ""
  const leftNumeric = typeof left === "number" || /^[0-9]+$/.test(String(left))
  const rightNumeric = typeof right === "number" || /^[0-9]+$/.test(String(right))
  if (leftNumeric && rightNumeric) {
    const l = Number(left)
    const r = Number(right)
    return l === r ? 0 : l < r ? -1 : 1
  }
  if (leftNumeric) return -1
  if (rightNumeric) return 1
  const l = String(left)
  const r = String(right)
  return l === r ? 0 : l < r ? -1 : 1
}

export function rcompareIdentifiers(a: string | number | null | undefined, b: string | number | null | undefined): number {
  return compareIdentifiers(b, a)
}

export class SemVer {
  raw!: string
  readonly loose!: boolean
  readonly options!: Options
  major!: number
  minor!: number
  patch!: number
  prerelease!: Array<string | number>
  build!: string[]
  version!: string

  constructor(version: string | SemVer, options?: Options | boolean) {
    const opts = normalizeOptions(options)
    if (version instanceof SemVer) {
      if (version.loose === Boolean(opts.loose) && version.includePrerelease === Boolean(opts.includePrerelease)) return version
      version = version.version
    }
    if (typeof version !== "string") throw new TypeError(`invalid version: ${String(version)}`)
    if (version.length > MAX_LENGTH) throw new TypeError(`version is longer than ${MAX_LENGTH} characters`)

    this.options = opts
    this.loose = Boolean(opts.loose)
    const match = version.trim().match(this.loose ? RE_LOOSE : RE_FULL)
    if (!match) throw new TypeError(`invalid version: ${version}`)

    this.raw = version
    this.major = Number(match[1])
    this.minor = Number(match[2] ?? 0)
    this.patch = Number(match[3] ?? 0)
    if (this.major > MAX_SAFE_INTEGER || this.minor > MAX_SAFE_INTEGER || this.patch > MAX_SAFE_INTEGER) {
      throw new TypeError(`version components exceed MAX_SAFE_INTEGER: ${version}`)
    }
    this.prerelease = match[4]
      ? match[4].split(".").map((identifier) => {
          const parsed = parseIdentifier(identifier)
          if (typeof parsed === "number" && parsed >= MAX_SAFE_INTEGER) {
            throw new TypeError(`prerelease identifier too large: ${identifier}`)
          }
          return parsed
        })
      : []
    this.build = match[5] ? match[5].split(".") : []
    this.version = this.format()
  }

  get includePrerelease(): boolean {
    return Boolean(this.options.includePrerelease)
  }

  format(): string {
    let version = `${this.major}.${this.minor}.${this.patch}`
    if (this.prerelease.length) version += `-${this.prerelease.join(".")}`
    return version
  }

  toString(): string {
    return this.version
  }

  compare(other: SemVer | string): -1 | 0 | 1 {
    const target = typeof other === "string" ? new SemVer(other, this.options) : other
    if (target.version === this.version) return 0
    return (this.compareMain(target) || this.comparePre(target)) as -1 | 0 | 1
  }

  compareMain(other: SemVer | string): -1 | 0 | 1 {
    const target = typeof other === "string" ? new SemVer(other, this.options) : other
    return (
      compareIdentifiers(this.major, target.major) ||
      compareIdentifiers(this.minor, target.minor) ||
      compareIdentifiers(this.patch, target.patch)
    ) as -1 | 0 | 1
  }

  comparePre(other: SemVer | string): -1 | 0 | 1 {
    const target = typeof other === "string" ? new SemVer(other, this.options) : other
    if (this.prerelease.length && !target.prerelease.length) return -1
    if (!this.prerelease.length && target.prerelease.length) return 1
    if (!this.prerelease.length && !target.prerelease.length) return 0
    for (let index = 0; ; index++) {
      const left = this.prerelease[index]
      const right = target.prerelease[index]
      if (left === undefined && right === undefined) return 0
      if (right === undefined) return 1
      if (left === undefined) return -1
      if (left === right) continue
      return compareIdentifiers(left, right) as -1 | 0 | 1
    }
  }

  compareBuild(other: SemVer | string): -1 | 0 | 1 {
    const target = typeof other === "string" ? new SemVer(other, this.options) : other
    for (let index = 0; ; index++) {
      const left = this.build[index]
      const right = target.build[index]
      if (left === undefined && right === undefined) return 0
      if (right === undefined) return 1
      if (left === undefined) return -1
      if (left === right) continue
      return compareIdentifiers(left, right) as -1 | 0 | 1
    }
  }

  inc(release: ReleaseType, identifier?: string, identifierBase?: false | 0 | 1): SemVer | null {
    switch (release) {
      case "premajor":
        this.prerelease = []
        this.patch = 0
        this.minor = 0
        this.major++
        this.bumpPrerelease(identifier, identifierBase)
        break
      case "preminor":
        this.prerelease = []
        this.patch = 0
        this.minor++
        this.bumpPrerelease(identifier, identifierBase)
        break
      case "prepatch":
        this.prerelease = []
        this.inc("patch", identifier, identifierBase)
        this.bumpPrerelease(identifier, identifierBase)
        break
      case "prerelease":
        if (this.prerelease.length === 0) this.inc("patch", identifier, identifierBase)
        this.bumpPrerelease(identifier, identifierBase)
        break
      case "major":
        if (this.minor !== 0 || this.patch !== 0 || this.prerelease.length === 0) this.major++
        this.minor = 0
        this.patch = 0
        this.prerelease = []
        break
      case "minor":
        if (this.patch !== 0 || this.prerelease.length === 0) this.minor++
        this.patch = 0
        this.prerelease = []
        break
      case "patch":
        if (this.prerelease.length === 0) this.patch++
        this.prerelease = []
        break
      default:
        throw new TypeError(`invalid increment argument: ${release}`)
    }
    this.version = this.format()
    this.raw = this.version
    return this
  }

  private bumpPrerelease(identifier?: string, identifierBase?: false | 0 | 1): void {
    const base = Number(identifierBase) === 1 ? 1 : 0
    if (this.prerelease.length === 0) {
      this.prerelease = [base]
    } else {
      let index = this.prerelease.length
      let bumped = false
      while (--index >= 0) {
        if (typeof this.prerelease[index] === "number") {
          this.prerelease[index] = (this.prerelease[index] as number) + 1
          bumped = true
          break
        }
      }
      if (!bumped) {
        if (identifier && identifierBase === false && this.prerelease.join(".") === identifier) return
        this.prerelease.push(base)
      }
    }
    if (identifier) {
      const current = this.prerelease.join(".")
      if (current === `${identifier}.${base}` && identifierBase === false) return
      if (current.startsWith(`${identifier}.`)) this.prerelease = [identifier, ...this.prerelease.slice(1)]
      else this.prerelease = [identifier, base]
    }
  }
}

export const ANY = Symbol("SemVer ANY")

export class Comparator {
  readonly options!: Options
  readonly loose!: boolean
  operator!: "" | "=" | "<" | ">" | "<=" | ">="
  semver!: SemVer | typeof ANY
  value!: string

  constructor(comp: string | Comparator, options?: Options | boolean) {
    const opts = normalizeOptions(options)
    if (comp instanceof Comparator) {
      if (comp.loose === Boolean(opts.loose)) return comp
      comp = comp.value
    }
    this.options = opts
    this.loose = Boolean(opts.loose)
    this.operator = ""
    this.semver = ANY
    this.value = ""
    this.parse(comp)
  }

  parse(comp: string): void {
    const value = comp.trim()
    if (value === "") {
      this.operator = ""
      this.semver = ANY
      this.value = ""
      return
    }
    const operatorMatch = /^(<=|>=|<|>|=)?\s*(.*)$/.exec(value)
    const operator = (operatorMatch?.[1] ?? "") as Comparator["operator"]
    const version = operatorMatch?.[2] ?? ""
    const semver = new SemVer(version, this.options)
    this.operator = operator === "=" ? "" : operator
    this.semver = semver
    this.value = this.operator + semver.version
  }

  toString(): string {
    return this.value
  }

  test(version: string | SemVer): boolean {
    if (this.semver === ANY) return true
    const target = typeof version === "string" ? new SemVer(version, this.options) : version
    return compare(target, this.operator, this.semver)
  }

  intersects(other: Comparator, options?: Options | boolean): boolean {
    if (this.semver === ANY || other.semver === ANY) return true
    return new Range(this.value, options).intersects(new Range(other.value, options), options)
  }
}

/** Compares `a` against `b` using a comparator operator. */
export function compare(a: string | SemVer, operator: string, b: string | SemVer, options?: Options | boolean): boolean {
  const left = typeof a === "string" ? new SemVer(a, options) : a
  const right = typeof b === "string" ? new SemVer(b, options) : b
  switch (operator) {
    case "":
    case "=":
    case "==":
      return left.compare(right) === 0
    case "!=":
      return left.compare(right) !== 0
    case ">":
      return left.compare(right) > 0
    case ">=":
      return left.compare(right) >= 0
    case "<":
      return left.compare(right) < 0
    case "<=":
      return left.compare(right) <= 0
    default:
      throw new TypeError(`invalid operator: ${operator}`)
  }
}

const ANY_COMPARATOR = new Comparator("")

export class Range {
  readonly raw!: string
  readonly options!: Options
  readonly loose!: boolean
  readonly includePrerelease!: boolean
  readonly set!: Comparator[][]

  constructor(range: string | Range | Comparator, options?: Options | boolean) {
    const opts = normalizeOptions(options)
    if (range instanceof Range) {
      if (range.loose === Boolean(opts.loose) && range.includePrerelease === Boolean(opts.includePrerelease)) return range
      range = range.raw
    }
    if (range instanceof Comparator) {
      this.raw = range.value
      this.options = opts
      this.loose = Boolean(opts.loose)
      this.includePrerelease = Boolean(opts.includePrerelease)
      this.set = [[range]]
      return
    }
    if (typeof range !== "string") throw new TypeError(`invalid range: ${String(range)}`)
    this.options = opts
    this.loose = Boolean(opts.loose)
    this.includePrerelease = Boolean(opts.includePrerelease)
    this.raw = range.trim().replace(/\s+/g, " ")
    const sets = this.raw
      .split("||")
      .map((part) => parseRange(part.trim(), this.options))
      .filter((set) => set.length > 0)
    this.set = sets.length ? sets : [[ANY_COMPARATOR]]
  }

  format(): string {
    return (
      this.set
        .map((set) => set.map((comparator) => comparator.value).join(" ").trim())
        .filter(Boolean)
        .join(" || ") || "*"
    )
  }

  toString(): string {
    return this.format()
  }

  test(version: string | SemVer | null | undefined): boolean {
    if (!version) return false
    let target: SemVer
    if (typeof version === "string") {
      try {
        target = new SemVer(version, this.options)
      } catch {
        return false
      }
    } else target = version
    for (const set of this.set) if (testSet(set, target, this.includePrerelease)) return true
    return false
  }

  intersects(other: Range | string, options?: Options | boolean): boolean {
    const right = other instanceof Range ? other : new Range(other, options ?? this.options)
    for (const leftSet of this.set) {
      for (const rightSet of right.set) {
        if (setsIntersect(leftSet, rightSet)) return true
      }
    }
    return false
  }
}

export function testSet(set: Comparator[], version: SemVer, includePrerelease: boolean): boolean {
  let allowedPrerelease = false
  for (const comparator of set) {
    if (!comparator.test(version)) return false
    if (comparator.semver !== ANY) {
      const bound = comparator.semver
      if (
        bound.prerelease.length > 0 &&
        bound.major === version.major &&
        bound.minor === version.minor &&
        bound.patch === version.patch
      ) {
        allowedPrerelease = true
      }
    }
  }
  if (version.prerelease.length > 0 && !includePrerelease && !allowedPrerelease) return false
  return true
}

export interface Bounds {
  lower: SemVer | null
  lowerInclusive: boolean
  upper: SemVer | null
  upperInclusive: boolean
}

export function setBounds(set: Comparator[]): Bounds {
  let lower: SemVer | null = null
  let lowerInclusive = false
  let upper: SemVer | null = null
  let upperInclusive = false

  const raiseLower = (candidate: SemVer, inclusive: boolean): void => {
    if (!lower || candidate.compare(lower) > 0) {
      lower = candidate
      lowerInclusive = inclusive
    } else if (candidate.compare(lower) === 0) {
      lowerInclusive = lowerInclusive && inclusive
    }
  }
  const lowerUpper = (candidate: SemVer, inclusive: boolean): void => {
    if (!upper || candidate.compare(upper) < 0) {
      upper = candidate
      upperInclusive = inclusive
    } else if (candidate.compare(upper) === 0) {
      upperInclusive = upperInclusive && inclusive
    }
  }

  for (const comparator of set) {
    if (comparator.semver === ANY) continue
    const bound = comparator.semver
    switch (comparator.operator) {
      case ">=":
        raiseLower(bound, true)
        break
      case ">":
        raiseLower(bound, false)
        break
      case "<=":
        lowerUpper(bound, true)
        break
      case "<":
        lowerUpper(bound, false)
        break
      default:
        raiseLower(bound, true)
        lowerUpper(bound, true)
        break
    }
  }
  return { lower, lowerInclusive, upper, upperInclusive }
}

function setsIntersect(a: Comparator[], b: Comparator[]): boolean {
  const { lower, lowerInclusive, upper, upperInclusive } = setBounds([...a, ...b])
  if (lower && upper) {
    const order = lower.compare(upper)
    if (order > 0) return false
    if (order === 0 && !(lowerInclusive && upperInclusive)) return false
  }
  const base = lower ?? new SemVer("0.0.0")
  const candidates = [
    new SemVer(base.version),
    new SemVer(`${base.major}.${base.minor}.${base.patch}-0`),
  ]
  if (upper) candidates.push(new SemVer(upper.version))
  return candidates.some((candidate) => testSet(a, candidate, true) && testSet(b, candidate, true))
}

function isX(value: string | undefined): boolean {
  return value === undefined || value === "" || value === "x" || value === "X" || value === "*"
}

function xRangeToComparators(operator: string, majorRaw?: string, minorRaw?: string, patchRaw?: string): string[] {
  const major = isX(majorRaw) ? null : Number(majorRaw)
  const minor = major === null || isX(minorRaw) ? null : Number(minorRaw)
  const patch = minor === null || isX(patchRaw) ? null : Number(patchRaw)

  if (major === null) {
    return operator === "<" || operator === ">" ? ["<0.0.0-0"] : [""]
  }
  if (minor === null) {
    switch (operator) {
      case ">":
        return [`>=${major + 1}.0.0`]
      case ">=":
        return [`>=${major}.0.0`]
      case "<":
        return [`<${major}.0.0-0`]
      case "<=":
        return [`<${major + 1}.0.0-0`]
      default:
        return [`>=${major}.0.0`, `<${major + 1}.0.0-0`]
    }
  }
  if (patch === null) {
    switch (operator) {
      case ">":
        return [`>=${major}.${minor + 1}.0`]
      case ">=":
        return [`>=${major}.${minor}.0`]
      case "<":
        return [`<${major}.${minor}.0-0`]
      case "<=":
        return [`<${major}.${minor + 1}.0-0`]
      default:
        return [`>=${major}.${minor}.0`, `<${major}.${minor + 1}.0-0`]
    }
  }
  return [`${operator}${major}.${minor}.${patch}`]
}

function parseComparatorToken(token: string): string[] {
  const match = /^(<=|>=|<|>|=|~>|~|\^)?\s*(.*)$/.exec(token)
  if (!match) return []
  const operator = match[1] ?? ""
  const rest = match[2]!.trim()
  if (rest === "" || isX(rest)) return [""]

  const parts = /^v?(\d+|x|X|\*)(?:\.(\d+|x|X|\*))?(?:\.(\d+|x|X|\*))?(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/.exec(
    rest,
  )
  if (!parts) throw new TypeError(`invalid comparator: ${token}`)

  const [, majorRaw, minorRaw, patchRaw, prerelease, build] = parts
  const major = Number(majorRaw)
  const minor = isX(minorRaw) ? null : Number(minorRaw)
  const patch = isX(patchRaw) ? null : Number(patchRaw)
  const pre = prerelease ? `-${prerelease}` : ""
  const buildPart = build ? `+${build}` : ""

  if (operator === "~" || operator === "~>") {
    if (minor === null) return [`>=${major}.0.0${pre}`, `<${major + 1}.0.0-0`]
    if (patch === null) return [`>=${major}.${minor}.0${pre}`, `<${major}.${minor + 1}.0-0`]
    return [`>=${major}.${minor}.${patch}${pre}`, `<${major}.${minor + 1}.0-0`]
  }

  if (operator === "^") {
    if (minor === null) return [`>=${major}.0.0${pre}`, `<${major + 1}.0.0-0`]
    if (patch === null) {
      if (major === 0) return [`>=${major}.${minor}.0${pre}`, `<${major}.${minor + 1}.0-0`]
      return [`>=${major}.${minor}.0${pre}`, `<${major + 1}.0.0-0`]
    }
    let upper: string
    if (major > 0) upper = `<${major + 1}.0.0-0`
    else if (minor > 0) upper = `<${major}.${minor + 1}.0-0`
    else upper = `<${major}.${minor}.${patch + 1}-0`
    return [`>=${major}.${minor}.${patch}${pre}`, upper]
  }

  if (isX(majorRaw)) return [""]
  if (minor === null || patch === null) return xRangeToComparators(operator, majorRaw, minorRaw, patchRaw)
  return [`${operator}${major}.${minor}.${patch}${pre}${buildPart}`]
}

function parseHyphenRange(part: string): string {
  const match = /^(\S+)\s+-\s+(\S+)$/.exec(part)
  if (!match) return part
  const fromParts = /^v?(\d+|x|X|\*)(?:\.(\d+|x|X|\*))?(?:\.(\d+|x|X|\*))?(?:-([0-9A-Za-z.-]+))?/.exec(match[1]!)
  const toParts = /^v?(\d+|x|X|\*)(?:\.(\d+|x|X|\*))?(?:\.(\d+|x|X|\*))?(?:-([0-9A-Za-z.-]+))?/.exec(match[2]!)
  if (!fromParts || !toParts) return part

  const fromMajor = isX(fromParts[1]) ? null : Number(fromParts[1])
  const fromMinor = fromMajor === null || isX(fromParts[2]) ? null : Number(fromParts[2])
  const fromPatch = fromMinor === null || isX(fromParts[3]) ? null : Number(fromParts[3])
  const fromPre = fromParts[4] ? `-${fromParts[4]}` : ""

  const toMajor = isX(toParts[1]) ? null : Number(toParts[1])
  const toMinor = toMajor === null || isX(toParts[2]) ? null : Number(toParts[2])
  const toPatch = toMinor === null || isX(toParts[3]) ? null : Number(toParts[3])
  const toPre = toParts[4] ? `-${toParts[4]}` : ""

  const lower =
    fromMajor === null
      ? ""
      : fromMinor === null
        ? `>=${fromMajor}.0.0`
        : fromPatch === null
          ? `>=${fromMajor}.${fromMinor}.0`
          : `>=${fromMajor}.${fromMinor}.${fromPatch}${fromPre}`

  const upper =
    toMajor === null
      ? ""
      : toMinor === null
        ? `<${toMajor + 1}.0.0-0`
        : toPatch === null
          ? `<${toMajor}.${toMinor + 1}.0-0`
          : `<=${toMajor}.${toMinor}.${toPatch}${toPre}`

  return [lower, upper].filter(Boolean).join(" ")
}

/** Parses one `||`-free range segment into a comparator set. */
export function parseRange(range: string, options?: Options | boolean): Comparator[] {
  const opts = normalizeOptions(options)
  if (range.trim() === "" || range.trim() === "*") return [new Comparator("", opts)]
  const expanded = parseHyphenRange(range.trim()).replace(/(<=|>=|<|>|=|~>|~|\^)\s+/g, "$1")
  const tokens = expanded.split(/\s+/).filter(Boolean)
  const comparators: Comparator[] = []
  for (const token of tokens) {
    for (const piece of parseComparatorToken(token)) {
      const comparator = new Comparator(piece, opts)
      if (!comparators.some((existing) => existing.value === comparator.value && existing.operator === comparator.operator)) {
        comparators.push(comparator)
      }
    }
  }
  return comparators.length ? comparators : [new Comparator("", opts)]
}
