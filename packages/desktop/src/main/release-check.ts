// Copyright (c) 2027 onelpawarai. All rights reserved.

/** The official release feed, read straight from GitHub.
 *
 *  electron-updater knows how to download a release, but it answers "no update"
 *  without an error when its own metadata cannot be read, so an installed app
 *  looked like it was already current. Asking GitHub for `releases/latest`
 *  first separates the two cases: the release feed says which version exists,
 *  and the updater is only asked to fetch it once GitHub has confirmed it is
 *  newer than the running build. */

export const RELEASE_REPOSITORY = "onelpawarai-X/ZYRAXON-AI"
export const RELEASE_LATEST_URL = `https://api.github.com/repos/${RELEASE_REPOSITORY}/releases/latest`

/** One day, the interval the daily check runs on. */
export const DAILY_CHECK_MS = 24 * 60 * 60 * 1000

export type ReleaseInfo = {
  tag: string
  version: string
  url: string
}

/** The directory a release's own `latest.yml` and assets live in. */
export function releaseDownloadUrl(version: string) {
  return `https://github.com/${RELEASE_REPOSITORY}/releases/download/v${normalizeVersion(version)}`
}

export function normalizeVersion(version: string) {
  return version.trim().replace(/^v/i, "")
}

/** Semver ordering on `20.10.5` style versions, ignoring any pre-release tail. */
export function compareVersions(left: string, right: string) {
  const parse = (version: string) =>
    normalizeVersion(version)
      .split(/[.+-]/)
      .map((part) => Number.parseInt(part, 10) || 0)
  const a = parse(left)
  const b = parse(right)
  for (let index = 0; index < Math.max(a.length, b.length); index++) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0)
    if (difference !== 0) return difference > 0 ? 1 : -1
  }
  return 0
}

export async function fetchLatestRelease(input: { url?: string; fetch?: typeof fetch } = {}): Promise<ReleaseInfo> {
  const request = input.fetch ?? fetch
  const response = await request(input.url ?? RELEASE_LATEST_URL, {
    headers: {
      accept: "application/vnd.github+json",
      "user-agent": "ZYRAXON-AI-updater",
    },
  })
  if (!response.ok) throw new Error(`GitHub answered ${response.status} for ${input.url ?? RELEASE_LATEST_URL}`)
  const body = (await response.json()) as { tag_name?: unknown; html_url?: unknown }
  if (typeof body.tag_name !== "string" || body.tag_name.trim() === "")
    throw new Error("the latest release carries no tag")
  return {
    tag: body.tag_name,
    version: normalizeVersion(body.tag_name),
    url: typeof body.html_url === "string" ? body.html_url : "",
  }
}

/** Runs the daily check: GitHub says which release exists, then the updater is
 *  asked to download it. The last check is persisted so a restart does not
 *  check again inside the same day. */
export function createReleaseWatcher(input: {
  currentVersion: string
  url?: string
  fetch?: typeof fetch
  lastCheck: () => number | undefined
  recordCheck: (at: number) => void
  update: (release: ReleaseInfo) => Promise<unknown>
  log?: (message: string, data?: object) => void
  now?: () => number
  intervalMs?: number
}) {
  const now = input.now ?? Date.now
  const interval = input.intervalMs ?? DAILY_CHECK_MS
  let pending: Promise<void> | undefined

  const run = (options: { force?: boolean } = {}) => {
    if (pending) return pending
    const at = now()
    const last = input.lastCheck()
    if (!options.force && last !== undefined && at - last < interval) return Promise.resolve()
    pending = (async () => {
      try {
        const release = await fetchLatestRelease({ url: input.url, fetch: input.fetch })
        input.recordCheck(at)
        if (compareVersions(release.version, input.currentVersion) <= 0) {
          input.log?.("release check: this build is the newest", {
            currentVersion: input.currentVersion,
            newest: release.version,
          })
          return
        }
        input.log?.("release check: a newer release exists, starting the update", {
          currentVersion: input.currentVersion,
          newest: release.version,
          release: release.url,
        })
        await input.update(release)
      } catch (error) {
        input.log?.("release check failed", { message: error instanceof Error ? error.message : String(error) })
      }
    })().finally(() => {
      pending = undefined
    })
    return pending
  }

  return { run }
}

export type ReleaseWatcher = ReturnType<typeof createReleaseWatcher>
