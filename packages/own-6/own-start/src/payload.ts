// Copyright (c) 2026 onelpawarai. All rights reserved.

/** JSON-safe payload serialization for hydration. */
export function serializePayload(data: unknown): string {
  return JSON.stringify(data ?? null)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

export const PAYLOAD_ELEMENT_ID = '__ZYRAXON_DATA__'

/** Script tag carrying the hydration payload. */
export function payloadScript(data: unknown, id = PAYLOAD_ELEMENT_ID): string {
  return `<script id="${id}" type="application/json">${serializePayload(data)}</script>`
}

/** Parse a payload from raw JSON or from an HTML document containing the script tag. */
export function parsePayload<T = unknown>(input: string, id = PAYLOAD_ELEMENT_ID): T | null {
  const trimmed = input.trim()
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      return JSON.parse(trimmed) as T
    } catch {
      return null
    }
  }
  const pattern = new RegExp(`<script[^>]*id="${id}"[^>]*>([\\s\\S]*?)</script>`)
  const match = pattern.exec(input)
  if (!match) return null
  try {
    return JSON.parse(match[1]!.trim()) as T
  } catch {
    return null
  }
}

export interface HydrationState<T = unknown> {
  data: T | null
  hydrated: boolean
}

/** Client-side hydration state holder. */
export function createHydrationState<T = unknown>(options?: {
  document?: { getElementById?: (id: string) => any } | null
}): HydrationState<T> {
  const doc = options?.document ?? (typeof document !== 'undefined' ? (document as any) : null)
  const element = doc?.getElementById?.(PAYLOAD_ELEMENT_ID) ?? null
  const text = element?.textContent ?? ''
  return { data: text ? parsePayload<T>(text) : null, hydrated: Boolean(element) }
}
