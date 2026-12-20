/** Node platform integration: runtime lifecycle, HTTP server and terminal. */

export * from "./runtime.ts"
export * from "./server.ts"
export * from "./terminal.ts"
export {
  CommandExecutor,
  FileSystem,
  HttpClient,
  makeNodePlatform,
  type CommandResult,
  type FileInfo,
  type NodePlatform,
} from "@zyraxon-ai/own-platform-node-shared"
