// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * RFC 6455 opening handshake: key generation, accept-key derivation, header
 * validation, subprotocol selection and `permessage-deflate` negotiation.
 */

import { createHash, randomBytes } from "node:crypto"
import type { IncomingMessage } from "node:http"

export const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
export const WEBSOCKET_VERSION = 13

export function generateKey(): string {
  return randomBytes(16).toString("base64")
}

export function acceptKey(key: string): string {
  return createHash("sha1").update(`${key}${GUID}`).digest("base64")
}

export interface HandshakeOptions {
  /** Subprotocols the server is willing to speak. */
  protocols?: string[]
  /** Custom subprotocol selector; return `false` to reject the connection. */
  handleProtocols?: (protocols: Set<string>, request: IncomingMessage) => string | false
  /** Offer/accept `permessage-deflate`. */
  perMessageDeflate?: boolean
}

export interface HandshakeResult {
  ok: boolean
  status: number
  message?: string
  accept?: string
  protocol?: string
  extensions?: string
  perMessageDeflate: boolean
}

function headerValue(request: IncomingMessage, name: string): string {
  const value = request.headers[name.toLowerCase()]
  if (Array.isArray(value)) return value.join(", ")
  return value ?? ""
}

/** Parses a `Sec-WebSocket-Extensions` header into extension → parameters. */
export function parseExtensions(header: string | string[] | undefined): Map<string, Map<string, string | null>> {
  const result = new Map<string, Map<string, string | null>>()
  if (!header) return result
  const value = Array.isArray(header) ? header.join(",") : header
  for (const entry of value.split(",")) {
    const parts = entry.split(";").map((part) => part.trim()).filter(Boolean)
    if (!parts.length) continue
    const name = parts[0]!.toLowerCase()
    const params = new Map<string, string | null>()
    for (const parameter of parts.slice(1)) {
      const [key, rawValue] = parameter.split("=")
      params.set(key!.trim().toLowerCase(), rawValue === undefined ? null : rawValue.replace(/^"|"$/g, ""))
    }
    result.set(name, params)
  }
  return result
}

/** Validates a server-side upgrade request and produces the response headers. */
export function verifyClientHandshake(request: IncomingMessage, options: HandshakeOptions = {}): HandshakeResult {
  const fail = (status: number, message: string): HandshakeResult => ({
    ok: false,
    status,
    message,
    perMessageDeflate: false,
  })

  if (request.method !== "GET") return fail(405, "Method not allowed")
  if (headerValue(request, "upgrade").toLowerCase() !== "websocket") return fail(400, "Missing or invalid Upgrade header")
  if (!/(^|,)\s*upgrade\s*(,|$)/i.test(headerValue(request, "connection"))) {
    return fail(400, "Missing or invalid Connection header")
  }
  const version = headerValue(request, "sec-websocket-version")
  if (version !== String(WEBSOCKET_VERSION)) return fail(426, `Unsupported WebSocket version: ${version || "none"}`)

  const key = headerValue(request, "sec-websocket-key").trim()
  if (!key) return fail(400, "Missing Sec-WebSocket-Key header")
  const decoded = Buffer.from(key, "base64")
  if (decoded.length !== 16) return fail(400, "Invalid Sec-WebSocket-Key")

  let protocol: string | undefined
  const requested = headerValue(request, "sec-websocket-protocol")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean)
  if (options.handleProtocols && requested.length) {
    const chosen = options.handleProtocols(new Set(requested), request)
    if (chosen === false) return fail(400, "Unsupported subprotocol")
    if (chosen) protocol = chosen
  } else if (options.protocols?.length && requested.length) {
    protocol = requested.find((candidate) => options.protocols!.includes(candidate))
    if (!protocol) return fail(400, `Unsupported subprotocol: ${requested.join(", ")}`)
  } else if (requested.length) {
    protocol = requested[0]
  }

  let extensions: string | undefined
  let perMessageDeflate = false
  if (options.perMessageDeflate) {
    const offered = parseExtensions(request.headers["sec-websocket-extensions"])
    if (offered.has("permessage-deflate")) {
      perMessageDeflate = true
      extensions = "permessage-deflate; server_no_context_takeover; client_no_context_takeover"
    }
  }

  return {
    ok: true,
    status: 101,
    accept: acceptKey(key),
    protocol,
    extensions,
    perMessageDeflate,
  }
}

/** Builds the `101 Switching Protocols` response for an accepted upgrade. */
export function buildHandshakeResponse(result: HandshakeResult): string {
  const lines = ["HTTP/1.1 101 Switching Protocols", "Upgrade: websocket", "Connection: Upgrade"]
  if (result.accept) lines.push(`Sec-WebSocket-Accept: ${result.accept}`)
  if (result.protocol) lines.push(`Sec-WebSocket-Protocol: ${result.protocol}`)
  if (result.extensions) lines.push(`Sec-WebSocket-Extensions: ${result.extensions}`)
  return `${lines.join("\r\n")}\r\n\r\n`
}

export interface ClientRequestOptions {
  host: string
  path: string
  key: string
  protocols?: string[]
  perMessageDeflate?: boolean
  origin?: string
  headers?: Record<string, string>
}

/** Builds the client upgrade request. */
export function buildHandshakeRequest(options: ClientRequestOptions): string {
  const lines = [
    `GET ${options.path} HTTP/1.1`,
    `Host: ${options.host}`,
    "Upgrade: websocket",
    "Connection: Upgrade",
    `Sec-WebSocket-Key: ${options.key}`,
    `Sec-WebSocket-Version: ${WEBSOCKET_VERSION}`,
  ]
  if (options.origin) lines.push(`Origin: ${options.origin}`)
  if (options.protocols?.length) lines.push(`Sec-WebSocket-Protocol: ${options.protocols.join(", ")}`)
  if (options.perMessageDeflate) {
    lines.push("Sec-WebSocket-Extensions: permessage-deflate; client_max_window_bits")
  }
  for (const [name, value] of Object.entries(options.headers ?? {})) lines.push(`${name}: ${value}`)
  return `${lines.join("\r\n")}\r\n\r\n`
}

export interface ServerResponseValidation {
  ok: boolean
  message?: string
  protocol?: string
  perMessageDeflate: boolean
  status: number
}

/** Validates the server's handshake response on the client side. */
export function verifyServerResponse(
  statusCode: number,
  headers: Record<string, string | string[] | undefined>,
  key: string,
  requestedProtocols: string[] = [],
): ServerResponseValidation {
  if (statusCode !== 101) {
    return { ok: false, status: statusCode, message: `unexpected server response: ${statusCode}`, perMessageDeflate: false }
  }
  const accept = Array.isArray(headers["sec-websocket-accept"])
    ? headers["sec-websocket-accept"][0]
    : headers["sec-websocket-accept"]
  if (!accept || accept.trim() !== acceptKey(key)) {
    return { ok: false, status: statusCode, message: "invalid Sec-WebSocket-Accept header", perMessageDeflate: false }
  }
  const upgrade = Array.isArray(headers.upgrade) ? headers.upgrade[0] : headers.upgrade
  if (!upgrade || upgrade.toLowerCase() !== "websocket") {
    return { ok: false, status: statusCode, message: "invalid Upgrade header in response", perMessageDeflate: false }
  }
  const protocolHeader = Array.isArray(headers["sec-websocket-protocol"])
    ? headers["sec-websocket-protocol"][0]
    : headers["sec-websocket-protocol"]
  if (protocolHeader && requestedProtocols.length && !requestedProtocols.includes(protocolHeader.trim())) {
    return { ok: false, status: statusCode, message: `unexpected subprotocol: ${protocolHeader}`, perMessageDeflate: false }
  }
  const extensions = parseExtensions(headers["sec-websocket-extensions"])
  return {
    ok: true,
    status: statusCode,
    protocol: protocolHeader?.trim(),
    perMessageDeflate: extensions.has("permessage-deflate"),
  }
}

/** Parses a raw HTTP response head into status code and headers. */
export function parseResponseHead(head: string): { statusCode: number; headers: Record<string, string> } {
  const [statusLine, ...lines] = head.split("\r\n")
  const statusCode = Number(/^HTTP\/1\.[01] (\d{3})/.exec(statusLine ?? "")?.[1] ?? 0)
  const headers: Record<string, string> = {}
  for (const line of lines) {
    if (!line) continue
    const separator = line.indexOf(":")
    if (separator === -1) continue
    headers[line.slice(0, separator).trim().toLowerCase()] = line.slice(separator + 1).trim()
  }
  return { statusCode, headers }
}
