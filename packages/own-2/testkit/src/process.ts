// Copyright (c) 2027 onelpawarai. All rights reserved.

/** Filesystem, process and timing helpers shared by the own-2 suites. */
import { spawn } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** Absolute path to the runtime executing the suite (node or bun). */
export const runtimePath: string = process.execPath

export interface ProcessResult {
  code: number | null
  stdout: string
  stderr: string
}

export interface ProcessOptions {
  cwd?: string
  env?: Record<string, string | undefined>
  input?: string
  timeoutMs?: number
}

/** Runs a child process and collects its output. */
export function runProcess(command: string, args: string[] = [], options: ProcessOptions = {}): Promise<ProcessResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: { ...process.env, ...options.env } as NodeJS.ProcessEnv,
      stdio: ["pipe", "pipe", "pipe"],
    })
    let stdout = ""
    let stderr = ""
    child.stdout?.setEncoding("utf8")
    child.stderr?.setEncoding("utf8")
    child.stdout?.on("data", (chunk: string) => (stdout += chunk))
    child.stderr?.on("data", (chunk: string) => (stderr += chunk))
    child.once("error", reject)
    const timer =
      options.timeoutMs === undefined
        ? undefined
        : setTimeout(() => {
            child.kill("SIGKILL")
          }, options.timeoutMs)
    child.once("close", (code) => {
      if (timer) clearTimeout(timer)
      resolve({ code, stdout, stderr })
    })
    if (options.input !== undefined) child.stdin?.end(options.input)
    else child.stdin?.end()
  })
}

/** Temp directory removed by the returned disposer. */
export function makeTempDir(prefix = "own-2-"): { dir: string; remove: () => void } {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  return { dir, remove: () => rmSync(dir, { recursive: true, force: true }) }
}

export function writeFile(path: string, content: string): void {
  writeFileSync(path, content)
}

export function readFile(path: string): string {
  return readFileSync(path, "utf8")
}

/** Polls `predicate` until it returns truthy or the deadline passes. */
export async function waitFor<T>(
  predicate: () => T | undefined | false | Promise<T | undefined | false>,
  options: { timeoutMs?: number; intervalMs?: number; message?: string } = {},
): Promise<T> {
  const deadline = Date.now() + (options.timeoutMs ?? 5_000)
  for (;;) {
    const result = await predicate()
    if (result) return result as T
    if (Date.now() > deadline) throw new Error(options.message ?? "condition not met before timeout")
    await sleep(options.intervalMs ?? 10)
  }
}
