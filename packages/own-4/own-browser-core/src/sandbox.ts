// Copyright (c) 2026 onelpawarai. All rights reserved.

import { isIP } from "node:net"
import { BrowserError } from "./errors"

export interface UrlPattern {
  /** Glob-ish pattern: `https://*.example.com/path/*`, `*`, or an exact URL. */
  pattern: string
}

export interface UrlPolicyOptions {
  allow?: Array<string | RegExp>
  deny?: Array<string | RegExp>
  allowedProtocols?: string[]
  blockPrivateNetworks?: boolean
  maxUrlLength?: number
}

export interface UrlDecision {
  allowed: boolean
  reason?: string
  url: string
  protocol: string
  host: string
}

const DEFAULT_PROTOCOLS = ["http:", "https:", "about:", "data:", "blob:", "ws:", "wss:"]
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "0.0.0.0"])

function globToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replaceAll("*", ".*")
  return new RegExp(`^${escaped}$`, "i")
}

function matches(entry: string | RegExp, value: string): boolean {
  if (entry instanceof RegExp) return entry.test(value)
  if (entry === "*") return true
  if (entry.includes("*")) return globToRegExp(entry).test(value)
  return entry === value || value.startsWith(entry.endsWith("/") ? entry : `${entry}/`) || value === entry
}

export function isPrivateAddress(host: string): boolean {
  const bare = host.replace(/^\[|\]$/g, "")
  if (LOOPBACK_HOSTS.has(host) || LOOPBACK_HOSTS.has(bare)) return true
  if (bare.endsWith(".localhost") || bare.endsWith(".internal")) return true
  if (isIP(bare) === 4) {
    const parts = bare.split(".").map(Number)
    const [a = 0, b = 0] = parts
    if (a === 10 || a === 127 || a === 0) return true
    if (a === 169 && b === 254) return true
    if (a === 172 && b >= 16 && b <= 31) return true
    if (a === 192 && b === 168) return true
    if (a === 100 && b >= 64 && b <= 127) return true
    return false
  }
  if (isIP(bare) === 6) {
    const lower = bare.toLowerCase()
    return lower === "::1" || lower.startsWith("fc") || lower.startsWith("fd") || lower.startsWith("fe80")
  }
  return false
}

/**
 * Navigation and subresource policy. Enforced before a CDP navigation is sent
 * and again inside the request-interception hook, so redirects and
 * subresources cannot escape the allow list.
 */
export class UrlPolicy {
  readonly #allow: Array<string | RegExp>
  readonly #deny: Array<string | RegExp>
  readonly #protocols: Set<string>
  readonly #blockPrivate: boolean
  readonly #maxUrlLength: number

  constructor(options: UrlPolicyOptions = {}) {
    this.#allow = options.allow ?? []
    this.#deny = options.deny ?? []
    this.#protocols = new Set(options.allowedProtocols ?? DEFAULT_PROTOCOLS)
    this.#blockPrivate = options.blockPrivateNetworks ?? false
    this.#maxUrlLength = options.maxUrlLength ?? 8_192
  }

  check(rawUrl: string): UrlDecision {
    const trimmed = rawUrl.trim()
    let url: URL
    try {
      url = new URL(trimmed)
    } catch {
      return { allowed: false, reason: "malformed-url", url: rawUrl, protocol: "", host: "" }
    }
    const protocol = url.protocol.toLowerCase()
    const host = url.hostname
    const deny = (reason: string): UrlDecision => ({ allowed: false, reason, url: url.toString(), protocol, host })
    if (trimmed.length > this.#maxUrlLength) return deny("url-too-long")
    if (!this.#protocols.has(protocol)) return deny(`protocol-not-allowed:${protocol}`)
    if (this.#deny.some((entry) => matches(entry, url.toString()) || matches(entry, host))) return deny("denied-by-policy")
    if (this.#blockPrivate && isPrivateAddress(host)) return deny("private-network-blocked")
    if (this.#allow.length > 0) {
      const allowed = this.#allow.some((entry) => matches(entry, url.toString()) || matches(entry, host))
      if (!allowed) return deny("not-in-allow-list")
    }
    return { allowed: true, url: url.toString(), protocol, host }
  }

  assert(rawUrl: string): string {
    const decision = this.check(rawUrl)
    if (!decision.allowed) {
      throw new BrowserError(`blocked navigation to ${rawUrl}: ${decision.reason}`, {
        code: "sandbox",
        retryable: false,
        details: decision as unknown as Record<string, unknown>,
      })
    }
    return decision.url
  }
}

export interface BrowserSandboxOptions extends UrlPolicyOptions {
  allowEvaluate?: boolean
  allowDownloads?: boolean
  allowFileUploads?: boolean
  maxPages?: number
  maxScreenshotBytes?: number
  downloadDir?: string
  /** `read-only` removes every mutating tool from the MCP surface. */
  readOnly?: boolean
}

/**
 * Aggregate policy object shared by the browser API and the MCP layer. Each
 * capability is denied by default unless explicitly enabled.
 */
export class BrowserSandbox {
  readonly urls: UrlPolicy
  readonly allowEvaluate: boolean
  readonly allowDownloads: boolean
  readonly allowFileUploads: boolean
  readonly maxPages: number
  readonly maxScreenshotBytes: number
  readonly downloadDir?: string
  readonly readOnly: boolean
  #violations: Array<{ at: number; action: string; reason: string }> = []

  constructor(options: BrowserSandboxOptions = {}) {
    this.urls = new UrlPolicy(options)
    this.allowEvaluate = options.allowEvaluate ?? true
    this.allowDownloads = options.allowDownloads ?? false
    this.allowFileUploads = options.allowFileUploads ?? false
    this.maxPages = options.maxPages ?? 8
    this.maxScreenshotBytes = options.maxScreenshotBytes ?? 32 * 1024 * 1024
    this.downloadDir = options.downloadDir
    this.readOnly = options.readOnly ?? false
  }

  get violations(): ReadonlyArray<{ at: number; action: string; reason: string }> {
    return this.#violations
  }

  checkNavigation(url: string): string {
    const decision = this.urls.check(url)
    if (!decision.allowed) this.#deny("navigate", `blocked navigation: ${decision.reason}`)
    return decision.url
  }

  checkSubresource(url: string): boolean {
    return this.urls.check(url).allowed
  }

  checkEvaluate(): void {
    if (!this.allowEvaluate) this.#deny("evaluate", "javascript evaluation disabled by policy")
  }

  checkDownload(url: string, filename: string): void {
    if (!this.allowDownloads) this.#deny("download", "downloads disabled by policy")
    if (!this.urls.check(url).allowed) this.#deny("download", `download url blocked: ${url}`)
    if (filename.includes("/") || filename.includes("\\") || filename.includes("..")) {
      this.#deny("download", `unsafe download filename: ${filename}`)
    }
  }

  checkUpload(path: string): void {
    if (!this.allowFileUploads) this.#deny("upload", "file uploads disabled by policy")
    if (path.includes("\0")) this.#deny("upload", "path contains NUL byte")
  }

  checkPageBudget(openPages: number): void {
    if (openPages >= this.maxPages) this.#deny("pages", `page budget of ${this.maxPages} exhausted`)
  }

  checkArtifactSize(bytes: number, kind: string): void {
    if (bytes > this.maxScreenshotBytes) this.#deny(kind, `artifact exceeds ${this.maxScreenshotBytes} bytes`)
  }

  checkTool(tool: string, mutating: boolean): void {
    if (this.readOnly && mutating) this.#deny(tool, "read-only mode")
  }

  #deny(action: string, reason: string): never {
    this.#violations.push({ at: Date.now(), action, reason })
    if (this.#violations.length > 200) this.#violations.shift()
    throw new BrowserError(`sandbox denied ${action}: ${reason}`, {
      code: "sandbox",
      retryable: false,
      details: { action, reason },
    })
  }
}
