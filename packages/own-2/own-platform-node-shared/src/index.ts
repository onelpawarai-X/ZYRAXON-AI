// Copyright (c) 2027 onelpawarai. All rights reserved.

/** Shared Node platform services: path, filesystem, HTTP client and command execution. */

import { CommandExecutor } from "./command.ts"
import { FileSystem } from "./fs.ts"
import { HttpClient } from "./http.ts"

export * from "./path.ts"
export * from "./fs.ts"
export * from "./command.ts"
export * from "./http.ts"

export interface NodePlatform {
  fs: FileSystem
  http: HttpClient
  command: CommandExecutor
  cwd: string
  env: Record<string, string | undefined>
}

export function makeNodePlatform(options: { cwd?: string; http?: ConstructorParameters<typeof HttpClient>[0] } = {}): NodePlatform {
  return {
    fs: new FileSystem(),
    http: new HttpClient(options.http),
    command: new CommandExecutor({ cwd: options.cwd }),
    cwd: options.cwd ?? process.cwd(),
    env: process.env,
  }
}
