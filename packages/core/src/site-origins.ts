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
export const ALTERNATE_ORIGIN = "https://zyraxonaix.lovable.app"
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

/** An answer a caller can use: not a 5xx and not a notice page in place of JSON. */
function usable(response: Response): boolean {
  if (response.status >= 500) return false
  const type = response.headers.get("content-type") ?? ""
  return !(response.ok && type.includes("text/html"))
}

/**
 * Both hosts are asked at once; the first usable answer wins and the other
 * request is aborted.
 *
 * Both deployments serve the same source, so either can answer any call: a race
 * costs the faster host's latency instead of the slower one's, and one host being
 * down stops being a timeout. The loser is aborted the moment the winner answers,
 * so this is a race and not a broadcast.
 */
async function raceHosts(
  url: string,
  init: RequestInit,
  accept: (response: Response) => boolean,
): Promise<Response> {
  const hosts = originCandidates(url)
  if (hosts.length === 1) return fetch(hosts[0], init)

  const controllers = hosts.map(() => new AbortController())
  const caller = init.signal
  const abortAll = () => controllers.forEach((controller) => controller.abort())
  caller?.addEventListener("abort", abortAll, { once: true })

  const attempt = (index: number) =>
    fetch(hosts[index], { ...init, signal: controllers[index].signal }).then((response) => {
      if (!accept(response)) throw new Error(`${hosts[index]} answered ${response.status}`)
      return { response, index }
    })

  try {
    const winner = await Promise.any([attempt(0), attempt(1)])
    controllers.forEach((controller, index) => {
      if (index !== winner.index) controller.abort()
    })
    return winner.response
  } catch (error) {
    abortAll()
    const reasons = error instanceof AggregateError ? error.errors : [error]
    const detail = reasons.map((reason) => (reason instanceof Error ? reason.message : String(reason))).join("; ")
    throw new Error(`no host answered ${url}: ${detail}`)
  } finally {
    caller?.removeEventListener("abort", abortAll)
  }
}

/** A request against both hosts; the first answer that arrives is kept. */
export async function siteFetch(url: string, init: RequestInit = {}): Promise<Response> {
  return raceHosts(url, init, () => true)
}

/**
 * A read against both hosts; a 5xx or a notice page loses the race, so the answer
 * that is kept is one the caller can use.
 */
export async function siteRead(url: string, init: RequestInit = {}): Promise<Response> {
  return raceHosts(url, init, usable)
}

/**
 * A write against both hosts. Both attempts carry one `x-zyraxon-race` id, so a
 * server that receives both copies can recognise them as the same request; the
 * first answer that is not an error or a notice page is kept.
 */
export async function siteWrite(url: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers ?? {})
  if (!headers.has("x-zyraxon-race")) {
    headers.set("x-zyraxon-race", `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`)
  }
  return raceHosts(url, { ...init, headers }, usable)
}
