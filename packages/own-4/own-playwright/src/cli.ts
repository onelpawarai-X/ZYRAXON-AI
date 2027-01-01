#!/usr/bin/env bun
// Copyright (c) 2027 onelpawarai. All rights reserved.

import { chromium, browserStatus, device, DEVICES } from "./index"
import { BrowserError } from "@zyraxon-ai/own-browser"

interface Parsed {
  command: string
  positional: string[]
  flags: Record<string, string | boolean>
}

export function parseArgs(argv: string[]): Parsed {
  const [command = "help", ...rest] = argv
  const positional: string[] = []
  const flags: Record<string, string | boolean> = {}
  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index]!
    if (token.startsWith("--")) {
      const [name, inline] = token.slice(2).split("=")
      if (inline !== undefined) flags[name!] = inline
      else if (rest[index + 1] && !rest[index + 1]!.startsWith("--")) {
        flags[name!] = rest[index + 1]!
        index += 1
      } else flags[name!] = true
    } else positional.push(token)
  }
  return { command, positional, flags }
}

const HELP = `zyraxon-browser — self-owned Chromium automation CLI

Usage:
  zyraxon-browser status                       show engines and executables
  zyraxon-browser devices                      list device descriptors
  zyraxon-browser executable-path [--channel]  print the resolved Chromium path
  zyraxon-browser screenshot <url> <out.png> [--full-page] [--device "Pixel 7"]
  zyraxon-browser pdf <url> <out.pdf>
  zyraxon-browser snapshot <url>               print the accessibility snapshot
  zyraxon-browser title <url>                  print the document title
`

export async function main(argv: string[] = Bun.argv.slice(2)): Promise<number> {
  const { command, positional, flags } = parseArgs(argv)
  switch (command) {
    case "status": {
      const status = browserStatus()
      console.log(JSON.stringify(status.map((entry) => ({ engine: entry.engine, executable: entry.executable ?? null, protocol: entry.protocol, installed: entry.installed.map((item) => item.revision) })), null, 2))
      return 0
    }
    case "devices":
      console.log(JSON.stringify(Object.keys(DEVICES), null, 2))
      return 0
    case "executable-path": {
      const path = chromium.executablePath({ channel: typeof flags.channel === "string" ? flags.channel : undefined })
      console.log(path)
      return 0
    }
    case "screenshot": {
      const [url, output] = positional
      if (!url || !output) throw new BrowserError("usage: screenshot <url> <out.png>", { code: "action" })
      const descriptor = typeof flags.device === "string" ? device(flags.device) : undefined
      await chromium.withPage({ headless: flags.headful !== true, viewport: descriptor?.viewport }, async (page) => {
        await page.goto(url, { waitUntil: "load" })
        await page.screenshot({ path: output, fullPage: flags["full-page"] === true })
      })
      console.log(output)
      return 0
    }
    case "pdf": {
      const [url, output] = positional
      if (!url || !output) throw new BrowserError("usage: pdf <url> <out.pdf>", { code: "action" })
      await chromium.withPage({ headless: true }, async (page) => {
        await page.goto(url, { waitUntil: "load" })
        await page.pdf({ path: output })
      })
      console.log(output)
      return 0
    }
    case "snapshot": {
      const [url] = positional
      if (!url) throw new BrowserError("usage: snapshot <url>", { code: "action" })
      await chromium.withPage({ headless: true }, async (page) => {
        await page.goto(url, { waitUntil: "load" })
        const snapshot = await page.accessibilitySnapshot()
        console.log(JSON.stringify(snapshot.tree, null, 2))
      })
      return 0
    }
    case "title": {
      const [url] = positional
      if (!url) throw new BrowserError("usage: title <url>", { code: "action" })
      await chromium.withPage({ headless: true }, async (page) => {
        await page.goto(url, { waitUntil: "load" })
        console.log(await page.title())
      })
      return 0
    }
    case "help":
    case "--help":
    case "-h":
      console.log(HELP)
      return 0
    default:
      console.error(`unknown command "${command}"\n\n${HELP}`)
      return 2
  }
}

if (import.meta.main) {
  main()
    .then((code) => process.exit(code))
    .catch((error) => {
      console.error(error instanceof Error ? error.message : String(error))
      process.exit(1)
    })
}
