// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Shared browser state for the embedded real Chromium browser.
 * Used by session header (toggle button) and session side panel (browser tab).
 */
import { createSignal, type Accessor } from "solid-js"

const [browserActive, setBrowserActive] = createSignal(false)
const DEFAULT_BROWSER_WIDTH = 900
const [browserWidth, setBrowserWidth] = createSignal(DEFAULT_BROWSER_WIDTH)
let pendingUrl: string | null = null

export function getBrowserActive(): Accessor<boolean> {
  return browserActive
}

export function setBrowserActiveState(active: boolean): void {
  setBrowserActive(active)
}

export function toggleBrowser(): void {
  setBrowserActive((prev) => !prev)
}

export function getBrowserWidth(): Accessor<number> {
  return browserWidth
}

export function setBrowserWidthState(width: number): void {
  setBrowserWidth(Math.max(360, Math.min(1600, width)))
}

/** Hand a URL to the embedded browser. When it is already on screen the page is
 *  navigated in place, otherwise the URL waits for the panel to mount so the view
 *  opens on the searched page instead of the default start page. */
export function openBrowserAt(url: string): void {
  const api = window.api?.browser
  if (!api) return
  if (browserActive()) {
    void api.navigate(url)
    return
  }
  pendingUrl = url
  setBrowserActive(true)
}

export function takePendingBrowserUrl(): string | null {
  const url = pendingUrl
  pendingUrl = null
  return url
}
