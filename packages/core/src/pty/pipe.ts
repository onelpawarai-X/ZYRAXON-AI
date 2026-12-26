// Copyright (c) 2026 onelpawarai. All rights reserved.

import { spawn as run } from "node:child_process"
import type { Opts, Proc } from "./pty"

/**
 * A terminal that works without a native PTY: the shell runs over plain pipes
 * and input is echoed back, so a missing or broken native module still leaves
 * the user with a usable terminal instead of a server error.
 */
export function spawn(file: string, args: string[], opts: Opts): Proc {
  const child = run(file, args, {
    cwd: opts.cwd,
    env: opts.env,
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  })
  const data = new Set<(chunk: string) => void>()
  const exit = new Set<(event: { exitCode: number; signal?: number | string }) => void>()
  const emit = (chunk: Buffer | string) => {
    const text = chunk.toString()
    for (const listener of data) listener(text)
  }
  child.stdout?.on("data", emit)
  child.stderr?.on("data", emit)
  child.on("error", (error) => emit(`\r\n[terminal] ${error.message}\r\n`))
  child.on("close", (code, signal) => {
    for (const listener of exit) listener({ exitCode: code ?? 0, signal: signal ?? undefined })
  })
  return {
    pid: child.pid ?? 0,
    onData(listener) {
      data.add(listener)
      return { dispose: () => void data.delete(listener) }
    },
    onExit(listener) {
      exit.add(listener)
      return { dispose: () => void exit.delete(listener) }
    },
    write(input) {
      // Pipes have no line discipline: echo what was typed and send complete lines.
      const text = input.replace(/\r/g, "\n")
      emit(input.replace(/\r/g, "\r\n").replace(/\x7f/g, "\b \b"))
      child.stdin?.write(text)
    },
    resize() {},
    kill() {
      child.kill()
    },
  }
}
