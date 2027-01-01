// Copyright (c) 2027 onelpawarai. All rights reserved.

/** RFC 3986 encoding, matching the AWS SigV4 canonicalisation rules. */
export function uriEncode(value: string, encodeSlash = true): string {
  let out = ""
  for (const byte of new TextEncoder().encode(value)) {
    const char = String.fromCharCode(byte)
    if (
      (byte >= 0x41 && byte <= 0x5a) ||
      (byte >= 0x61 && byte <= 0x7a) ||
      (byte >= 0x30 && byte <= 0x39) ||
      char === "-" ||
      char === "_" ||
      char === "." ||
      char === "~" ||
      (char === "/" && !encodeSlash)
    ) {
      out += char
    } else {
      out += `%${byte.toString(16).toUpperCase().padStart(2, "0")}`
    }
  }
  return out
}

/** Encodes a path, preserving already-normalised segments and separators. */
export function canonicalPath(pathname: string, singleEncode = true): string {
  if (!pathname || pathname === "/") return "/"
  const segments = pathname.split("/")
  const encoded = segments.map((segment, index) => {
    if (index === 0 && segment === "") return ""
    return singleEncode ? uriEncode(decodeURIComponentSafe(segment)) : uriEncode(segment)
  })
  return encoded.join("/")
}

function decodeURIComponentSafe(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

export interface QueryPair {
  key: string
  value: string
}

export function parseQuery(search: string): QueryPair[] {
  const raw = search.startsWith("?") ? search.slice(1) : search
  if (!raw) return []
  const pairs: QueryPair[] = []
  for (const part of raw.split("&")) {
    if (part === "") continue
    const index = part.indexOf("=")
    const key = index === -1 ? part : part.slice(0, index)
    const value = index === -1 ? "" : part.slice(index + 1)
    pairs.push({ key: decodeURIComponentSafe(key.replace(/\+/g, " ")), value: decodeURIComponentSafe(value.replace(/\+/g, " ")) })
  }
  return pairs
}

export function canonicalQuery(pairs: QueryPair[]): string {
  return pairs
    .map(({ key, value }) => ({ key: uriEncode(key), value: uriEncode(value) }))
    .sort((a, b) => (a.key === b.key ? (a.value < b.value ? -1 : a.value > b.value ? 1 : 0) : a.key < b.key ? -1 : 1))
    .map(({ key, value }) => `${key}=${value}`)
    .join("&")
}

export function canonicalHeaders(headers: Record<string, string>): { canonical: string; signedHeaders: string } {
  const entries = Object.entries(headers)
    .map(([name, value]) => [name.toLowerCase().trim(), String(value).trim().replace(/\s+/g, " ")] as const)
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  return {
    canonical: entries.map(([name, value]) => `${name}:${value}\n`).join(""),
    signedHeaders: entries.map(([name]) => name).join(";"),
  }
}

export function amzDate(date: Date): { long: string; short: string } {
  const long = date.toISOString().replace(/[:-]|\.\d{3}/g, "")
  return { long, short: long.slice(0, 8) }
}
