// Copyright (c) 2027 onelpawarai. All rights reserved.

export { McpServer, type McpServerOptions, type McpServerState } from "./server"
export { BrowserController, type ControllerOptions, type SnapshotResult, type TargetSpec } from "./controller"
export { browserTools } from "./tools"
export { MemoryTransport, StdioTransport, type ServerTransport } from "./transport"
export {
  PROTOCOL_VERSION,
  SUPPORTED_PROTOCOL_VERSIONS,
  describeTool,
  errorResult,
  image,
  text,
  type CallToolResult,
  type ContentBlock,
  type InitializeResult,
  type ToolContext,
  type ToolDefinition,
  type ToolDescriptor,
} from "./protocol"
export { ErrorCodes, failure, notification, parseMessage, success, type JsonRpcMessage, type JsonRpcRequest, type JsonRpcResponse } from "./jsonrpc"
export { assertValid, validate, type JsonSchema, type ValidationIssue } from "./schema"
export { BrowserError, BrowserSandbox, Metrics } from "@zyraxon-ai/own-browser"

import { BrowserController, type ControllerOptions } from "./controller"
import { McpServer, type McpServerOptions } from "./server"
import { browserTools } from "./tools"
import type { ServerTransport } from "./transport"

export interface CreateBrowserServerOptions {
  controller?: BrowserController
  controllerOptions?: ControllerOptions
  serverOptions?: McpServerOptions
}

export interface BrowserMcpServer {
  server: McpServer
  controller: BrowserController
  close(): Promise<void>
}

/** Wires a browser controller into a fully registered MCP server. */
export function createBrowserServer(options: CreateBrowserServerOptions = {}): BrowserMcpServer {
  const controller = options.controller ?? new BrowserController(options.controllerOptions)
  const server = new McpServer({
    name: "zyraxon-browser",
    title: "ZYRAXON Own Browser",
    version: "1.0.0",
    instructions:
      "Browser automation served by the ZYRAXON own stack. Call browser_snapshot to get [ref=eN] handles, then use browser_click/browser_type with ref. Every screenshot and trace is stored as an artifact.",
    metrics: controller.metrics,
    readOnly: options.controllerOptions?.readOnly ?? false,
    ...options.serverOptions,
  })
  server.registerTools(browserTools(controller))
  return {
    server,
    controller,
    close: async () => {
      await server.close()
      await controller.close()
    },
  }
}

export async function serve(transport: ServerTransport, options: CreateBrowserServerOptions = {}): Promise<BrowserMcpServer> {
  const bundle = createBrowserServer(options)
  bundle.server.connect(transport)
  return bundle
}
