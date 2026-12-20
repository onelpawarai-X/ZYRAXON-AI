// Copyright (c) 2026 onelpawarai. All rights reserved.

export function hasMagic(pattern: string): boolean {
  return /[*?[\]{}]/.test(pattern)
}

/** Converts a glob to a RegExp supporting `**`, `*`, `?`, `[...]` and `{a,b}`. */
export function globToRegExp(pattern: string): RegExp {
  let source = ""
  let index = 0
  const normalized = pattern.replace(/\\/g, "/").replace(/^\.\//, "")
  while (index < normalized.length) {
    const char = normalized[index]!
    if (char === "*") {
      if (normalized[index + 1] === "*") {
        const slash = normalized[index + 2] === "/"
        source += slash ? "(?:.*/)?" : ".*"
        index += slash ? 3 : 2
        continue
      }
      source += "[^/]*"
      index += 1
      continue
    }
    if (char === "?") {
      source += "[^/]"
      index += 1
      continue
    }
    if (char === "[") {
      const end = normalized.indexOf("]", index)
      if (end === -1) {
        source += "\\["
        index += 1
        continue
      }
      source += `[${normalized.slice(index + 1, end).replace(/^!/, "^")}]`
      index = end + 1
      continue
    }
    if (char === "{") {
      const end = normalized.indexOf("}", index)
      if (end === -1) {
        source += "\\{"
        index += 1
        continue
      }
      const options = normalized
        .slice(index + 1, end)
        .split(",")
        .map((option) => globToRegExp(option).source.slice(1, -1))
      source += `(?:${options.join("|")})`
      index = end + 1
      continue
    }
    source += char.replace(/[.+^${}()|\\]/g, "\\$&")
    index += 1
  }
  return new RegExp(`^${source}$`)
}

export interface MatcherOptions {
  include?: readonly string[]
  exclude?: readonly string[]
}

export interface Matcher {
  matches(relativePath: string): boolean
}

/** Builds an include/exclude matcher over POSIX-style relative paths. */
export function createMatcher(options: MatcherOptions = {}): Matcher {
  const include = (options.include ?? ["**"]).map(globToRegExp)
  const exclude = (options.exclude ?? []).map(globToRegExp)
  return {
    matches(relativePath: string): boolean {
      const path = relativePath.replace(/\\/g, "/")
      if (exclude.some((pattern) => pattern.test(path))) return false
      return include.some((pattern) => pattern.test(path))
    },
  }
}

/** True when any parent directory of `path` satisfies the predicate. */
export function matchesParent(path: string, predicate: (candidate: string) => boolean): boolean {
  const parts = path.split("/")
  for (let index = 1; index < parts.length; index += 1) {
    if (predicate(parts.slice(0, index).join("/"))) return true
  }
  return false
}
