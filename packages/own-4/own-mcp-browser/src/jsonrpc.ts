// Copyright (c) 2027 onelpawarai. All rights reserved.

export type JsonRpcId = string | number

export interface JsonRpcRequest {
  jsonrpc: "2.0"
  id: JsonRpcId
  method: string
  params?: Record<string, unknown>
}

export interface JsonRpcNotification {
  jsonrpc: "2.0"
  method: string
  params?: Record<string, unknown>
}

export interface JsonRpcError {
  code: number
  message: string
  data?: unknown
}

export interface JsonRpcSuccess {
  jsonrpc: "2.0"
  id: JsonRpcId
  result: unknown
}

export interface JsonRpcFailure {
  jsonrpc: "2.0"
  id: JsonRpcId | null
  error: JsonRpcError
}

export type JsonRpcResponse = JsonRpcSuccess | JsonRpcFailure
export type JsonRpcMessage = JsonRpcRequest | JsonRpcNotification | JsonRpcResponse

export const ErrorCodes = {
  ParseError: -32700,
  InvalidRequest: -32600,
  MethodNotFound: -32601,
  InvalidParams: -32602,
  InternalError: -32603,
} as const

export function isRequest(message: JsonRpcMessage): message is JsonRpcRequest {
  return "id" in message && "method" in message
}

export function isNotification(message: JsonRpcMessage): message is JsonRpcNotification {
  return !("id" in message) && "method" in message
}

export function isResponse(message: JsonRpcMessage): message is JsonRpcResponse {
  return !("method" in message) && "id" in message
}

export function parseMessage(raw: string): JsonRpcMessage {
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    throw Object.assign(new Error("invalid JSON"), { code: ErrorCodes.ParseError })
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw Object.assign(new Error("message must be an object"), { code: ErrorCodes.InvalidRequest })
  }
  const message = value as Record<string, unknown>
  if (message.jsonrpc !== "2.0") throw Object.assign(new Error('jsonrpc must be "2.0"'), { code: ErrorCodes.InvalidRequest })
  if (typeof message.method !== "string" && message.id === undefined) {
    throw Object.assign(new Error("message needs method or id"), { code: ErrorCodes.InvalidRequest })
  }
  return message as unknown as JsonRpcMessage
}

export function success(id: JsonRpcId, result: unknown): JsonRpcSuccess {
  return { jsonrpc: "2.0", id, result }
}

export function failure(id: JsonRpcId | null, code: number, message: string, data?: unknown): JsonRpcFailure {
  return { jsonrpc: "2.0", id, error: { code, message, ...(data === undefined ? {} : { data }) } }
}

export function notification(method: string, params?: Record<string, unknown>): JsonRpcNotification {
  return { jsonrpc: "2.0", method, ...(params === undefined ? {} : { params }) }
}
