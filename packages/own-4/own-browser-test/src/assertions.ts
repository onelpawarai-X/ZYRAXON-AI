// Copyright (c) 2027 onelpawarai. All rights reserved.

import type { Page } from "@zyraxon-ai/own-browser"

export class AssertionError extends Error {
  constructor(message: string, readonly details: Record<string, unknown> = {}) {
    super(message)
    this.name = "AssertionError"
  }
}

export interface PollOptions {
  timeoutMs?: number
  intervalMs?: number
  message?: string
}

/**
 * Polls a predicate until it returns truthy. Returns the last observed value so
 * callers can report the actual state when timing out.
 */
export async function waitFor<T>(predicate: () => Promise<T> | T, options: PollOptions = {}): Promise<T> {
  const timeoutMs = options.timeoutMs ?? 5_000
  const intervalMs = options.intervalMs ?? 50
  const deadline = Date.now() + timeoutMs
  let last: T | undefined
  let lastError: unknown
  while (Date.now() < deadline) {
    try {
      last = await predicate()
      if (last) return last
    } catch (error) {
      lastError = error
    }
    await Bun.sleep(intervalMs)
  }
  const suffix = lastError ? ` (last error: ${(lastError as Error).message})` : last !== undefined ? ` (last value: ${JSON.stringify(last)})` : ""
  throw new AssertionError(`${options.message ?? "condition not met"} within ${timeoutMs}ms${suffix}`, { last, lastError })
}

function matches(value: string, expected: string | RegExp, exact = false): boolean {
  if (expected instanceof RegExp) return expected.test(value)
  return exact ? value === expected : value.includes(expected)
}

export interface PageAssertions {
  toHaveTitle(expected: string | RegExp, options?: PollOptions): Promise<void>
  toHaveUrl(expected: string | RegExp, options?: PollOptions): Promise<void>
  toBeVisible(selector: string, options?: PollOptions): Promise<void>
  toBeHidden(selector: string, options?: PollOptions): Promise<void>
  toHaveText(selector: string, expected: string | RegExp, options?: PollOptions & { exact?: boolean }): Promise<void>
  toContainText(selector: string, expected: string, options?: PollOptions): Promise<void>
  toHaveCount(selector: string, expected: number, options?: PollOptions): Promise<void>
  toHaveAttribute(selector: string, name: string, expected: string | RegExp, options?: PollOptions): Promise<void>
  toHaveValue(selector: string, expected: string | RegExp, options?: PollOptions): Promise<void>
  toBeEnabled(selector: string, options?: PollOptions): Promise<void>
  toHaveClass(selector: string, expected: string, options?: PollOptions): Promise<void>
}

/** Retrying, diagnostic assertions for a page. */
export function expectPage(page: Page, defaults: PollOptions = {}): PageAssertions {
  const poll = (options: PollOptions = {}) => ({ ...defaults, ...options })
  return {
    async toHaveTitle(expected, options) {
      const settings = poll(options)
      const title = await waitFor(async () => {
        const value = await page.title()
        return matches(value, expected) ? value : ""
      }, { ...settings, message: `title to match ${expected}` })
      if (!title) throw new AssertionError("unreachable")
    },
    async toHaveUrl(expected, options) {
      const settings = poll(options)
      const url = await waitFor(async () => {
        const value = await page.url()
        return matches(value, expected) ? value : ""
      }, { ...settings, message: `url to match ${expected}` })
      if (!url) throw new AssertionError("unreachable")
    },
    async toBeVisible(selector, options) {
      await waitFor(async () => page.isVisible(selector), { ...poll(options), message: `${selector} to be visible` })
    },
    async toBeHidden(selector, options) {
      await waitFor(async () => !(await page.isVisible(selector)), { ...poll(options), message: `${selector} to be hidden` })
    },
    async toHaveText(selector, expected, options) {
      const settings = poll(options)
      await waitFor(async () => {
        const value = await page.textContent(selector)
        return value !== null && matches(value.trim(), expected, options?.exact) ? value : ""
      }, { ...settings, message: `${selector} text to match ${expected}` })
    },
    async toContainText(selector, expected, options) {
      await waitFor(async () => {
        const value = await page.innerText(selector)
        return value.includes(expected) ? value : ""
      }, { ...poll(options), message: `${selector} to contain ${expected}` })
    },
    async toHaveCount(selector, expected, options) {
      await waitFor(async () => (await page.count(selector)) === expected, { ...poll(options), message: `${selector} count to be ${expected}` })
    },
    async toHaveAttribute(selector, name, expected, options) {
      await waitFor(async () => {
        const value = await page.getAttribute(selector, name)
        return value !== null && matches(value, expected) ? value : ""
      }, { ...poll(options), message: `${selector}[${name}] to match ${expected}` })
    },
    async toHaveValue(selector, expected, options) {
      await waitFor(async () => {
        const value = await page.evaluate<string>(`document.querySelector(${JSON.stringify(selector)})?.value ?? ""`)
        return matches(value, expected) ? value : ""
      }, { ...poll(options), message: `${selector} value to match ${expected}` })
    },
    async toBeEnabled(selector, options) {
      await waitFor(async () => page.isEnabled(selector), { ...poll(options), message: `${selector} to be enabled` })
    },
    async toHaveClass(selector, expected, options) {
      await waitFor(async () => {
        const value = await page.getAttribute(selector, "class")
        return value?.split(/\s+/).includes(expected) ? value : ""
      }, { ...poll(options), message: `${selector} to have class ${expected}` })
    },
  }
}
