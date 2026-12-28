// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * The two hosts the ZYRAXON site answers on.
 *
 * `PRIMARY_ORIGIN` is the original site: every address in this app is written
 * against it, so it is the address that works the moment it is serving again.
 * `ALTERNATE_ORIGIN` is the second deployment of the same source, and it is what
 * answers while the first one is unavailable — a saved setting, a bookmark or an
 * install pointed at either host keeps working.
 *
 * No imports on purpose: the CLI, the desktop app and the tests all read it.
 */

export const PRIMARY_ORIGIN = "https://zyraxonaix.lovable.app"
export const ALTERNATE_ORIGIN = "https://zyraxonai.lovable.app"
export const SITE_ORIGINS: readonly string[] = [PRIMARY_ORIGIN, ALTERNATE_ORIGIN]

/** The same URL on the other host, or null when it is not one of ours. */
export function alternateOriginUrl(url: string): string | null {
  for (const origin of SITE_ORIGINS) {
    if (url === origin) return origin === PRIMARY_ORIGIN ? ALTERNATE_ORIGIN : PRIMARY_ORIGIN
    if (url.startsWith(`${origin}/`)) {
      const other = origin === PRIMARY_ORIGIN ? ALTERNATE_ORIGIN : PRIMARY_ORIGIN
      return `${other}${url.slice(origin.length)}`
    }
  }
  return null
}

/** Every host a request should be tried against, in order. */
export function originCandidates(url: string): string[] {
  const other = alternateOriginUrl(url)
  return other ? [url, other] : [url]
}

/** A request that moves to the other host when ours cannot be reached.
 *
 *  Only a connection failure is retried, never an HTTP answer: a write may already
 *  have landed, and repeating it on another host could send the same message
 *  twice. Use [siteRead] when the call is a read, which can safely be repeated
 *  after a 5xx or an HTML notice standing in for a retired deployment.
 */
export async function siteFetch(url: string, init: RequestInit = {}): Promise<Response> {
  let lastError: unknown = null
  for (const candidate of originCandidates(url)) {
    try {
      return await fetch(candidate, init)
    } catch (error) {
      lastError = error
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`no host answered ${url}`)
}

/** A write that moves to the other host only when the answer proves it did not land.
 *
 *  A 5xx, a connection failure or an HTML page in place of JSON all mean the
 *  request never reached the API — a retired deployment answers its own notice
 *  page with 200. A JSON answer, of any status, is the API speaking and is
 *  returned as-is, so a message is never sent twice. */
export async function siteWrite(url: string, init: RequestInit = {}): Promise<Response> {
  let lastError: unknown = null
  let htmlReply: Response | null = null
  for (const candidate of originCandidates(url)) {
    try {
      const response = await fetch(candidate, init)
      if (response.status >= 500) {
        lastError = new Error(`${candidate} answered ${response.status}`)
        continue
      }
      const type = response.headers.get("content-type") ?? ""
      if (response.ok && type.includes("text/html")) {
        htmlReply = response
        lastError = new Error(`${candidate} answered a page, not data`)
        continue
      }
      return response
    } catch (error) {
      lastError = error
    }
  }
  if (htmlReply) return htmlReply
  throw lastError instanceof Error ? lastError : new Error(`no host answered ${url}`)
}

/** A read that also moves to the other host on a 5xx or a non-JSON reply. */
export async function siteRead(url: string, init: RequestInit = {}): Promise<Response> {
  let lastError: unknown = null
  for (const candidate of originCandidates(url)) {
    try {
      const response = await fetch(candidate, init)
      if (response.status >= 500) {
        lastError = new Error(`${candidate} answered ${response.status}`)
        continue
      }
      return response
    } catch (error) {
      lastError = error
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`no host answered ${url}`)
}
