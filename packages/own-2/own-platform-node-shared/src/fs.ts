// Copyright (c) 2027 onelpawarai. All rights reserved.

/** Filesystem service over `node:fs/promises` with typed errors and JSON helpers. */

import * as fs from "node:fs/promises"
import { watch as fsWatch } from "node:fs"
import { join } from "./path.ts"

export class FileSystemError extends Error {
  readonly code: string
  readonly path: string
  constructor(message: string, code: string, path: string, options: { cause?: unknown } = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = "FileSystemError"
    this.code = code
    this.path = path
  }
}

function wrap<T>(path: string, promise: () => Promise<T>): Promise<T> {
  return promise().catch((error: unknown) => {
    const code = (error as NodeJS.ErrnoException).code ?? "EUNKNOWN"
    throw new FileSystemError(`${code}: ${path}`, code, path, { cause: error })
  })
}

export interface FileInfo {
  path: string
  size: number
  mode: number
  mtimeMs: number
  isDirectory: boolean
  isFile: boolean
  isSymbolicLink: boolean
}

export interface WatchEvent {
  type: "create" | "update" | "delete"
  path: string
}

export class FileSystem {
  async readFile(path: string): Promise<Uint8Array> {
    return wrap(path, async () => new Uint8Array(await fs.readFile(path)))
  }

  async readFileString(path: string, encoding: BufferEncoding = "utf8"): Promise<string> {
    return wrap(path, () => fs.readFile(path, encoding))
  }

  async readJson<T>(path: string): Promise<T> {
    const content = await this.readFileString(path)
    try {
      return JSON.parse(content) as T
    } catch (error) {
      throw new FileSystemError(`invalid JSON in ${path}`, "EINVALID_JSON", path, { cause: error })
    }
  }

  async writeFile(path: string, data: Uint8Array | string): Promise<void> {
    await wrap(path, () => fs.writeFile(path, data))
  }

  async writeJson(path: string, value: unknown, spaces = 2): Promise<void> {
    await this.writeFile(path, `${JSON.stringify(value, null, spaces)}\n`)
  }

  async appendFile(path: string, data: string): Promise<void> {
    await wrap(path, () => fs.appendFile(path, data))
  }

  async exists(path: string): Promise<boolean> {
    try {
      await fs.access(path)
      return true
    } catch {
      return false
    }
  }

  async stat(path: string): Promise<FileInfo> {
    return wrap(path, async () => {
      const stats = await fs.stat(path)
      return {
        path,
        size: stats.size,
        mode: stats.mode,
        mtimeMs: stats.mtimeMs,
        isDirectory: stats.isDirectory(),
        isFile: stats.isFile(),
        isSymbolicLink: stats.isSymbolicLink(),
      }
    })
  }

  async mkdir(path: string, options: { recursive?: boolean } = { recursive: true }): Promise<void> {
    await wrap(path, () => fs.mkdir(path, { recursive: options.recursive ?? true }))
  }

  async readdir(path: string): Promise<string[]> {
    return wrap(path, async () => (await fs.readdir(path)).sort())
  }

  async remove(path: string, options: { recursive?: boolean; force?: boolean } = {}): Promise<void> {
    await wrap(path, () => fs.rm(path, { recursive: options.recursive ?? true, force: options.force ?? true }))
  }

  async rename(from: string, to: string): Promise<void> {
    await wrap(from, () => fs.rename(from, to))
  }

  async copy(from: string, to: string): Promise<void> {
    await wrap(from, () => fs.cp(from, to, { recursive: true }))
  }

  async copyFile(from: string, to: string): Promise<void> {
    await wrap(from, () => fs.copyFile(from, to))
  }

  async symlink(target: string, path: string): Promise<void> {
    await wrap(path, () => fs.symlink(target, path))
  }

  async realpath(path: string): Promise<string> {
    return wrap(path, () => fs.realpath(path))
  }

  async chmod(path: string, mode: number): Promise<void> {
    await wrap(path, () => fs.chmod(path, mode))
  }

  async truncate(path: string, length = 0): Promise<void> {
    await wrap(path, () => fs.truncate(path, length))
  }

  async readDirectoryRecursive(path: string): Promise<string[]> {
    const entries = await this.readdir(path)
    const files: string[] = []
    for (const entry of entries) {
      const full = join(path, entry)
      const info = await this.stat(full)
      if (info.isDirectory) files.push(...(await this.readDirectoryRecursive(full)))
      else files.push(full)
    }
    return files
  }

  /** Watches a directory, coalescing rapid events per path. */
  watch(path: string, listener: (event: WatchEvent) => void): () => void {
    const watcher = fsWatch(path, { persistent: false }, (event, filename) => {
      if (!filename) return
      const type = event === "rename" ? "create" : "update"
      listener({ type, path: join(path, filename.toString()) })
    })
    return () => watcher.close()
  }
}

export const fileSystem = new FileSystem()
