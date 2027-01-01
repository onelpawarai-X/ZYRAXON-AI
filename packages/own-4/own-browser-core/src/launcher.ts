// Copyright (c) 2027 onelpawarai. All rights reserved.

import { spawn, type ChildProcess } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { CdpClient } from "./cdp"
import { BrowserError } from "./errors"
import { Metrics } from "./metrics"
import { retry, sleep } from "./retry"
import { PipeTransport } from "./transport"

export type DebugTransport = "websocket" | "pipe"

export interface LaunchOptions {
  executablePath?: string
  headless?: boolean
  args?: string[]
  ignoreDefaultArgs?: string[]
  env?: Record<string, string | undefined>
  userDataDir?: string
  timeoutMs?: number
  proxy?: string
  downloadsPath?: string
  transport?: DebugTransport
  /** Chromium's OS sandbox. Off by default (matching Playwright) so containers and CI work. */
  chromiumSandbox?: boolean
  metrics?: Metrics
  viewport?: { width: number; height: number }
  onStderr?: (line: string) => void
}

export interface LaunchedBrowser {
  cdp: CdpClient
  /** Null for pipe transport, which never listens on a TCP port. */
  wsEndpoint: string | null
  process: ChildProcess
  userDataDir: string
  temporaryUserDataDir: boolean
  stderrLines: string[]
  pid: number | undefined
  close(): Promise<void>
}

const CHROMIUM_CANDIDATES: Record<string, string[]> = {
  linux: [
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/snap/bin/chromium",
    "/opt/google/chrome/chrome",
  ],
  darwin: [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  ],
  win32: [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  ],
}

export function findChromiumExecutable(env: Record<string, string | undefined> = process.env): string | undefined {
  for (const key of ["ZYRAXON_CHROMIUM_PATH", "CHROME_PATH", "CHROMIUM_PATH", "PLAYWRIGHT_CHROMIUM_EXECUTABLE"]) {
    const value = env[key]
    if (value && existsSync(value)) return value
  }
  for (const candidate of CHROMIUM_CANDIDATES[process.platform] ?? []) {
    if (existsSync(candidate)) return candidate
  }
  return undefined
}

export function chromiumArgs(options: LaunchOptions & { userDataDir: string }): string[] {
  const viewport = options.viewport ?? { width: 1280, height: 800 }
  const args = [
    "--allow-pre-commit-input",
    "--disable-background-networking",
    "--disable-background-timer-throttling",
    "--disable-backgrounding-occluded-windows",
    "--disable-breakpad",
    "--disable-client-side-phishing-detection",
    "--disable-component-extensions-with-background-pages",
    "--disable-component-update",
    "--disable-default-apps",
    "--disable-dev-shm-usage",
    "--disable-extensions",
    "--disable-features=Translate,BackForwardCache,AcceptCHFrame,MediaRouter,OptimizationHints,CalculateNativeWinOcclusion",
    "--disable-hang-monitor",
    "--disable-ipc-flooding-protection",
    "--disable-popup-blocking",
    "--disable-prompt-on-repost",
    "--disable-renderer-backgrounding",
    "--disable-search-engine-choice-screen",
    "--disable-sync",
    "--enable-automation",
    "--enable-features=NetworkServiceInProcess2",
    "--export-tagged-pdf",
    "--force-color-profile=srgb",
    "--metrics-recording-only",
    "--mute-audio",
    "--no-default-browser-check",
    "--no-first-run",
    "--password-store=basic",
    "--use-mock-keychain",
    "--hide-scrollbars",
    `--window-size=${viewport.width},${viewport.height}`,
    `--user-data-dir=${options.userDataDir}`,
  ]
  if (options.headless ?? true) args.push("--headless=new", "--disable-gpu")
  if (options.chromiumSandbox !== true) args.push("--no-sandbox", "--disable-setuid-sandbox")
  if (options.proxy) args.push(`--proxy-server=${options.proxy}`)
  if (options.downloadsPath) args.push("--download-directory=" + options.downloadsPath)
  if ((options.transport ?? "websocket") === "pipe") args.push("--remote-debugging-pipe")
  else args.push("--remote-debugging-port=0")
  if (options.ignoreDefaultArgs?.length) {
    const ignored = new Set(options.ignoreDefaultArgs)
    return [...args.filter((arg) => !ignored.has(arg)), ...(options.args ?? [])]
  }
  return [...args, ...(options.args ?? [])]
}

/**
 * Launches a Chromium-family browser and resolves once the DevTools endpoint
 * answers. Supports both the websocket and pipe transports, and guarantees the
 * process tree and temporary profile are torn down even on failed startup.
 */
export async function launchChromium(options: LaunchOptions = {}): Promise<LaunchedBrowser> {
  const executablePath = options.executablePath ?? findChromiumExecutable()
  if (!executablePath) {
    throw new BrowserError("no Chromium executable found; set ZYRAXON_CHROMIUM_PATH", { code: "launch" })
  }
  if (!existsSync(executablePath)) {
    throw new BrowserError(`Chromium executable not found at ${executablePath}`, { code: "launch", details: { executablePath } })
  }
  const transportKind = options.transport ?? "websocket"
  const temporaryUserDataDir = options.userDataDir === undefined
  const userDataDir = options.userDataDir ?? mkdtempSync(join(tmpdir(), "zyraxon-browser-"))
  const metrics = options.metrics ?? new Metrics()
  const args = chromiumArgs({ ...options, userDataDir, transport: transportKind })
  const stderrLines: string[] = []
  const timeoutMs = options.timeoutMs ?? 30_000

  const child = spawn(executablePath, args, {
    stdio: transportKind === "pipe" ? ["ignore", "pipe", "pipe", "pipe", "pipe"] : ["ignore", "pipe", "pipe"],
    env: { ...process.env, ...options.env } as NodeJS.ProcessEnv,
    detached: process.platform !== "win32",
  })

  const cleanupProfile = () => {
    if (!temporaryUserDataDir) return
    try {
      rmSync(userDataDir, { recursive: true, force: true, maxRetries: 3 })
    } catch {
      // profile cleanup is best effort; the OS reaps tmpdirs
    }
  }

  const killTree = () => {
    if (child.exitCode !== null || child.signalCode !== null) return
    try {
      if (process.platform !== "win32" && child.pid) process.kill(-child.pid, "SIGKILL")
      else child.kill("SIGKILL")
    } catch {
      try {
        child.kill("SIGKILL")
      } catch {
        // already gone
      }
    }
  }

  child.stderr?.setEncoding("utf8")
  child.stderr?.on("data", (chunk: string) => {
    for (const line of chunk.split(/\r?\n/)) {
      if (!line.trim()) continue
      stderrLines.push(line)
      if (stderrLines.length > 400) stderrLines.shift()
      options.onStderr?.(line)
    }
  })

  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => {
    child.once("exit", (code, signal) => resolve({ code, signal }))
  })

  let cdp: CdpClient
  let wsEndpoint: string | null = null

  try {
    if (transportKind === "pipe") {
      const write = child.stdio[3] as NodeJS.WritableStream & { write(chunk: string): boolean }
      const read = child.stdio[4] as NodeJS.ReadableStream
      const transport = new PipeTransport(write as never, read as never)
      cdp = new CdpClient(transport, { metrics })
      await retry(
        async () => {
          await cdp.version()
        },
        { attempts: Math.max(10, Math.floor(timeoutMs / 250)), baseDelayMs: 100, maxDelayMs: 500 },
      )
    } else {
      const endpoint = await waitForEndpoint(child, userDataDir, timeoutMs, () => stderrLines, exited)
      wsEndpoint = endpoint
      cdp = await CdpClient.connect(endpoint, { metrics, websocket: { connectTimeoutMs: 10_000, pingIntervalMs: 20_000 } })
      await cdp.version()
    }
  } catch (error) {
    killTree()
    await Promise.race([exited, sleep(2_000)])
    cleanupProfile()
    const tail = stderrLines.slice(-8).join("\n")
    throw BrowserError.from(error, "launch", `failed to launch ${executablePath}${tail ? `\n${tail}` : ""}`)
  }

  let closed = false
  const close = async () => {
    if (closed) return
    closed = true
    metrics.increment("browser.launch.closed")
    try {
      await Promise.race([cdp.send("Browser.close", {}, { timeoutMs: 3_000 }), sleep(1_500)])
    } catch {
      // browser may already be exiting
    }
    try {
      await cdp.close()
    } catch {
      // ignore
    }
    const result = await Promise.race([exited, sleep(5_000).then(() => null)])
    if (result === null) {
      killTree()
      await Promise.race([exited, sleep(2_000)])
    }
    cleanupProfile()
  }

  metrics.increment("browser.launch.ok")
  return {
    cdp,
    wsEndpoint,
    process: child,
    userDataDir,
    temporaryUserDataDir,
    stderrLines,
    pid: child.pid,
    close,
  }
}

async function waitForEndpoint(
  child: ChildProcess,
  userDataDir: string,
  timeoutMs: number,
  stderr: () => string[],
  exited: Promise<{ code: number | null; signal: NodeJS.Signals | null }>,
): Promise<string> {
  const portFile = join(userDataDir, "DevToolsActivePort")
  const deadline = Date.now() + timeoutMs
  const exitState: { info: { code: number | null; signal: NodeJS.Signals | null } | null } = { info: null }
  void exited.then((info) => {
    exitState.info = info
  })
  while (Date.now() < deadline) {
    const exitInfo = exitState.info
    if (exitInfo) {
      throw new BrowserError(`browser exited during startup (code=${exitInfo.code}, signal=${exitInfo.signal})`, {
        code: "launch",
        details: { stderr: stderr().slice(-10) },
      })
    }
    if (existsSync(portFile)) {
      const contents = readFileSync(portFile, "utf8").trim().split("\n")
      const port = Number(contents[0])
      const path = contents[1]?.trim()
      if (Number.isFinite(port) && port > 0 && path) return `ws://127.0.0.1:${port}${path}`
    }
    const line = stderr().findLast((entry) => entry.includes("DevTools listening on ws://"))
    if (line) {
      const match = /DevTools listening on (ws:\/\/\S+)/.exec(line)
      if (match) return match[1]!
    }
    await sleep(50)
  }
  throw new BrowserError(`browser did not expose a DevTools endpoint within ${timeoutMs}ms`, {
    code: "timeout",
    details: { stderr: stderr().slice(-10) },
  })
}
