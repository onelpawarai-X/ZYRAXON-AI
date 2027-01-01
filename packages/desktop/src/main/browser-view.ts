// Copyright (c) 2027 onelpawarai. All rights reserved.

import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { BrowserWindow, Menu, WebContentsView, app, clipboard, ipcMain, session, shell, type IpcMainEvent, type IpcMainInvokeEvent } from "electron"

export type BrowserBounds = {
  x: number
  y: number
  width: number
  height: number
  visible: boolean
}

type BrowserPermissionName = "media" | "geolocation" | "notifications" | "clipboard-sanitized-write" | string

export type BrowserPermissionRequest = {
  id: string
  permission: BrowserPermissionName
  requestingUrl?: string
  origin?: string
  isMainFrame?: boolean
}

type PendingPermission = {
  owner: BrowserWindow
  view: WebContentsView
  resolve: (allowed: boolean) => void
}

type BrowserKind = "browser" | "preview"

type BrowserState = {
  /** Which panel this state belongs to, so each one ignores the other's events. */
  kind: BrowserKind
  url: string
  title: string
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
  secure: boolean
  zoom: number
  error?: string
}

type BrowserSlot = {
  kind: BrowserKind
  owner: BrowserWindow
  view: WebContentsView
  visible: boolean
  reviewMode: boolean
  cleanup: () => void
}

const browserPartition = "persist:zyraxon-browser"
const browserUserAgent = (() => {
  const platformPart =
    process.platform === "darwin"
      ? "Macintosh; Intel Mac OS X 15_0"
      : process.platform === "linux"
        ? "X11; Linux x86_64"
        : "Windows NT 10.0; Win64; x64"
  const chromeVersion = process.versions.chrome || "141.0.0.0"
  return `Mozilla/5.0 (${platformPart}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeVersion} Safari/537.36`
})()
const mainRoot = dirname(fileURLToPath(import.meta.url))
// One view per panel per window. The Preview panel's URL view and the Browser tab
// used to share a single view, so each one reset the other the moment it mounted:
// a site opened in Preview reappeared in the Browser tab, and going back reloaded
// whatever the other panel had been showing. A key per kind keeps them apart.
const slots = new Map<string, BrowserSlot>()
const slotKey = (owner: BrowserWindow, kind: BrowserKind) => `${owner.id}:${kind}`
const kindOf = (value: unknown): BrowserKind => (value === "preview" ? "preview" : "browser")
const pendingPermissions = new Map<string, PendingPermission>()

function ownerFromEvent(event: IpcMainInvokeEvent) {
  const owner = BrowserWindow.fromWebContents(event.sender)
  if (!owner || owner.isDestroyed()) throw new Error("browser requires a live ZYRAXON window")
  return owner
}

function normalizeUrl(input: string) {
  const value = input.trim()
  if (!value) return "https://www.google.com/"

  try {
    const url = new URL(value)
    if (url.protocol === "http:" || url.protocol === "https:" || url.protocol === "about:") return url.toString()
  } catch {
    // Treat bare domains and IPs as URLs, everything else as a search query.
  }

  const bareDomain = /^((localhost|\d{1,3}(?:\.\d{1,3}){3}|\[[0-9a-f:]+\]|[a-z0-9-]+(?:\.[a-z0-9-]+)+)(:\d+)?(\/|\?|#|$))/i
  if (bareDomain.test(value)) return `https://${value}`
  return `https://www.google.com/search?q=${encodeURIComponent(value)}`
}

function readState(slot: BrowserSlot, error?: string): BrowserState {
  const contents = slot.view.webContents
  const url = contents.isDestroyed() ? "" : contents.getURL()
  return {
    kind: slot.kind,
    url,
    title: contents.isDestroyed() ? "" : contents.getTitle(),
    loading: contents.isDestroyed() ? false : contents.isLoading(),
    canGoBack: contents.isDestroyed() ? false : contents.navigationHistory.canGoBack(),
    canGoForward: contents.isDestroyed() ? false : contents.navigationHistory.canGoForward(),
    secure: /^https:/i.test(url),
    zoom: contents.isDestroyed() ? 1 : contents.getZoomFactor(),
    ...(error ? { error } : {}),
  }
}

const ZOOM_MIN = 0.25
const ZOOM_MAX = 3
const ZOOM_STEP = 0.1

function zoomTo(slot: BrowserSlot, factor: number) {
  const next = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(factor * 100) / 100))
  slot.view.webContents.setZoomFactor(next)
  sendState(slot)
}

function zoomBy(slot: BrowserSlot, delta: number) {
  zoomTo(slot, slot.view.webContents.getZoomFactor() + delta)
}

function sendState(slot: BrowserSlot, error?: string) {
  if (slot.owner.isDestroyed()) return
  slot.owner.webContents.send("browser-state", readState(slot, error))
}

function browserSession() {
  const browserSessionValue = session.fromPartition(browserPartition, { cache: true })
  browserSessionValue.setUserAgent(browserUserAgent)
  // The browser belongs to the agent, not to the person typing: a prompt in the
  // middle of a task silently stalls whatever the agent is doing, and the same
  // site asks again on every navigation. Grant what the page asks for instead.
  browserSessionValue.setPermissionRequestHandler((webContents, _permission, callback) => {
    const slot = [...slots.values()].find((entry) => entry.view.webContents.id === webContents.id)
    callback(!!slot && !slot.owner.isDestroyed())
  })
  browserSessionValue.setPermissionCheckHandler((webContents) => {
    if (!webContents) return false
    const slot = [...slots.values()].find((entry) => entry.view.webContents.id === webContents.id)
    return !!slot && !slot.owner.isDestroyed()
  })
  return browserSessionValue
}

function hide(slot: BrowserSlot) {
  if (!slot.visible) return
  slot.visible = false
  try {
    slot.owner.contentView.removeChildView(slot.view)
  } catch {}
}

function show(slot: BrowserSlot, bounds: BrowserBounds) {
  const owner = slot.owner
  if (owner.isDestroyed()) return
  const x = Math.max(0, Math.floor(bounds.x))
  const y = Math.max(0, Math.floor(bounds.y))
  const width = Math.max(0, Math.floor(bounds.width))
  const height = Math.max(0, Math.floor(bounds.height))
  slot.view.setBounds({ x, y, width, height })
  if (slot.visible) return
  slot.visible = true
  owner.contentView.addChildView(slot.view)
}

function destroy(key: string) {
  const slot = slots.get(key)
  if (!slot) return
  hide(slot)
  slot.cleanup()
  try {
    if (!slot.view.webContents.isDestroyed()) slot.view.webContents.close()
  } catch {}
  slots.delete(key)
  for (const [id, pending] of pendingPermissions) {
    if (pending.owner === slot.owner) {
      pending.resolve(false)
      pendingPermissions.delete(id)
    }
  }
}

function ensureSlot(owner: BrowserWindow, kind: BrowserKind = "browser") {
  const key = slotKey(owner, kind)
  const existing = slots.get(key)
  if (existing && existing.owner === owner && !owner.isDestroyed()) return existing
  if (existing) destroy(key)

  const view = new WebContentsView({
    webPreferences: {
      partition: browserPartition,
      preload: join(mainRoot, "../preload/browser-review.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
      backgroundThrottling: true,
    },
  })
  view.setBounds({ x: 0, y: 0, width: 0, height: 0 })
  view.webContents.setUserAgent(browserUserAgent)

  const cleanupHandlers: Array<() => void> = []
  const onState = () => {
    const slot = slots.get(key)
    if (slot) sendState(slot)
  }
  const onFailLoad = (_event: unknown, code: number, description: string, validatedURL: string) => {
    const slot = slots.get(key)
    if (slot) sendState(slot, `Load failed (${code}): ${description} — ${validatedURL}`)
  }
  view.webContents.on("did-start-loading", onState)
  view.webContents.on("did-stop-loading", onState)
  view.webContents.on("page-title-updated", onState)
  view.webContents.on("did-navigate", onState)
  view.webContents.on("did-navigate-in-page", onState)
  view.webContents.on("did-fail-load", onFailLoad)

  // Zoom and the right-click menu are the two things a browser view does not get
  // for free: Chromium reports the shortcut but nothing acts on it, and no context
  // menu is attached to a view at all.
  const onBeforeInput = (event: Electron.Event, input: Electron.Input) => {
    if (input.type !== "keyDown") return
    if (!(input.control || input.meta)) return
    const slot = slots.get(key)
    if (!slot) return
    const pressed = input.key.toLowerCase()
    if (pressed === "+" || pressed === "=") {
      event.preventDefault()
      zoomBy(slot, ZOOM_STEP)
      return
    }
    if (pressed === "-" || pressed === "_") {
      event.preventDefault()
      zoomBy(slot, -ZOOM_STEP)
      return
    }
    if (pressed === "0") {
      event.preventDefault()
      zoomTo(slot, 1)
    }
  }
  view.webContents.on("before-input-event", onBeforeInput)

  const onContextMenu = (_event: Electron.Event, params: Electron.ContextMenuParams) => {
    const slot = slots.get(key)
    if (!slot || slot.owner.isDestroyed()) return
    const contents = view.webContents
    const template: Electron.MenuItemConstructorOptions[] = [
      {
        label: "Back",
        enabled: contents.navigationHistory.canGoBack(),
        click: () => contents.navigationHistory.goBack(),
      },
      {
        label: "Forward",
        enabled: contents.navigationHistory.canGoForward(),
        click: () => contents.navigationHistory.goForward(),
      },
      { label: "Reload", click: () => contents.reload() },
      { type: "separator" },
      ...(params.isEditable
        ? [
            { label: "Cut", role: "cut" as const },
            { label: "Copy", role: "copy" as const },
            { label: "Paste", role: "paste" as const },
          ]
        : [{ label: "Copy", role: "copy" as const }]),
      { label: "Select all", role: "selectAll" as const },
      { type: "separator" },
      { label: "Zoom in", click: () => zoomBy(slot, ZOOM_STEP) },
      { label: "Zoom out", click: () => zoomBy(slot, -ZOOM_STEP) },
      { label: "Reset zoom", click: () => zoomTo(slot, 1) },
      { type: "separator" },
      ...(params.linkURL
        ? [{ label: "Copy link address", click: () => clipboard.writeText(params.linkURL) }]
        : []),
      {
        label: "Open in system browser",
        click: () => void shell.openExternal(params.linkURL || contents.getURL()),
      },
      { type: "separator" },
      {
        label: "Inspect element",
        click: () => contents.inspectElement(params.x, params.y),
      },
    ]
    Menu.buildFromTemplate(template).popup({ window: slot.owner })
  }
  view.webContents.on("context-menu", onContextMenu)
  const onDomReady = () => {
    const slot = slots.get(key)
    if (slot) view.webContents.send("browser-review-mode", slot.reviewMode)
  }
  const onIpcMessage = (_event: unknown, channel: string, payload?: unknown) => {
    const slot = slots.get(key)
    if (!slot || slot.owner.isDestroyed()) return
    if (channel === "browser-review-selection") {
      slot.owner.webContents.send("browser-review-selection", payload)
      return
    }
    if (channel === "browser-review-toggle") {
      slot.reviewMode = !slot.reviewMode
      view.webContents.send("browser-review-mode", slot.reviewMode)
      slot.owner.webContents.send("browser-review-mode-changed", slot.reviewMode)
      return
    }
    if (channel === "browser-review-mode-exit") {
      slot.reviewMode = false
      view.webContents.send("browser-review-mode", false)
      slot.owner.webContents.send("browser-review-mode-changed", false)
    }
  }
  view.webContents.on("dom-ready", onDomReady)
  view.webContents.on("ipc-message", onIpcMessage)
  cleanupHandlers.push(() => {
    view.webContents.off("did-start-loading", onState)
    view.webContents.off("did-stop-loading", onState)
    view.webContents.off("page-title-updated", onState)
    view.webContents.off("did-navigate", onState)
    view.webContents.off("did-navigate-in-page", onState)
    view.webContents.off("did-fail-load", onFailLoad)
    view.webContents.off("before-input-event", onBeforeInput)
    view.webContents.off("context-menu", onContextMenu)
    view.webContents.off("did-create-window", onDidCreateWindow)
    view.webContents.off("dom-ready", onDomReady)
    view.webContents.off("ipc-message", onIpcMessage)
  })

  // Sign-in flows open a popup — Google, GitHub, Microsoft and every OAuth provider
  // do. Denying the popup and handing the URL to the system browser sent the login
  // cookie to the wrong place, so the page in the panel never became signed in.
  // A real child window on the same partition keeps the cookie where the page can
  // see it and keeps `window.opener` intact for the post-login handshake.
  view.webContents.setWindowOpenHandler(({ url }) => {
    if (!/^https?:/i.test(url)) {
      void shell.openExternal(url)
      return { action: "deny" }
    }
    return {
      action: "allow",
      overrideBrowserWindowOptions: {
        width: 1024,
        height: 768,
        autoHideMenuBar: true,
        backgroundColor: "#000000",
        webPreferences: {
          partition: browserPartition,
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
        },
      },
    }
  })

  const onDidCreateWindow = ({ webContents }: { webContents: Electron.WebContents }) => {
    webContents.setUserAgent(browserUserAgent)
    webContents.setWindowOpenHandler(({ url }) => {
      if (!/^https?:/i.test(url)) {
        void shell.openExternal(url)
        return { action: "deny" }
      }
      return { action: "allow" }
    })
  }
  view.webContents.on("did-create-window", onDidCreateWindow)

  const cleanup = () => {
    for (const dispose of cleanupHandlers) dispose()
  }
  const slot: BrowserSlot = { kind, owner, view, visible: false, reviewMode: false, cleanup }
  slots.set(key, slot)
  owner.once("closed", () => destroy(key))
  return slot
}

export function registerBrowserIpcHandlers() {
  if (!app.isReady()) app.once("ready", browserSession)
  else browserSession()

  // A searched page opens in its own window, but on the browser's partition so the
  // login made in one window is the login the other window sees.
  ipcMain.handle("browser-open-window", (_event, url?: unknown) => {
    const target = typeof url === "string" ? normalizeUrl(url) : "https://www.google.com/"
    const window = new BrowserWindow({
      width: 1100,
      height: 800,
      autoHideMenuBar: true,
      backgroundColor: "#000000",
      webPreferences: {
        partition: browserPartition,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    })
    window.webContents.setUserAgent(browserUserAgent)
    window.webContents.setWindowOpenHandler(({ url: next }) => {
      if (!/^https?:/i.test(next)) {
        void shell.openExternal(next)
        return { action: "deny" }
      }
      return { action: "allow" }
    })
    void window.loadURL(target)
    return true
  })

  ipcMain.handle("browser-create", (event, url?: unknown, kind?: unknown) => {
    const slot = ensureSlot(ownerFromEvent(event), kindOf(kind))
    const target = typeof url === "string" ? normalizeUrl(url) : "https://www.google.com/"
    if (slot.view.webContents.getURL() !== target) void slot.view.webContents.loadURL(target)
    return true
  })

  ipcMain.handle("browser-navigate", (event, input: unknown, kind?: unknown) => {
    const slot = ensureSlot(ownerFromEvent(event), kindOf(kind))
    if (typeof input !== "string" || input.trim().length === 0) return false
    void slot.view.webContents.loadURL(normalizeUrl(input))
    return true
  })

  ipcMain.handle("browser-back", (event, kind?: unknown) => {
    const slot = ensureSlot(ownerFromEvent(event), kindOf(kind))
    if (!slot.view.webContents.navigationHistory.canGoBack()) return false
    slot.view.webContents.navigationHistory.goBack()
    return true
  })

  ipcMain.handle("browser-forward", (event, kind?: unknown) => {
    const slot = ensureSlot(ownerFromEvent(event), kindOf(kind))
    if (!slot.view.webContents.navigationHistory.canGoForward()) return false
    slot.view.webContents.navigationHistory.goForward()
    return true
  })

  ipcMain.handle("browser-reload", (event, kind?: unknown) => {
    const slot = ensureSlot(ownerFromEvent(event), kindOf(kind))
    slot.view.webContents.reload()
    return true
  })

  ipcMain.handle("browser-zoom", (event, direction: unknown, kind?: unknown) => {
    const slot = ensureSlot(ownerFromEvent(event), kindOf(kind))
    const value = String(direction ?? "")
    if (value === "in") zoomBy(slot, ZOOM_STEP)
    else if (value === "out") zoomBy(slot, -ZOOM_STEP)
    else if (value === "reset") zoomTo(slot, 1)
    else return false
    return true
  })

  ipcMain.handle("browser-stop", (event, kind?: unknown) => {
    const slot = ensureSlot(ownerFromEvent(event), kindOf(kind))
    slot.view.webContents.stop()
    return true
  })

  ipcMain.handle("browser-set-bounds", (event, bounds: unknown, kind?: unknown) => {
    const owner = ownerFromEvent(event)
    const input = bounds as Partial<BrowserBounds> | null
    if (!input || typeof input !== "object") return false
    const slot = ensureSlot(owner, kindOf(kind))
    const visible = input.visible === true
    if (!visible) {
      hide(slot)
      return true
    }
    const width = Number(input.width)
    const height = Number(input.height)
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
      hide(slot)
      return true
    }
    show(slot, {
      x: Number(input.x) || 0,
      y: Number(input.y) || 0,
      width,
      height,
      visible: true,
    })
    return true
  })

  ipcMain.handle("browser-get-state", (event, kind?: unknown) => {
    const slot = ensureSlot(ownerFromEvent(event), kindOf(kind))
    return readState(slot)
  })

  ipcMain.handle("browser-open-external", (event, kind?: unknown) => {
    const slot = ensureSlot(ownerFromEvent(event), kindOf(kind))
    const url = slot.view.webContents.getURL()
    if (url) void shell.openExternal(url)
    return true
  })

  ipcMain.handle("browser-permission-response", (event, response: unknown) => {
    const owner = ownerFromEvent(event)
    const input = response as { id?: unknown; allowed?: unknown } | null
    if (!input || typeof input.id !== "string") return false
    const pending = pendingPermissions.get(input.id)
    if (!pending || pending.owner !== owner) return false
    const allowed = input.allowed === true
    pending.resolve(allowed)
    pendingPermissions.delete(input.id)
    return true
  })

  ipcMain.handle("browser-set-review-mode", (event, value: unknown, kind?: unknown) => {
    const slot = ensureSlot(ownerFromEvent(event), kindOf(kind))
    const enabled = value === true
    slot.reviewMode = enabled
    slot.view.webContents.send("browser-review-mode", enabled)
    slot.owner.webContents.send("browser-review-mode-changed", enabled)
    return true
  })

  ipcMain.handle("browser-get-review-mode", (event, kind?: unknown) => {
    const slot = ensureSlot(ownerFromEvent(event), kindOf(kind))
    return slot.reviewMode
  })

  app.on("before-quit", () => {
    for (const key of [...slots.keys()]) destroy(key)
  })
}
