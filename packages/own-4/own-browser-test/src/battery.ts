// Copyright (c) 2027 onelpawarai. All rights reserved.

import type { Page } from "@zyraxon-ai/own-browser"

export type Severity = "error" | "warning"

export interface BatteryCheck {
  id: string
  description: string
  severity: Severity
  run(page: Page): Promise<{ ok: boolean; detail?: string }>
}

export interface BatteryResult {
  ok: boolean
  checks: Array<{ id: string; severity: Severity; ok: boolean; detail?: string }>
  errors: number
  warnings: number
}

const accessibleNameExpression = `(element) => {
  const aria = element.getAttribute("aria-label")
  if (aria && aria.trim()) return aria.trim()
  const labelledBy = element.getAttribute("aria-labelledby")
  if (labelledBy) {
    const text = labelledBy.split(/\\s+/).map((id) => document.getElementById(id)?.textContent ?? "").join(" ").trim()
    if (text) return text
  }
  const text = (element.innerText || element.textContent || "").trim()
  if (text) return text
  return element.getAttribute("title") ?? ""
}`

/** A default accessibility/quality battery that runs against any page. */
export function defaultChecks(): BatteryCheck[] {
  return [
    {
      id: "title-present",
      description: "the document has a non-empty title",
      severity: "error",
      async run(page) {
        const title = (await page.title()).trim()
        return { ok: title.length > 0, detail: title ? `title: ${title}` : "missing <title>" }
      },
    },
    {
      id: "lang-set",
      description: "the root element declares a language",
      severity: "warning",
      async run(page) {
        const lang = await page.evaluate<string>("document.documentElement.lang ?? ''")
        return { ok: lang.trim().length > 0, detail: lang || "missing html[lang]" }
      },
    },
    {
      id: "no-console-errors",
      description: "no console errors were emitted",
      severity: "error",
      async run(page) {
        const errors = page.errors()
        return { ok: errors.length === 0, detail: errors.map((error) => error.text).join(" | ") || undefined }
      },
    },
    {
      id: "no-failed-requests",
      description: "no HTTP request failed",
      severity: "error",
      async run(page) {
        const failed = page.requests().filter((record) => (record.response?.status ?? 0) >= 400 || record.failed)
        return { ok: failed.length === 0, detail: failed.map((record) => `${record.url} (${record.response?.status ?? record.failed})`).join(" | ") || undefined }
      },
    },
    {
      id: "images-have-alt",
      description: "every image has an alt attribute",
      severity: "error",
      async run(page) {
        const missing = await page.evaluate<string[]>(`Array.from(document.images).filter((img) => !img.hasAttribute("alt")).map((img) => img.currentSrc || img.src)`)
        return { ok: missing.length === 0, detail: missing.slice(0, 5).join(" | ") || undefined }
      },
    },
    {
      id: "controls-accessible",
      description: "buttons and links expose an accessible name",
      severity: "error",
      async run(page) {
        const unnamed = await page.evaluate<string[]>(
          `(() => {
            const name = ${accessibleNameExpression}
            return Array.from(document.querySelectorAll("button, a[href], input[type=submit]"))
              .filter((element) => name(element).length === 0)
              .map((element) => element.outerHTML.slice(0, 120))
          })()`,
        )
        return { ok: unnamed.length === 0, detail: unnamed.slice(0, 5).join(" | ") || undefined }
      },
    },
    {
      id: "links-have-href",
      description: "links point at a non-empty target",
      severity: "warning",
      async run(page) {
        const broken = await page.evaluate<string[]>(`Array.from(document.querySelectorAll("a")).filter((a) => !a.getAttribute("href")).map((a) => a.outerHTML.slice(0, 120))`)
        return { ok: broken.length === 0, detail: broken.slice(0, 5).join(" | ") || undefined }
      },
    },
    {
      id: "no-horizontal-overflow",
      description: "the page does not scroll horizontally",
      severity: "warning",
      async run(page) {
        const overflow = await page.evaluate<number>("Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)")
        return { ok: overflow <= 1, detail: overflow > 1 ? `${overflow}px of horizontal overflow` : undefined }
      },
    },
    {
      id: "headings-present",
      description: "the page contains at least one heading",
      severity: "warning",
      async run(page) {
        const count = await page.count("h1, h2, h3")
        return { ok: count > 0, detail: `${count} headings` }
      },
    },
  ]
}

/** Runs the battery and aggregates error/warning counts. */
export async function runBattery(page: Page, options: { checks?: BatteryCheck[] } = {}): Promise<BatteryResult> {
  const checks = options.checks ?? defaultChecks()
  const results: BatteryResult["checks"] = []
  for (const check of checks) {
    try {
      const outcome = await check.run(page)
      results.push({ id: check.id, severity: check.severity, ok: outcome.ok, detail: outcome.detail })
    } catch (error) {
      results.push({ id: check.id, severity: check.severity, ok: false, detail: (error as Error).message })
    }
  }
  const errors = results.filter((result) => !result.ok && result.severity === "error").length
  const warnings = results.filter((result) => !result.ok && result.severity === "warning").length
  return { ok: errors === 0, checks: results, errors, warnings }
}
