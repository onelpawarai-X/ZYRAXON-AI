// ZYRAXON command resolver - finds executables on PATH
// Copyright (c) 2026 onelpawarai. All rights reserved.

import whichPkg from "which"
import path from "path"

export function resolveCommand(cmd: string, env?: NodeJS.ProcessEnv, extraBin?: string): string | null {
  const base = env?.PATH ?? env?.Path ?? process.env.PATH ?? process.env.Path ?? ""
  const full = base && extraBin ? base + path.delimiter + extraBin : base || extraBin || ""

  const result = whichPkg.sync(cmd, {
    nothrow: true,
    path: full,
    pathExt: env?.PATHEXT ?? env?.PathExt ?? process.env.PATHEXT ?? process.env.PathExt,
  })

  return typeof result === "string" ? result : null
}

export function which(cmd: string, env?: NodeJS.ProcessEnv): string | null {
  return resolveCommand(cmd, env)
}