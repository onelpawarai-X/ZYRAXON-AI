// Copyright (c) 2026 onelpawarai. All rights reserved.

import { existsSync, readdirSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { BrowserError, findChromiumExecutable } from "@zyraxon-ai/own-browser-core"

export type EngineName = "chromium" | "firefox" | "webkit"

export interface EngineLayout {
  name: EngineName
  /** Directory prefix used by the browser cache (`chromium-1148`). */
  directoryPrefixes: string[]
  /** Executable path inside a revision directory, per platform. */
  executables: Record<string, string[]>
  /** CDP is only implemented by Chromium-family engines. */
  protocol: "cdp" | "bidi"
}

export const ENGINE_LAYOUTS: Record<EngineName, EngineLayout> = {
  chromium: {
    name: "chromium",
    directoryPrefixes: ["chromium", "chromium_headless_shell"],
    executables: {
      linux: ["chrome-linux/chrome", "chrome-linux64/chrome", "chrome-headless-shell-linux64/chrome-headless-shell"],
      darwin: [
        "chrome-mac/Chromium.app/Contents/MacOS/Chromium",
        "chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium",
        "chrome-headless-shell-mac-arm64/chrome-headless-shell",
      ],
      win32: ["chrome-win/chrome.exe", "chrome-win64/chrome.exe"],
    },
    protocol: "cdp",
  },
  firefox: {
    name: "firefox",
    directoryPrefixes: ["firefox"],
    executables: {
      linux: ["firefox/firefox"],
      darwin: ["firefox/Nightly.app/Contents/MacOS/firefox"],
      win32: ["firefox/firefox.exe"],
    },
    protocol: "bidi",
  },
  webkit: {
    name: "webkit",
    directoryPrefixes: ["webkit"],
    executables: {
      linux: ["pw_run.sh", "minibrowser-gtk/MiniBrowser"],
      darwin: ["pw_run.sh", "MiniBrowser.app/Contents/MacOS/MiniBrowser"],
      win32: ["pw_run.sh", "MiniBrowser.exe"],
    },
    protocol: "bidi",
  },
}

export interface InstalledBrowser {
  engine: EngineName
  revision: number
  directory: string
  executable: string
}

const CHANNEL_PATHS: Record<string, Record<string, string[]>> = {
  chrome: {
    linux: ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/opt/google/chrome/chrome"],
    darwin: ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"],
    win32: ["C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe"],
  },
  "chrome-beta": {
    linux: ["/usr/bin/google-chrome-beta"],
    darwin: ["/Applications/Google Chrome Beta.app/Contents/MacOS/Google Chrome Beta"],
    win32: ["C:\\Program Files\\Google\\Chrome Beta\\Application\\chrome.exe"],
  },
  "chrome-dev": {
    linux: ["/usr/bin/google-chrome-unstable"],
    darwin: ["/Applications/Google Chrome Dev.app/Contents/MacOS/Google Chrome Dev"],
    win32: ["C:\\Program Files\\Google\\Chrome Dev\\Application\\chrome.exe"],
  },
  "chrome-canary": {
    linux: ["/usr/bin/google-chrome-canary"],
    darwin: ["/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary"],
    win32: ["C:\\Users\\Public\\AppData\\Local\\Google\\Chrome SxS\\Application\\chrome.exe"],
  },
  msedge: {
    linux: ["/usr/bin/microsoft-edge", "/usr/bin/microsoft-edge-stable"],
    darwin: ["/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"],
    win32: ["C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"],
  },
  chromium: {
    linux: ["/usr/bin/chromium", "/usr/bin/chromium-browser"],
    darwin: ["/Applications/Chromium.app/Contents/MacOS/Chromium"],
    win32: [],
  },
}

export function browsersPath(env: Record<string, string | undefined> = process.env): string {
  const override = env.PLAYWRIGHT_BROWSERS_PATH
  if (override && override !== "0") return override
  if (process.platform === "darwin") return join(homedir(), "Library", "Caches", "ms-playwright")
  if (process.platform === "win32") return join(env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "ms-playwright")
  return join(env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), "ms-playwright")
}

/** Scans the browser cache for installed revisions, newest first. */
export function installedBrowsers(options: { path?: string; env?: Record<string, string | undefined> } = {}): InstalledBrowser[] {
  const root = options.path ?? browsersPath(options.env)
  if (!existsSync(root)) return []
  const found: InstalledBrowser[] = []
  for (const entry of readdirSync(root)) {
    for (const engine of Object.values(ENGINE_LAYOUTS)) {
      for (const prefix of engine.directoryPrefixes) {
        const match = new RegExp(`^${prefix}-(\\d+)$`).exec(entry)
        if (!match) continue
        const revision = Number(match[1])
        const directory = join(root, entry)
        const candidates = engine.executables[process.platform] ?? []
        const executable = candidates.map((relative) => join(directory, relative)).find((candidate) => existsSync(candidate))
        if (executable) found.push({ engine: engine.name, revision, directory, executable })
      }
    }
  }
  return found.sort((a, b) => b.revision - a.revision)
}

export function channelExecutable(channel: string): string | undefined {
  const paths = CHANNEL_PATHS[channel]
  if (!paths) throw new BrowserError(`unknown browser channel "${channel}"`, { code: "launch", details: { channel } })
  return (paths[process.platform] ?? []).find((candidate) => existsSync(candidate))
}

export interface ResolveExecutableOptions {
  channel?: string
  executablePath?: string
  revision?: number
  env?: Record<string, string | undefined>
  browsersDir?: string
}

/** Resolves an executable: explicit path, channel, cache revision, then system install. */
export function resolveExecutable(engine: EngineName, options: ResolveExecutableOptions = {}): string | undefined {
  if (options.executablePath) return existsSync(options.executablePath) ? options.executablePath : undefined
  if (options.channel) return channelExecutable(options.channel)
  const installed = installedBrowsers({ path: options.browsersDir, env: options.env }).filter((entry) => entry.engine === engine)
  if (options.revision !== undefined) {
    const exact = installed.find((entry) => entry.revision === options.revision)
    if (exact) return exact.executable
  }
  if (installed[0]) return installed[0].executable
  if (engine === "chromium") return findChromiumExecutable(options.env ?? process.env)
  return undefined
}

export function requireExecutable(engine: EngineName, options: ResolveExecutableOptions = {}): string {
  const executable = resolveExecutable(engine, options)
  if (!executable) {
    throw new BrowserError(
      `no ${engine} executable found. Install one, set ZYRAXON_CHROMIUM_PATH, or pass executablePath/channel. Searched ${browsersPath(options.env)} and system locations.`,
      { code: "launch", details: { engine, channel: options.channel } },
    )
  }
  return executable
}
