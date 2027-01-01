#!/usr/bin/env bun
// Copyright (c) 2027 onelpawarai. All rights reserved.

import { tmpdir } from "node:os"
import { join } from "node:path"
import type { BrowserSandboxOptions } from "@zyraxon-ai/own-browser"
import { serve } from "./index"
import { StdioTransport } from "./transport"

export interface CliOptions {
  headless: boolean
  readOnly: boolean
  artifactsDir: string
  allowedTools?: string[]
  sandbox: BrowserSandboxOptions
  viewport?: { width: number; height: number }
  defaultTimeoutMs?: number
}

export function parseCliOptions(argv: string[]): CliOptions {
  const options: CliOptions = {
    headless: true,
    readOnly: false,
    artifactsDir: process.env.ZYRAXON_ARTIFACTS_DIR ?? join(tmpdir(), "zyraxon-browser-artifacts"),
    sandbox: {},
  }
  const allow: string[] = []
  const deny: string[] = []
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!
    const next = () => argv[++index]
    switch (arg) {
      case "--headful":
        options.headless = false
        break
      case "--headless":
        options.headless = true
        break
      case "--read-only":
        options.readOnly = true
        break
      case "--artifacts-dir":
        options.artifactsDir = next() ?? options.artifactsDir
        break
      case "--allow-origin":
        allow.push(next() ?? "")
        break
      case "--deny-origin":
        deny.push(next() ?? "")
        break
      case "--block-private-networks":
        options.sandbox.blockPrivateNetworks = true
        break
      case "--allow-downloads":
        options.sandbox.allowDownloads = true
        break
      case "--allow-uploads":
        options.sandbox.allowFileUploads = true
        break
      case "--max-pages":
        options.sandbox.maxPages = Number(next() ?? 8)
        break
      case "--tools":
        options.allowedTools = (next() ?? "").split(",").map((entry) => entry.trim()).filter(Boolean)
        break
      case "--viewport": {
        const [width, height] = (next() ?? "1280x800").split("x").map(Number)
        if (width && height) options.viewport = { width, height }
        break
      }
      case "--timeout-ms":
        options.defaultTimeoutMs = Number(next() ?? 15_000)
        break
      default:
        break
    }
  }
  if (allow.length > 0) options.sandbox.allow = allow
  if (deny.length > 0) options.sandbox.deny = deny
  return options
}

export async function main(argv: string[] = Bun.argv.slice(2)): Promise<void> {
  const options = parseCliOptions(argv)
  const transport = new StdioTransport()
  const bundle = await serve(transport, {
    controllerOptions: {
      headless: options.headless,
      readOnly: options.readOnly,
      artifactsDir: options.artifactsDir,
      viewport: options.viewport,
      defaultTimeoutMs: options.defaultTimeoutMs,
      sandbox: options.sandbox,
    },
    serverOptions: {
      readOnly: options.readOnly,
      allowedTools: options.allowedTools,
    },
  })
  const shutdown = async () => {
    await bundle.close()
    process.exit(0)
  }
  process.on("SIGINT", shutdown)
  process.on("SIGTERM", shutdown)
}

if (import.meta.main) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error))
    process.exit(1)
  })
}
