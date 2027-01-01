// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Exit and signal hooks: run cleanup when the process exits, receives a
 * termination signal, or (optionally) dies from an uncaught error.
 */

import { EventEmitter } from "node:events"
import { constants } from "node:os"

export type ExitCallback = (code: number | null, signal: NodeJS.Signals | null) => void

export interface OnExitOptions {
  /** Run this callback after all others (useful for flush/teardown ordering). */
  alwaysLast?: boolean
}

export interface LoadOptions {
  /** Also run cleanup on `uncaughtException`. Default false. */
  includeUncaught?: boolean
  /** Also run cleanup on `unhandledRejection`. Default false. */
  includeUnhandledRejection?: boolean
}

export const signals: NodeJS.Signals[] = ["SIGINT", "SIGTERM", "SIGHUP", "SIGQUIT"]

export const emitter = new EventEmitter()

interface Entry {
  callback: ExitCallback
  alwaysLast: boolean
}

let entries: Entry[] = []
let loadCount = 0
let installed = false
let options: LoadOptions = {}
const installedHandlers: Array<[string, (...args: unknown[]) => void]> = []
const signalNumbers = constants.signals as Record<string, number>

function invoke(code: number | null, signal: NodeJS.Signals | null): void {
  const ordered = [...entries.filter((entry) => !entry.alwaysLast), ...entries.filter((entry) => entry.alwaysLast)]
  for (const entry of ordered) {
    try {
      entry.callback(code, signal)
    } catch (error) {
      emitter.emit("error", error)
    }
  }
  emitter.emit("exit", code, signal)
  if (signal) emitter.emit("signal", signal, code)
}

function exitHandler(code: number | null): void {
  invoke(code, null)
}

function makeSignalHandler(signal: NodeJS.Signals): () => void {
  return () => {
    invoke(null, signal)
    const number = signalNumbers[signal]
    if (typeof number === "number") process.exitCode = 128 + number
    if (process.listenerCount(signal) <= 1) {
      uninstallHandler(signal)
      try {
        process.kill(process.pid, signal)
      } catch {
        process.exit(process.exitCode ?? 128 + (number ?? 0))
      }
    }
  }
}

function makeUncaughtHandler(): (error: unknown) => void {
  return (error: unknown) => {
    invoke(null, null)
    if (process.listenerCount("uncaughtException") <= 1) throw error
  }
}

function makeRejectionHandler(): (reason: unknown) => void {
  return (reason: unknown) => {
    invoke(null, null)
    if (process.listenerCount("unhandledRejection") <= 1) throw reason
  }
}

function installHandler(event: string, handler: (...args: unknown[]) => void): void {
  process.on(event, handler as never)
  installedHandlers.push([event, handler])
}

function uninstallHandler(event: string): void {
  const index = installedHandlers.findIndex(([name]) => name === event)
  if (index === -1) return
  const [, handler] = installedHandlers[index]!
  installedHandlers.splice(index, 1)
  process.removeListener(event, handler as never)
}

function install(): void {
  if (installed) return
  installed = true
  installHandler("exit", exitHandler as (...args: unknown[]) => void)
  for (const signal of signals) installHandler(signal, makeSignalHandler(signal))
  if (options.includeUncaught) installHandler("uncaughtException", makeUncaughtHandler())
  if (options.includeUnhandledRejection) installHandler("unhandledRejection", makeRejectionHandler())
}

function uninstall(): void {
  if (!installed) return
  installed = false
  for (const [event, handler] of [...installedHandlers]) {
    process.removeListener(event, handler as never)
  }
  installedHandlers.length = 0
}

/**
 * Registers an exit callback. Returns a function that unregisters it.
 * The first registration installs the process handlers.
 */
export function onExit(callback: ExitCallback, onExitOptions: OnExitOptions = {}): () => void {
  if (typeof callback !== "function") throw new TypeError("callback must be a function")
  const entry: Entry = { callback, alwaysLast: Boolean(onExitOptions.alwaysLast) }
  entries.push(entry)
  load()
  let removed = false
  return () => {
    if (removed) return
    removed = true
    entries = entries.filter((candidate) => candidate !== entry)
    unload()
  }
}

/** Installs the process handlers (reference counted). */
export function load(loadOptions: LoadOptions = {}): void {
  options = { ...options, ...loadOptions }
  loadCount++
  install()
}

/** Removes the process handlers once every registration is released. */
export function unload(): void {
  loadCount = Math.max(0, loadCount - 1)
  if (loadCount === 0) uninstall()
}

/** Current registration count (diagnostics). */
export function listenerCount(): number {
  return entries.length
}

/** Removes every callback and the process handlers. */
export function reset(): void {
  entries = []
  loadCount = 0
  options = {}
  emitter.removeAllListeners()
  uninstall()
}

export const signalExit = onExit

export default onExit
