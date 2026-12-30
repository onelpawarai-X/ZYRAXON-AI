// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import semver, {
  Comparator,
  Range,
  SEMVER_SPEC_VERSION,
  SemVer,
  clean,
  coerce,
  compare,
  compareBuild,
  diff,
  eq,
  gt,
  gte,
  gtr,
  inc,
  intersects,
  lt,
  lte,
  ltr,
  major,
  maxSatisfying,
  minSatisfying,
  minVersion,
  minor,
  neq,
  parse,
  parseRange,
  patch,
  prerelease,
  rcompare,
  satisfies,
  simplifyRange,
  sort,
  subset,
  valid,
  validRange,
} from "../src/index.ts"

describe("parsing", () => {
  test("valid versions", () => {
    expect(valid("1.2.3")).toBe("1.2.3")
    expect(valid("v1.2.3")).toBe("1.2.3")
    expect(valid("1.2.3-beta.1+build.5")).toBe("1.2.3-beta.1")
    expect(parse("1.2.3")?.prerelease).toEqual([])
    expect(parse("1.2.3-beta.1")?.prerelease).toEqual(["beta", 1])
  })

  test("invalid versions", () => {
    expect(valid("1.2")).toBeNull()
    expect(valid("1.2.3.4")).toBeNull()
    expect(valid("a.b.c")).toBeNull()
    expect(valid("")).toBeNull()
    expect(valid(null)).toBeNull()
    expect(valid(undefined)).toBeNull()
    expect(valid("1".repeat(300))).toBeNull()
  })

  test("loose mode", () => {
    expect(valid("1.2", { loose: true })).toBe("1.2.0")
    expect(valid("=v1.2.3", { loose: true })).toBe("1.2.3")
    expect(valid("01.02.03", { loose: true })).toBe("1.2.3")
  })

  test("clean", () => {
    expect(clean(" =v1.2.3 ")).toBe("1.2.3")
    expect(clean("nope")).toBeNull()
  })

  test("constructors throw on invalid input", () => {
    expect(() => new SemVer("bad")).toThrow(TypeError)
    expect(() => new SemVer(undefined as unknown as string)).toThrow(TypeError)
    expect(() => new Comparator(">=")).toThrow(TypeError)
  })
})

describe("comparison", () => {
  test("orders prereleases correctly", () => {
    expect(gt("1.0.0", "1.0.0-beta")).toBe(true)
    expect(lt("1.0.0-alpha", "1.0.0-alpha.1")).toBe(true)
    expect(lt("1.0.0-alpha.1", "1.0.0-alpha.beta")).toBe(true)
    expect(lt("1.0.0-beta.2", "1.0.0-beta.11")).toBe(true)
    expect(lt("1.0.0-rc.1", "1.0.0")).toBe(true)
  })

  test("build metadata is ignored by compare but not compareBuild", () => {
    expect(compare("1.0.0+a", "1.0.0+b")).toBe(0)
    expect(compareBuild("1.0.0+a", "1.0.0+b")).toBe(-1)
  })

  test("helpers", () => {
    expect(eq("1.0.0", "1.0.0")).toBe(true)
    expect(neq("1.0.0", "1.0.1")).toBe(true)
    expect(gte("1.0.1", "1.0.0")).toBe(true)
    expect(lte("1.0.0", "1.0.0")).toBe(true)
    expect(rcompare("1.0.0", "2.0.0")).toBe(1)
    expect(sort(["2.0.0", "1.0.0", "1.5.0"])).toEqual(["1.0.0", "1.5.0", "2.0.0"])
    expect(major("3.4.5")).toBe(3)
    expect(minor("3.4.5")).toBe(4)
    expect(patch("3.4.5")).toBe(5)
    expect(prerelease("1.0.0-rc.1")).toEqual(["rc", 1])
    expect(SEMVER_SPEC_VERSION).toBe("2.0.0")
  })
})

describe("increments", () => {
  test("release increments", () => {
    expect(inc("1.2.3", "major")).toBe("2.0.0")
    expect(inc("1.2.3", "minor")).toBe("1.3.0")
    expect(inc("1.2.3", "patch")).toBe("1.2.4")
    expect(inc("1.2.3-beta", "major")).toBe("2.0.0")
    expect(inc("1.2.3-beta", "patch")).toBe("1.2.3")
  })

  test("prerelease increments", () => {
    expect(inc("1.2.3", "prerelease")).toBe("1.2.4-0")
    expect(inc("1.2.3", "premajor", {}, "beta")).toBe("2.0.0-beta.0")
    expect(inc("1.2.3", "preminor", {}, "beta")).toBe("1.3.0-beta.0")
    expect(inc("1.2.3", "prepatch", {}, "beta")).toBe("1.2.4-beta.0")
    expect(inc("1.2.3-beta.0", "prerelease", {}, "beta")).toBe("1.2.3-beta.1")
    expect(inc("1.2.3-beta.0", "prerelease")).toBe("1.2.3-beta.1")
    expect(inc("bad", "major")).toBeNull()
  })

  test("diff", () => {
    expect(diff("1.2.3", "1.2.3")).toBeNull()
    expect(diff("1.2.3", "1.2.4")).toBe("patch")
    expect(diff("1.2.3", "1.3.0")).toBe("minor")
    expect(diff("1.2.3", "2.0.0")).toBe("major")
    expect(diff("1.2.3", "1.2.3-beta")).toBe("prerelease")
    expect(diff("1.2.3", "2.0.0-beta")).toBe("premajor")
  })
})

describe("ranges", () => {
  test("caret ranges", () => {
    expect(satisfies("1.2.3", "^1.0.0")).toBe(true)
    expect(satisfies("2.0.0", "^1.0.0")).toBe(false)
    expect(satisfies("0.2.5", "^0.2.3")).toBe(true)
    expect(satisfies("0.3.0", "^0.2.3")).toBe(false)
    expect(satisfies("0.0.3", "^0.0.3")).toBe(true)
    expect(satisfies("0.0.4", "^0.0.3")).toBe(false)
    expect(satisfies("1.9.9", "^1.2.x")).toBe(true)
    expect(satisfies("1.0.0", "^1.2.x")).toBe(false)
  })

  test("tilde ranges", () => {
    expect(satisfies("1.2.9", "~1.2.3")).toBe(true)
    expect(satisfies("1.3.0", "~1.2.3")).toBe(false)
    expect(satisfies("1.9.0", "~1")).toBe(true)
    expect(satisfies("2.0.0", "~1")).toBe(false)
  })

  test("x-ranges and wildcards", () => {
    expect(satisfies("1.2.9", "1.2.x")).toBe(true)
    expect(satisfies("1.3.0", "1.2.x")).toBe(false)
    expect(satisfies("1.9.9", "1.x")).toBe(true)
    expect(satisfies("2.0.0", "1.x")).toBe(false)
    expect(satisfies("0.0.1", "*")).toBe(true)
    expect(satisfies("5.0.0", "")).toBe(true)
  })

  test("hyphen ranges", () => {
    expect(satisfies("1.2.3", "1.2.3 - 2.3.4")).toBe(true)
    expect(satisfies("2.3.4", "1.2.3 - 2.3.4")).toBe(true)
    expect(satisfies("2.3.5", "1.2.3 - 2.3.4")).toBe(false)
    expect(satisfies("2.3.9", "1.2 - 2.3")).toBe(true)
    expect(satisfies("2.4.0", "1.2 - 2.3")).toBe(false)
  })

  test("comparator sets, unions and operators", () => {
    expect(satisfies("1.5.0", ">=1.2.0 <2.0.0")).toBe(true)
    expect(satisfies("2.0.0", ">=1.2.0 <2.0.0")).toBe(false)
    expect(satisfies("3.1.0", "^1.0.0 || >=3.0.0")).toBe(true)
    expect(satisfies("2.5.0", "^1.0.0 || >=3.0.0")).toBe(false)
    expect(satisfies("1.2.3", ">1.2.3")).toBe(false)
    expect(satisfies("1.2.4", ">1.2.3")).toBe(true)
  })

  test("prerelease handling", () => {
    expect(satisfies("1.0.0-beta", "^1.0.0")).toBe(false)
    expect(satisfies("1.0.0-beta", "^1.0.0-beta")).toBe(true)
    expect(satisfies("1.0.0-beta.2", ">=1.0.0-beta.1")).toBe(true)
    expect(satisfies("1.0.1-beta", ">=1.0.0-beta.1")).toBe(false)
    expect(satisfies("1.0.0-beta", "*")).toBe(false)
    expect(satisfies("1.0.0-beta", "*", { includePrerelease: true })).toBe(true)
  })

  test("invalid ranges and versions", () => {
    expect(satisfies("not-a-version", "^1.0.0")).toBe(false)
    expect(satisfies("1.0.0", "not-a-range")).toBe(false)
    expect(() => new Range("not-a-range")).toThrow(TypeError)
    expect(satisfies("1.5.0", ">= 1.2.0 < 2.0.0")).toBe(true)
    expect(validRange("^1.0.0")).toBe("^1.0.0")
    expect(validRange("nonsense range")).toBeNull()
    expect(validRange(null)).toBeNull()
  })

  test("Range and Comparator classes", () => {
    const range = new Range(">=1.0.0 <2.0.0")
    expect(range.test("1.5.0")).toBe(true)
    expect(range.test("2.0.0")).toBe(false)
    expect(range.format()).toBe(">=1.0.0 <2.0.0")
    expect(range.toString()).toBe(">=1.0.0 <2.0.0")
    expect(new Range("1.x").format()).toBe(">=1.0.0 <2.0.0-0")
    expect(new Comparator(">=1.2.3").test("1.2.4")).toBe(true)
    expect(new Comparator(">=1.2.3").test("1.2.2")).toBe(false)
    expect(new Comparator("").test("0.0.0")).toBe(true)
    expect(parseRange("^1.2.3").map((comparator) => comparator.value)).toEqual([">=1.2.3", "<2.0.0-0"])
  })

  test("min/max satisfying and minVersion", () => {
    const versions = ["1.0.0", "1.2.0", "1.9.0", "2.0.0", "2.1.0-beta"]
    expect(maxSatisfying(versions, "^1.0.0")).toBe("1.9.0")
    expect(minSatisfying(versions, "^1.0.0")).toBe("1.0.0")
    expect(maxSatisfying(versions, "^3.0.0")).toBeNull()
    expect(minVersion("^1.2.3")?.version).toBe("1.2.3")
    expect(minVersion(">1.2.3")?.version).toBe("1.2.4")
    expect(minVersion("1.2.x")?.version).toBe("1.2.0")
  })
})

describe("range algebra", () => {
  test("intersects", () => {
    expect(intersects("^1.0.0", "^1.5.0")).toBe(true)
    expect(intersects("^1.0.0", "^2.0.0")).toBe(false)
    expect(intersects(">=1.0.0 <2.0.0", ">=1.5.0 <3.0.0")).toBe(true)
    expect(intersects("1.0.0", "1.0.0")).toBe(true)
    expect(intersects("<1.0.0", ">1.0.0")).toBe(false)
  })

  test("subset", () => {
    expect(subset("^1.2.0", "^1.0.0")).toBe(true)
    expect(subset("^1.0.0", "^1.2.0")).toBe(false)
    expect(subset("1.2.3", "^1.0.0")).toBe(true)
    expect(subset(">=1.0.0 <2.0.0", ">=0.0.0")).toBe(true)
  })

  test("outside / gtr / ltr", () => {
    expect(gtr("3.0.0", "^1.0.0")).toBe(true)
    expect(gtr("1.5.0", "^1.0.0")).toBe(false)
    expect(ltr("0.5.0", "^1.0.0")).toBe(true)
    expect(ltr("1.5.0", "^1.0.0")).toBe(false)
  })

  test("coerce", () => {
    expect(coerce("v1.2.3")?.version).toBe("1.2.3")
    expect(coerce("release-2.3")?.version).toBe("2.3.0")
    expect(coerce("foo 1.2.3 bar 4.5.6")?.version).toBe("1.2.3")
    expect(coerce("foo 1.2.3 bar 4.5.6", { rtl: true })?.version).toBe("4.5.6")
    expect(coerce("nothing here")).toBeNull()
    expect(coerce(42)?.version).toBe("42.0.0")
  })

  test("simplifyRange", () => {
    const versions = ["1.0.0", "1.1.0", "1.2.0", "2.0.0"]
    expect(simplifyRange(versions, ">=1.0.0 <1.3.0")).toBe(">=1.0.0 <=1.2.0")
    expect(simplifyRange(versions, "*")).toBe("*")
    expect(simplifyRange(versions, ">5.0.0")).toBe("<0.0.0-0")
  })

  test("default export bundles the API", () => {
    expect(semver.satisfies("1.0.0", "^1.0.0")).toBe(true)
    expect(semver.Range).toBe(Range)
    expect(semver.SemVer).toBe(SemVer)
    expect(semver.RELEASE_TYPES).toContain("prerelease")
  })
})
