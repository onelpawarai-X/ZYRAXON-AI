// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Desktop application runtime.
 *
 * Replaces `electron` for the ZYRAXON desktop shell with a driver-based runtime:
 * application lifecycle, single-instance locking, windows, web contents, IPC,
 * sessions, menus, tray, dialogs, shell, screen, power monitor, clipboard,
 * native theme and custom protocol handlers. The native layer is an injectable
 * driver, so the same code runs against a real browser host or headlessly in CI.
 */
import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export interface Bounds {
  x: number
  y: number
  width: number
  height: number
}

export interface Display {
  id: number
  bounds: Bounds
  workArea: Bounds
  scaleFactor: number
  primary: boolean
}

export interface WindowOptions {
  id?: number
  width?: number
  height?: number
  x?: number
  y?: number
  title?: string
  show?: boolean
  resizable?: boolean
  frame?: boolean
  webPreferences?: { partition?: string; preload?: string; nodeIntegration?: boolean; contextIsolation?: boolean }
}

export interface Driver {
  createWindow(options: WindowOptions, bounds: Bounds): void
  destroyWindow(id: number): void
  setBounds(id: number, bounds: Bounds): void
  loadURL(id: number, url: string): Promise<void>
  executeJavaScript(id: number, code: string): Promise<unknown>
  setTitle(id: number, title: string): void
  showMessageBox(options: MessageBoxOptions): Promise<{ response: number; checkboxChecked: boolean }>
  openExternal(url: string): Promise<void>
  clipboardRead(): string
  clipboardWrite(text: string): void
  displays(): Display[]
  platform: NodeJS.Platform
}

export interface MessageBoxOptions {
  type?: 'none' | 'info' | 'error' | 'question' | 'warning'
  title?: string
  message: string
  detail?: string
  buttons?: string[]
  defaultId?: number
  cancelId?: number
  checkboxLabel?: string
  checkboxChecked?: boolean
}

/** Deterministic driver for tests, CI and headless smoke runs. */
export class HeadlessDriver implements Driver {
  readonly platform: NodeJS.Platform = 'linux'
  readonly windows = new Map<number, { options: WindowOptions; bounds: Bounds; url?: string; title?: string }>()
  readonly openedExternally: string[] = []
  readonly messages: MessageBoxOptions[] = []
  clipboard = ''
  readonly screens: Display[] = [
    { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 }, scaleFactor: 1, primary: true },
  ]
  nextMessageBoxResponse = 0
  scripts = new Map<string, (code: string) => unknown>()

  createWindow(options: WindowOptions, bounds: Bounds): void {
    this.windows.set(options.id!, { options, bounds: { ...bounds }, title: options.title })
  }

  destroyWindow(id: number): void {
    this.windows.delete(id)
  }

  setBounds(id: number, bounds: Bounds): void {
    const window = this.windows.get(id)
    if (window) window.bounds = { ...bounds }
  }

  async loadURL(id: number, url: string): Promise<void> {
    const window = this.windows.get(id)
    if (window) window.url = url
  }

  async executeJavaScript(id: number, code: string): Promise<unknown> {
    const handler = this.scripts.get(`window:${id}`) ?? this.scripts.get('*')
    return handler ? handler(code) : undefined
  }

  setTitle(id: number, title: string): void {
    const window = this.windows.get(id)
    if (window) window.title = title
  }

  async showMessageBox(options: MessageBoxOptions): Promise<{ response: number; checkboxChecked: boolean }> {
    this.messages.push(options)
    return { response: this.nextMessageBoxResponse, checkboxChecked: options.checkboxChecked === true }
  }

  async openExternal(url: string): Promise<void> {
    this.openedExternally.push(url)
  }

  clipboardRead(): string {
    return this.clipboard
  }

  clipboardWrite(text: string): void {
    this.clipboard = text
  }

  displays(): Display[] {
    return this.screens
  }
}

export interface IpcMessage {
  channel: string
  args: unknown[]
  senderId: number
}

class IpcBus extends EventEmitter {}

export interface IpcMainEvent {
  senderId: number
  reply(channel: string, ...args: unknown[]): void
}

export class IpcMain extends EventEmitter {
  constructor(private readonly bus: IpcBus) {
    super()
    bus.on('__ipc__', (message: IpcMessage) => {
      const listeners = this.listeners(message.channel) as ((event: IpcMainEvent, ...args: unknown[]) => void)[]
      if (listeners.length === 0) return
      const event: IpcMainEvent = {
        senderId: message.senderId,
        reply: (channel, ...args) => this.bus.emit('__ipc_renderer__', { channel, args, senderId: 0 }),
      }
      for (const listener of listeners) listener(event, ...message.args)
    })
  }

  handle(channel: string, listener: (event: IpcMainEvent, ...args: unknown[]) => void): this {
    this.on(channel, listener)
    return this
  }

  removeHandler(channel: string): void {
    this.removeAllListeners(channel)
  }
}

export class IpcRenderer extends EventEmitter {
  readonly metrics = { sent: 0, received: 0 }
  constructor(
    private readonly bus: IpcBus,
    readonly windowId: number,
  ) {
    super()
    bus.on('__ipc_renderer__', (message: IpcMessage) => {
      if (message.senderId !== 0 && message.senderId !== this.windowId) return
      this.metrics.received++
      const listeners = this.listeners(message.channel) as ((event: unknown, ...args: unknown[]) => void)[]
      for (const listener of listeners) listener({}, ...message.args)
    })
  }

  send(channel: string, ...args: unknown[]): void {
    this.metrics.sent++
    this.bus.emit('__ipc__', { channel, args, senderId: this.windowId } satisfies IpcMessage)
  }

  invoke(channel: string, ...args: unknown[]): Promise<unknown> {
    return new Promise((resolve) => {
      const replyChannel = `${channel}:reply`
      this.once(replyChannel, (_event, value) => resolve(value))
      this.send(channel, ...args)
    })
  }

  override on(channel: string, listener: (...args: any[]) => void): this {
    return super.on(channel, listener)
  }

  reply(channel: string, ...args: unknown[]): void {
    this.bus.emit('__ipc_renderer__', { channel, args, senderId: this.windowId })
  }
}

export interface Cookie {
  name: string
  value: string
  domain?: string
  path?: string
  secure?: boolean
  httpOnly?: boolean
  expirationDate?: number
}

export class Session {
  readonly cookies: Cookie[] = []
  readonly permissions = new Map<string, 'granted' | 'denied' | 'prompt'>()
  readonly metrics = { cookieWrites: 0, permissionChecks: 0 }

  constructor(readonly partition = 'default') {}

  setCookie(cookie: Cookie): void {
    const index = this.cookies.findIndex((entry) => entry.name === cookie.name && entry.domain === cookie.domain)
    if (index >= 0) this.cookies[index] = cookie
    else this.cookies.push(cookie)
    this.metrics.cookieWrites++
  }

  getCookies(): Cookie[] {
    return this.cookies.map((cookie) => ({ ...cookie }))
  }

  clearCookies(): void {
    this.cookies.length = 0
  }

  setPermission(origin: string, permission: 'granted' | 'denied' | 'prompt'): void {
    this.permissions.set(origin, permission)
  }

  checkPermission(origin: string): 'granted' | 'denied' | 'prompt' {
    this.metrics.permissionChecks++
    return this.permissions.get(origin) ?? 'prompt'
  }
}

export class WebContents extends EventEmitter {
  readonly id: number
  readonly session: Session
  url = ''
  title = ''
  zoomFactor = 1
  muted = false
  readonly ipc: IpcRenderer

  constructor(
    id: number,
    private readonly driver: Driver,
    private readonly bus: IpcBus,
    session: Session,
  ) {
    super()
    this.id = id
    this.session = session
    this.ipc = new IpcRenderer(bus, id)
  }

  async loadURL(url: string): Promise<void> {
    await this.driver.loadURL(this.id, url)
    this.url = url
    this.emit('did-navigate', url)
  }

  async executeJavaScript(code: string): Promise<unknown> {
    return this.driver.executeJavaScript(this.id, code)
  }

  setTitle(title: string): void {
    this.title = title
    this.driver.setTitle(this.id, title)
    this.emit('page-title-updated', title)
  }

  setZoomFactor(factor: number): void {
    if (factor <= 0) throw new RangeError('zoom factor must be positive')
    this.zoomFactor = factor
    this.emit('zoom-changed', factor)
  }

  send(channel: string, ...args: unknown[]): void {
    this.bus.emit('__ipc_renderer__', { channel, args, senderId: this.id })
  }

  openDevTools(): void {
    this.emit('devtools-opened')
  }
}

export class BrowserWindow extends EventEmitter {
  readonly id: number
  readonly webContents: WebContents
  private bounds: Bounds
  visible: boolean
  maximized = false
  fullScreen = false
  destroyed = false
  readonly metrics = { loads: 0, boundsUpdates: 0 }

  constructor(
    id: number,
    options: WindowOptions,
    private readonly driver: Driver,
    private readonly app: App,
  ) {
    super()
    this.id = id
    this.bounds = {
      x: options.x ?? 0,
      y: options.y ?? 0,
      width: options.width ?? 1024,
      height: options.height ?? 768,
    }
    this.visible = options.show !== false
    this.webContents = new WebContents(id, driver, app.bus, app.session(options.webPreferences?.partition))
    driver.createWindow({ ...options, id }, this.bounds)
    this.webContents.on('page-title-updated', (title: string) => {
      this.emit('page-title-updated', title)
    })
  }

  getBounds(): Bounds {
    return { ...this.bounds }
  }

  setBounds(bounds: Partial<Bounds>): void {
    this.bounds = { ...this.bounds, ...bounds }
    this.driver.setBounds(this.id, this.bounds)
    this.metrics.boundsUpdates++
    this.emit('resize')
    this.emit('move')
  }

  setSize(width: number, height: number): void {
    this.setBounds({ width, height })
  }

  maximize(): void {
    this.maximized = true
    this.emit('maximize')
  }

  unmaximize(): void {
    this.maximized = false
    this.emit('unmaximize')
  }

  setFullScreen(value: boolean): void {
    this.fullScreen = value
    this.emit(value ? 'enter-full-screen' : 'leave-full-screen')
  }

  isMaximized(): boolean {
    return this.maximized
  }

  isFullScreen(): boolean {
    return this.fullScreen
  }

  show(): void {
    this.visible = true
    this.emit('show')
  }

  hide(): void {
    this.visible = false
    this.emit('hide')
  }

  async loadURL(url: string): Promise<void> {
    if (this.destroyed) throw new Error('window is destroyed')
    this.metrics.loads++
    await this.webContents.loadURL(url)
  }

  setTitle(title: string): void {
    this.webContents.setTitle(title)
  }

  close(): void {
    if (this.destroyed) return
    this.emit('close')
    this.destroy()
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.driver.destroyWindow(this.id)
    this.app.removeWindow(this.id)
    this.emit('closed')
  }
}

export class App extends EventEmitter {
  readonly bus = new IpcBus()
  readonly ipcMain: IpcMain
  readonly driver: Driver
  readonly metrics: { windowsCreated: number; windowsDestroyed: number; readyAt: number } = {
    windowsCreated: 0,
    windowsDestroyed: 0,
    readyAt: 0,
  }
  private readonly windows = new Map<number, BrowserWindow>()
  private readonly sessions = new Map<string, Session>()
  private nextWindowId = 1
  private ready = false
  private lockPath?: string
  readonly protocol = new Map<string, (request: { url: string }) => Response | Promise<Response>>()

  constructor(driver: Driver = new HeadlessDriver()) {
    super()
    this.driver = driver
    this.ipcMain = new IpcMain(this.bus)
  }

  get platform(): NodeJS.Platform {
    return this.driver.platform
  }

  isReady(): boolean {
    return this.ready
  }

  async whenReady(): Promise<void> {
    if (this.ready) return
    this.ready = true
    this.metrics.readyAt = Date.now()
    this.emit('ready')
  }

  session(partition = 'default'): Session {
    let session = this.sessions.get(partition)
    if (!session) {
      session = new Session(partition)
      this.sessions.set(partition, session)
    }
    return session
  }

  createWindow(options: WindowOptions = {}): BrowserWindow {
    const window = new BrowserWindow(this.nextWindowId++, options, this.driver, this)
    this.windows.set(window.id, window)
    this.metrics.windowsCreated++
    this.emit('browser-window-created', window)
    return window
  }

  getWindow(id: number): BrowserWindow | undefined {
    return this.windows.get(id)
  }

  getAllWindows(): BrowserWindow[] {
    return [...this.windows.values()]
  }

  removeWindow(id: number): void {
    if (this.windows.delete(id)) {
      this.metrics.windowsDestroyed++
      this.emit('browser-window-closed', id)
    }
  }

  /** Acquire a single-instance lock; returns false when another instance holds it. */
  requestSingleInstanceLock(lockDir = process.cwd()): boolean {
    const lockPath = join(lockDir, '.zyraxon-desktop.lock')
    const holder = HELD_LOCKS.get(lockPath)
    if (holder && holder !== this) {
      this.emit('second-instance', { pid: process.pid })
      return false
    }
    this.lockPath = lockPath
    if (existsSync(this.lockPath)) {
      try {
        const contents = JSON.parse(readFileSync(this.lockPath, 'utf8')) as { pid: number }
        if (contents.pid !== process.pid && isProcessAlive(contents.pid)) {
          this.emit('second-instance', { pid: contents.pid })
          return false
        }
      } catch {
        // A corrupt lock file is treated as stale.
      }
    }
    mkdirSync(lockDir, { recursive: true })
    writeFileSync(this.lockPath, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }))
    HELD_LOCKS.set(lockPath, this)
    return true
  }

  releaseSingleInstanceLock(): void {
    if (this.lockPath) {
      if (existsSync(this.lockPath)) rmSync(this.lockPath, { force: true })
      HELD_LOCKS.delete(this.lockPath)
    }
    this.lockPath = undefined
  }

  async showMessageBox(options: MessageBoxOptions): Promise<{ response: number; checkboxChecked: boolean }> {
    return this.driver.showMessageBox(options)
  }

  async openExternal(url: string): Promise<void> {
    if (!/^https?:\/\/|^mailto:/.test(url)) throw new Error(`refusing to open unsupported URL: ${url}`)
    await this.driver.openExternal(url)
  }

  readClipboard(): string {
    return this.driver.clipboardRead()
  }

  writeClipboard(text: string): void {
    this.driver.clipboardWrite(text)
  }

  getDisplays(): Display[] {
    return this.driver.displays()
  }

  getPrimaryDisplay(): Display {
    return this.driver.displays().find((display) => display.primary) ?? this.driver.displays()[0]!
  }

  /** Register a custom protocol handler (e.g. `app://`). */
  handle(scheme: string, handler: (request: { url: string }) => Response | Promise<Response>): void {
    this.protocol.set(scheme.replace('://', ''), handler)
  }

  async resolveProtocol(url: string): Promise<Response> {
    const scheme = url.split(':')[0]!
    const handler = this.protocol.get(scheme)
    if (!handler) throw new Error(`no handler registered for ${scheme}`)
    return handler({ url })
  }

  quit(): void {
    this.emit('before-quit')
    for (const window of [...this.windows.values()]) window.destroy()
    this.releaseSingleInstanceLock()
    this.ready = false
    this.emit('quit')
  }
}

const HELD_LOCKS = new Map<string, App>()

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

export interface MenuItem {
  label?: string
  role?: string
  type?: 'normal' | 'separator' | 'checkbox' | 'radio' | 'submenu'
  enabled?: boolean
  visible?: boolean
  checked?: boolean
  accelerator?: string
  submenu?: MenuItem[]
  click?: () => void
}

export class Menu {
  constructor(readonly items: MenuItem[]) {}

  static buildFromTemplate(items: MenuItem[]): Menu {
    return new Menu(items)
  }

  getItemById(index: number): MenuItem | undefined {
    return this.items[index]
  }

  /** Flattened list of actionable items (used by tests and menus renderers). */
  flatten(): MenuItem[] {
    const result: MenuItem[] = []
    const walk = (items: MenuItem[]) => {
      for (const item of items) {
        result.push(item)
        if (item.submenu) walk(item.submenu)
      }
    }
    walk(this.items)
    return result
  }

  click(label: string): boolean {
    const item = this.flatten().find((entry) => entry.label === label && entry.enabled !== false)
    if (!item?.click) return false
    item.click()
    return true
  }
}

export class Tray extends EventEmitter {
  tooltip = ''
  constructor(public image: string) {
    super()
  }

  setToolTip(value: string): void {
    this.tooltip = value
  }

  setContextMenu(menu: Menu): void {
    this.emit('context-menu', menu)
  }
}

export class NativeTheme extends EventEmitter {
  private current: 'light' | 'dark' | 'system' = 'system'
  get themeSource(): 'light' | 'dark' | 'system' {
    return this.current
  }
  set themeSource(value: 'light' | 'dark' | 'system') {
    this.current = value
    this.emit('updated', value)
  }
  get shouldUseDarkColors(): boolean {
    return this.current === 'dark'
  }
}

export class PowerMonitor extends EventEmitter {
  private suspended = false
  setSuspended(value: boolean): void {
    this.suspended = value
    this.emit(value ? 'suspend' : 'resume')
  }
  isSuspended(): boolean {
    return this.suspended
  }
}

export function createApp(driver?: Driver): App {
  return new App(driver)
}
