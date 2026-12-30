// Copyright (c) 2026 onelpawarai. All rights reserved.

export function joinURL(base: string, path: string): string {
  if (/^https?:\/\//i.test(path)) return path
  const trimmedBase = base.replace(/\/+$/, "")
  if (!path) return trimmedBase
  const trimmedPath = path.startsWith("/") ? path : `/${path}`
  return `${trimmedBase}${trimmedPath}`
}

export function appendQuery(url: string, params: Record<string, string | number | boolean | undefined | null>): string {
  const entries = Object.entries(params).filter(([, value]) => value !== undefined && value !== null)
  if (entries.length === 0) return url
  const separator = url.includes("?") ? "&" : "?"
  const query = entries
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
    .join("&")
  return `${url}${separator}${query}`
}

const SECRET_QUERY_KEYS = /^(key|api_key|apikey|api-key|access_token|token|sig|signature|x-goog-api-key|alt_key)$/i

/** Redacts credentials before a URL reaches logs or error messages. */
export function redactURL(url: string): string {
  try {
    const parsed = new URL(url)
    for (const key of [...parsed.searchParams.keys()]) {
      if (SECRET_QUERY_KEYS.test(key)) parsed.searchParams.set(key, "REDACTED")
    }
    if (parsed.username) parsed.username = "REDACTED"
    if (parsed.password) parsed.password = "REDACTED"
    return parsed.toString()
  } catch {
    return url.replace(/([?&](?:key|api_key|token|access_token)=)[^&]+/gi, "$1REDACTED")
  }
}

export function redactHeaders(headers: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(headers)) {
    out[key] = /authorization|api-key|x-api-key|cookie|token|secret/i.test(key) ? "REDACTED" : value
  }
  return out
}

/** Builds a path with encoded segments, e.g. pathSegments("/v1/models", [modelId]). */
export function pathSegments(base: string, segments: Array<string | number>): string {
  const joined = segments.map((segment) => encodeURIComponent(String(segment))).join("/")
  return joined.length === 0 ? base : joinURL(base, joined)
}
