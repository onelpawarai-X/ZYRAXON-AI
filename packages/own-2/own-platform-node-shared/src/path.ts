// Copyright (c) 2027 onelpawarai. All rights reserved.

/** POSIX path helpers so platform layers never depend on the host path module. */

export const sep = "/"

export function normalize(input: string): string {
  if (input === "") return "."
  const absolute = input.startsWith("/")
  const parts: string[] = []
  for (const segment of input.split("/")) {
    if (segment === "" || segment === ".") continue
    if (segment === "..") {
      if (parts.length > 0 && parts[parts.length - 1] !== "..") parts.pop()
      else if (!absolute) parts.push("..")
      continue
    }
    parts.push(segment)
  }
  const joined = parts.join("/")
  if (absolute) return `/${joined}`
  return joined === "" ? "." : joined
}

export function isAbsolute(input: string): boolean {
  return input.startsWith("/")
}

export function join(...segments: string[]): string {
  return normalize(segments.filter((segment) => segment !== "").join("/"))
}

export function resolve(...segments: string[]): string {
  let resolved = ""
  for (const segment of segments) {
    if (segment === "") continue
    resolved = isAbsolute(segment) ? segment : `${resolved}/${segment}`
  }
  return normalize(resolved.startsWith("/") ? resolved : `/${resolved}`)
}

export function dirname(input: string): string {
  const normalized = normalize(input)
  const index = normalized.lastIndexOf("/")
  if (index === -1) return "."
  if (index === 0) return "/"
  return normalized.slice(0, index)
}

export function basename(input: string, suffix?: string): string {
  const normalized = normalize(input)
  const name = normalized.slice(normalized.lastIndexOf("/") + 1)
  if (suffix && name.endsWith(suffix)) return name.slice(0, -suffix.length)
  return name
}

export function extname(input: string): string {
  const name = basename(input)
  const index = name.lastIndexOf(".")
  if (index <= 0) return ""
  return name.slice(index)
}

export function relative(from: string, to: string): string {
  const fromParts = resolve(from).split("/").filter(Boolean)
  const toParts = resolve(to).split("/").filter(Boolean)
  let shared = 0
  while (shared < fromParts.length && shared < toParts.length && fromParts[shared] === toParts[shared]) shared++
  const up = fromParts.length - shared
  return [...Array.from({ length: up }, () => ".."), ...toParts.slice(shared)].join("/") || "."
}

export function parse(input: string): { root: string; dir: string; base: string; ext: string; name: string } {
  const base = basename(input)
  const ext = extname(base)
  return {
    root: isAbsolute(input) ? "/" : "",
    dir: dirname(input),
    base,
    ext,
    name: ext ? base.slice(0, -ext.length) : base,
  }
}

export function toPosix(input: string): string {
  return input.replaceAll("\\", "/")
}

export const path = { sep, normalize, isAbsolute, join, resolve, dirname, basename, extname, relative, parse, toPosix }
