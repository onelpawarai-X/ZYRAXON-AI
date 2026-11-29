// ZYRAXON wildcard pattern matching utility
// Copyright (c) 2026 onelpawarai. All rights reserved.

export * as Wildcard from "./wildcard"

/** Windows always matches without case; ignoreCase extends that to other callers. */
export function match(input: string, pattern: string, ignoreCase = false): boolean {
  const normalized = input.replaceAll("\\", "/")
  let escaped = pattern
    .replaceAll("\\", "/")
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*")
    .replace(/\?/g, ".")

  if (escaped.endsWith(" .*")) escaped = escaped.slice(0, -3) + "( .*)?"

  const flags = process.platform === "win32" || ignoreCase ? "si" : "s"
  return new RegExp("^" + escaped + "$", flags).test(normalized)
}

export function isWildcard(pattern: string): boolean {
  return pattern.includes("*") || pattern.includes("?")
}