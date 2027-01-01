// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { createServer } from "node:http"
import {
  compareVersions,
  createReleaseWatcher,
  fetchLatestRelease,
  normalizeVersion,
  releaseDownloadUrl,
} from "../src/main/release-check"

// A real HTTP server stands in for GitHub: the behaviour under test is which
// answer the watcher acts on, so the release JSON is served over a live socket
// rather than stubbed in the module.
function serve(body: string, status = 200) {
  const server = createServer((_request, response) => {
    response.writeHead(status, { "content-type": "application/json" })
    response.end(body)
  })
  return new Promise<{ url: string; close: () => Promise<void> }>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address()
      if (typeof address !== "object" || !address) throw new Error("no port")
      resolve({
        url: `http://127.0.0.1:${address.port}/releases/latest`,
        close: () => new Promise<void>((done) => server.close(() => done())),
      })
    })
  })
}

const release = (tag: string) =>
  JSON.stringify({ tag_name: tag, html_url: `https://github.com/onelpawarai-X/ZYRAXON-AI/releases/tag/${tag}` })

describe("version comparison", () => {
  test("orders patch releases", () => {
    expect(compareVersions("20.10.5", "20.10.4")).toBe(1)
    expect(compareVersions("20.10.4", "20.10.5")).toBe(-1)
    expect(compareVersions("20.10.10", "20.10.9")).toBe(1)
    expect(compareVersions("20.11.0", "20.10.10")).toBe(1)
    expect(compareVersions("20.10.5", "20.10.5")).toBe(0)
  })

  test("ignores the tag prefix", () => {
    expect(normalizeVersion("v20.10.5")).toBe("20.10.5")
    expect(compareVersions("v20.10.5", "20.10.5")).toBe(0)
  })

  test("names the release's own download directory", () => {
    expect(releaseDownloadUrl("20.10.6")).toBe(
      "https://github.com/onelpawarai-X/ZYRAXON-AI/releases/download/v20.10.6",
    )
    expect(releaseDownloadUrl("v20.10.6")).toBe(
      "https://github.com/onelpawarai-X/ZYRAXON-AI/releases/download/v20.10.6",
    )
  })
})

describe("the release feed", () => {
  test("reads the newest tag from GitHub", async () => {
    const server = await serve(release("v20.10.6"))
    try {
      const latest = await fetchLatestRelease({ url: server.url })
      expect(latest.tag).toBe("v20.10.6")
      expect(latest.version).toBe("20.10.6")
    } finally {
      await server.close()
    }
  })

  test("reports an unreadable feed instead of guessing", async () => {
    const server = await serve("{}", 500)
    try {
      await expect(fetchLatestRelease({ url: server.url })).rejects.toThrow("GitHub answered 500")
    } finally {
      await server.close()
    }
  })
})

describe("the daily watcher", () => {
  const watcher = (url: string, currentVersion: string, state: { last?: number; updates: number }) =>
    createReleaseWatcher({
      currentVersion,
      url,
      lastCheck: () => state.last,
      recordCheck: (at) => {
        state.last = at
      },
      update: async (release) => {
        state.updates += 1
        state.versions.push(release.version)
      },
      now: () => (state.last ?? 0) + 1,
    })

  test("asks the updater for a newer release", async () => {
    const server = await serve(release("v20.10.6"))
    const state: { last?: number; updates: number; versions: string[] } = { updates: 0, versions: [] }
    try {
      await watcher(server.url, "20.10.4", state).run()
      expect(state.updates).toBe(1)
      expect(state.versions).toEqual(["20.10.6"])
      expect(state.last).toBeDefined()
    } finally {
      await server.close()
    }
  })

  test("leaves the updater alone when this build is the newest", async () => {
    const server = await serve(release("v20.10.5"))
    const state: { last?: number; updates: number; versions: string[] } = { updates: 0, versions: [] }
    try {
      await watcher(server.url, "20.10.5", state).run()
      expect(state.updates).toBe(0)
    } finally {
      await server.close()
    }
  })

  test("does not check twice inside the same day", async () => {
    const server = await serve(release("v20.10.6"))
    const state: { last?: number; updates: number; versions: string[] } = { updates: 0, versions: [] }
    try {
      const daily = watcher(server.url, "20.10.4", state)
      await daily.run()
      await daily.run()
      expect(state.updates).toBe(1)
      await daily.run({ force: true })
      expect(state.updates).toBe(2)
    } finally {
      await server.close()
    }
  })

  test("keeps the timer going after a failed check", async () => {
    const server = await serve("{}", 503)
    const state: { last?: number; updates: number; versions: string[] } = { updates: 0, versions: [] }
    try {
      await watcher(server.url, "20.10.4", state).run()
      expect(state.updates).toBe(0)
      expect(state.last).toBeUndefined()
    } finally {
      await server.close()
    }
  })
})
