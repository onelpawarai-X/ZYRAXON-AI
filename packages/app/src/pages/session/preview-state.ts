// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Shared preview state for in-app website preview.
 * Used by session header (toggle button) and session side panel (preview tab).
 */
import { createSignal, type Accessor } from "solid-js"

const [previewActive, setPreviewActive] = createSignal(false)
const DEFAULT_PREVIEW_WIDTH = 800
const [previewWidth, setPreviewWidth] = createSignal(DEFAULT_PREVIEW_WIDTH)

// Which application window the panel is currently mirroring, if any. The panel reads
// this to render, and the agent's tools write to it so a tool call can put an app on
// screen the same way a click does.
const [attachedWindow, setAttachedWindow] = createSignal<{ id: string; name: string } | null>(null)

/** The preview target a tool pushed, as the preview-state file describes it. */
export type PreviewTarget = {
  url?: string | null
  siteName?: string | null
  siteId?: string | null
  attachedWindow?: { id?: string; name?: string } | null
  file?: { path?: string; name?: string } | null
  /** "user" marks a write that came from the panel itself (detach, close file), so
   *  echoing it back must never re-open the panel. Anything else is the agent. */
  origin?: "agent" | "user"
  timestamp?: string
}

/** Identity of a preview target, timestamp included. The panel writes a fresh
 *  timestamp on every tool call, so a repeated broadcast of the same content (the
 *  main process polls as a fallback) collapses to one open, while a new tool call
 *  opens again even when it shows the same URL. */
export function previewTargetSignature(state: PreviewTarget | null | undefined): string {
  if (!state) return ""
  const target = state.file
    ? `file:${state.file.path ?? ""}`
    : state.attachedWindow
      ? `window:${state.attachedWindow.id ?? ""}:${state.attachedWindow.name ?? ""}`
      : state.url
        ? `url:${state.url}`
        : ""
  return target ? `${target}|${state.timestamp ?? ""}` : ""
}

let lastAgentSignature = ""

/** True when an update published by the agent should open the panel. Returns false
 *  for the panel's own writes and for a repeat of a target it already opened on, so
 *  a poll echo can never reopen a panel the user just closed. */
export function shouldOpenPreviewForAgent(state: PreviewTarget): boolean {
  if (state.origin === "user") return false
  const signature = previewTargetSignature(state)
  if (!signature || signature === lastAgentSignature) return false
  lastAgentSignature = signature
  return true
}

export function getPreviewActive(): Accessor<boolean> {
  return previewActive
}

export function setPreviewActiveState(active: boolean): void {
  setPreviewActive(active)
}

export function togglePreview(): void {
  setPreviewActive((prev) => !prev)
}

export function getPreviewWidth(): Accessor<number> {
  return previewWidth
}

export function setPreviewWidthState(width: number): void {
  setPreviewWidth(Math.max(360, Math.min(1600, width)))
}

export function getAttachedWindow(): Accessor<{ id: string; name: string } | null> {
  return attachedWindow
}

export function setAttachedWindowState(value: { id: string; name: string } | null): void {
  setAttachedWindow(value)
}
