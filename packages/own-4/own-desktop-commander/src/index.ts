// Copyright (c) 2026 onelpawarai. All rights reserved.

import { McpServer, type McpServerOptions } from "@zyraxon-ai/own-mcp-browser"
import { FileService } from "./files"
import { ProcessService, RingBuffer, type ProcessServiceOptions } from "./processes"
import { PathGuard } from "./security"
import { desktopCommanderTools } from "./tools"

export { FileService, isProbablyBinary, globToRegExp, matchesGlob, type DirectoryEntry, type FileInfo, type FileSlice, type ReadOptions, type SearchMatch, type TreeNode } from "./files"
export { ProcessService, RingBuffer, type ProcessRecord, type ProcessServiceOptions, type ProcessStartOptions, type ProcessSummary } from "./processes"
export { PathGuard, type PathGuardOptions } from "./security"
export { desktopCommanderTools } from "./tools"

export interface DesktopCommanderOptions {
  allowedDirectories: string[]
  readOnly?: boolean
  maxFileBytes?: number
  process?: ProcessServiceOptions
  serverOptions?: McpServerOptions
}

export interface DesktopCommander {
  server: McpServer
  files: FileService
  processes: ProcessService
  guard: PathGuard
  close(): void
}

/** Creates an MCP server exposing filesystem and process tools. */
export function createDesktopCommander(options: DesktopCommanderOptions): DesktopCommander {
  const guard = new PathGuard({ allowedDirectories: options.allowedDirectories, readOnly: options.readOnly, maxFileBytes: options.maxFileBytes })
  const files = new FileService(guard)
  const processes = new ProcessService(options.process)
  const server = new McpServer({ name: "zyraxon-desktop-commander", title: "ZYRAXON Desktop Commander", version: "1.0.0", readOnly: options.readOnly, ...options.serverOptions })
  server.registerTools(desktopCommanderTools(files, processes))
  return {
    server,
    files,
    processes,
    guard,
    close: () => {
      processes.closeAll()
      void server.close()
    },
  }
}
