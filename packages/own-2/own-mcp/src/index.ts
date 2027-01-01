// Copyright (c) 2027 onelpawarai. All rights reserved.

/** Model Context Protocol implementation: JSON-RPC 2.0 over stdio/HTTP/memory. */

export * from "./jsonrpc.ts"
export * from "./protocol.ts"
export * from "./transport.ts"
export * from "./server.ts"
export * from "./client.ts"

import { McpServer } from "./server.ts"
import { McpClient } from "./client.ts"
import { memoryTransportPair } from "./transport.ts"

/** Connects a client and server over an in-memory transport pair. */
export async function connectInMemory(
  server: McpServer,
  client: McpClient,
): Promise<{ client: McpClient; server: McpServer }> {
  const pair = memoryTransportPair()
  await server.connect(pair.server)
  await client.connect(pair.client)
  return { client, server }
}
