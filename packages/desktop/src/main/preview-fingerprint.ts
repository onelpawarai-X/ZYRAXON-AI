// Copyright (c) 2026 onelpawarai. All rights reserved.

import { createHash } from "node:crypto"

/**
 * A short fingerprint of a local page: its HTML plus the scripts and stylesheets it
 * loads from the same server. The Preview panel polls it, and a change means the
 * agent (or the user) edited the project, so the panel reloads by itself.
 *
 * Only loopback addresses are fingerprinted. A site on the internet is never polled.
 */

const MAX_ASSETS = 16
const TIMEOUT_MS = 3000

type Fetcher = (url: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean; text(): Promise<string> }>

export function isLocalPreviewUrl(raw: string): boolean {
  try {
    const url = new URL(raw)
    if (url.protocol !== "http:" && url.protocol !== "https:") return false
    const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase()
    return (
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host === "0.0.0.0" ||
      host === "::1" ||
      /^127\.\d+\.\d+\.\d+$/.test(host)
    )
  } catch {
    return false
  }
}

function assetUrls(html: string, base: URL): string[] {
  const found = new Set<string>()
  const add = (value: string | undefined) => {
    if (!value) return
    try {
      const next = new URL(value, base)
      if (next.origin === base.origin) found.add(next.href)
    } catch {}
  }
  for (const match of html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi)) add(match[1])
  for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
    if (!/rel\s*=\s*["']?[^"'>]*stylesheet/i.test(match[0])) continue
    add(/href\s*=\s*["']([^"']+)["']/i.exec(match[0])?.[1])
  }
  return [...found].slice(0, MAX_ASSETS)
}

async function read(fetcher: Fetcher, url: string): Promise<string | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const response = await fetcher(url, { signal: controller.signal })
    if (!response.ok) return null
    return await response.text()
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/** Fingerprint of the page, or null when it is not local or the server does not answer. */
export async function previewFingerprint(
  raw: string,
  fetcher: Fetcher = fetch as unknown as Fetcher,
): Promise<string | null> {
  if (!isLocalPreviewUrl(raw)) return null
  const base = new URL(raw)
  const html = await read(fetcher, base.href)
  if (html === null) return null
  const hash = createHash("sha1").update(html)
  const assets = await Promise.all(assetUrls(html, base).map(async (url) => [url, await read(fetcher, url)] as const))
  for (const [url, body] of assets) hash.update(url).update(body ?? "")
  return hash.digest("hex")
}
