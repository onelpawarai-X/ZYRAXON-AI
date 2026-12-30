// Copyright (c) 2026 onelpawarai. All rights reserved.

/** Agent Client Protocol: NDJSON JSON-RPC transport, agent and client roles. */

export * from "./rpc.ts"
export * from "./protocol.ts"
export * from "./agent.ts"
export * from "./client.ts"

import { AcpAgent, type AcpAgentOptions } from "./agent.ts"
import { AcpClient, type AcpClientOptions } from "./client.ts"
import { memoryTransportPair } from "./rpc.ts"

/** Connects an agent and client over an in-memory transport pair. */
export async function connectInMemory(
  agentOptions: AcpAgentOptions,
  clientOptions: Omit<AcpClientOptions, "name" | "version"> & { name?: string; version?: string } = {},
): Promise<{ agent: AcpAgent; client: AcpClient }> {
  const pair = memoryTransportPair()
  const agent = new AcpAgent(agentOptions)
  const client = new AcpClient({ name: "own-acp-client", version: "1.0.0", ...clientOptions })
  await agent.connect(pair.agent)
  await client.connect(pair.client)
  return { agent, client }
}
