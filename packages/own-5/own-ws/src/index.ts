// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Self-owned WebSocket stack: RFC 6455 client, server and frame codec with
 * permessage-deflate, subprotocols and strict protocol validation.
 */

export * from "./frame.ts"
export * from "./handshake.ts"
export * from "./websocket.ts"
export * from "./server.ts"

import { WebSocket } from "./websocket.ts"
import { WebSocketServer } from "./server.ts"

export interface WebSocketApi {
  (address: string | URL, protocols?: string | string[], options?: import("./websocket.ts").WebSocketOptions): WebSocket
  WebSocket: typeof WebSocket
  Server: typeof WebSocketServer
  WebSocketServer: typeof WebSocketServer
}

const api = ((address: string | URL, protocols?: string | string[], options?: import("./websocket.ts").WebSocketOptions) =>
  new WebSocket(address, protocols, options)) as WebSocketApi

api.WebSocket = WebSocket
api.Server = WebSocketServer
api.WebSocketServer = WebSocketServer

export { api as ws }
export default api
