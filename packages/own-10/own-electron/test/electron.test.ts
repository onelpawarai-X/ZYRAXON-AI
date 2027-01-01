// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  App,
  BrowserWindow,
  HeadlessDriver,
  Menu,
  NativeTheme,
  PowerMonitor,
  Session,
  Tray,
  createApp,
} from '../src/index.ts'

const dirs: string[] = []
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
})

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'own-electron-'))
  dirs.push(dir)
  return dir
}

describe('app lifecycle', () => {
  test('emits ready once and tracks state', async () => {
    const app = createApp()
    expect(app.isReady()).toBe(false)
    const events: string[] = []
    app.on('ready', () => events.push('ready'))
    await app.whenReady()
    await app.whenReady()
    expect(app.isReady()).toBe(true)
    expect(events).toEqual(['ready'])
    expect(app.metrics.readyAt).toBeGreaterThan(0)
  })

  test('creates and destroys windows', async () => {
    const app = createApp()
    const window = app.createWindow({ title: 'Main', width: 800, height: 600 })
    expect(app.getAllWindows()).toHaveLength(1)
    expect(window.getBounds()).toEqual({ x: 0, y: 0, width: 800, height: 600 })
    window.setBounds({ width: 1200 })
    expect(window.getBounds().width).toBe(1200)
    expect(window.metrics.boundsUpdates).toBe(1)
    await window.loadURL('app://index.html')
    expect(window.webContents.url).toBe('app://index.html')
    window.close()
    expect(app.getAllWindows()).toHaveLength(0)
    expect(app.metrics.windowsCreated).toBe(1)
    expect(app.metrics.windowsDestroyed).toBe(1)
    expect(() => window.loadURL('app://x')).toThrow('destroyed')
  })

  test('single instance lock is exclusive and stale locks are reclaimed', () => {
    const dir = tempDir()
    const first = createApp()
    expect(first.requestSingleInstanceLock(dir)).toBe(true)
    expect(existsSync(join(dir, '.zyraxon-desktop.lock'))).toBe(true)

    const second = createApp()
    const notified: unknown[] = []
    second.on('second-instance', (event) => notified.push(event))
    expect(second.requestSingleInstanceLock(dir)).toBe(false)
    expect(notified).toHaveLength(1)

    first.releaseSingleInstanceLock()
    expect(second.requestSingleInstanceLock(dir)).toBe(true)
    second.releaseSingleInstanceLock()
  })

  test('quit destroys windows and releases the lock', () => {
    const dir = tempDir()
    const app = createApp()
    app.requestSingleInstanceLock(dir)
    app.createWindow()
    const events: string[] = []
    app.on('before-quit', () => events.push('before-quit'))
    app.on('quit', () => events.push('quit'))
    app.quit()
    expect(app.getAllWindows()).toHaveLength(0)
    expect(events).toEqual(['before-quit', 'quit'])
    expect(existsSync(join(dir, '.zyraxon-desktop.lock'))).toBe(false)
  })
})

describe('ipc', () => {
  test('routes messages from renderer to main and back', async () => {
    const app = createApp()
    const window = app.createWindow()
    const received: unknown[] = []
    app.ipcMain.handle('ping', (event, value) => {
      received.push(value)
      event.reply('pong', 'ok')
    })
    const reply = new Promise<unknown>((resolve) => window.webContents.ipc.once('pong', (_event, value) => resolve(value)))
    window.webContents.ipc.send('ping', 42)
    expect(await reply).toBe('ok')
    expect(received).toEqual([42])
    expect(window.webContents.ipc.metrics.sent).toBe(1)
  })

  test('invoke resolves with the main reply', async () => {
    const app = createApp()
    const window = app.createWindow()
    app.ipcMain.handle('echo', (event, value) => event.reply('echo:reply', value))
    expect(await window.webContents.ipc.invoke('echo', 'hello')).toBe('hello')
  })

  test('main can push events to a window', () => {
    const app = createApp()
    const window = app.createWindow()
    const seen: unknown[] = []
    window.webContents.ipc.on('update', (_event, value) => seen.push(value))
    window.webContents.send('update', 1)
    expect(seen).toEqual([1])
  })
})

describe('sessions and displays', () => {
  test('stores cookies per partition and checks permissions', () => {
    const app = createApp()
    const session = app.session('persist:main')
    expect(session).toBe(app.session('persist:main'))
    session.setCookie({ name: 'token', value: 'abc', domain: 'example.com' })
    session.setCookie({ name: 'token', value: 'def', domain: 'example.com' })
    expect(session.getCookies()).toEqual([{ name: 'token', value: 'def', domain: 'example.com' }])
    expect(session.checkPermission('app://main')).toBe('prompt')
    session.setPermission('app://main', 'granted')
    expect(session.checkPermission('app://main')).toBe('granted')
    session.clearCookies()
    expect(session.getCookies()).toEqual([])
    expect(session.metrics.cookieWrites).toBe(2)
  })

  test('exposes displays from the driver', () => {
    const driver = new HeadlessDriver()
    driver.screens.push({ id: 2, bounds: { x: 1920, y: 0, width: 1280, height: 720 }, workArea: { x: 1920, y: 0, width: 1280, height: 700 }, scaleFactor: 2, primary: false })
    const app = createApp(driver)
    expect(app.getDisplays()).toHaveLength(2)
    expect(app.getPrimaryDisplay().id).toBe(1)
  })
})

describe('native surfaces', () => {
  test('dialogs, shell, clipboard and protocols', async () => {
    const driver = new HeadlessDriver()
    driver.nextMessageBoxResponse = 1
    const app = createApp(driver)
    const result = await app.showMessageBox({ message: 'Sure?', buttons: ['No', 'Yes'] })
    expect(result.response).toBe(1)
    expect(driver.messages[0]!.message).toBe('Sure?')

    await app.openExternal('https://example.com')
    expect(driver.openedExternally).toEqual(['https://example.com'])
    await expect(app.openExternal('file:///etc/passwd')).rejects.toThrow('refusing to open')

    app.writeClipboard('copied')
    expect(app.readClipboard()).toBe('copied')

    app.handle('app://', async (request) => new Response(`served ${request.url}`, { status: 200 }))
    const response = await app.resolveProtocol('app://index.html')
    expect(await response.text()).toBe('served app://index.html')
    await expect(app.resolveProtocol('other://x')).rejects.toThrow('no handler')
  })

  test('menus, tray, theme and power monitor', () => {
    const menu = Menu.buildFromTemplate([
      { label: 'File', submenu: [{ label: 'Quit', click: () => undefined }] },
      { label: 'Help', enabled: false, click: () => undefined },
    ])
    expect(menu.flatten()).toHaveLength(3)
    expect(menu.click('Help')).toBe(false)
    expect(menu.click('Quit')).toBe(true)

    const tray = new Tray('icon.png')
    tray.setToolTip('ZYRAXON')
    expect(tray.tooltip).toBe('ZYRAXON')
    const menus: unknown[] = []
    tray.on('context-menu', (value) => menus.push(value))
    tray.setContextMenu(menu)
    expect(menus).toHaveLength(1)

    const theme = new NativeTheme()
    const updates: string[] = []
    theme.on('updated', (value) => updates.push(value as string))
    theme.themeSource = 'dark'
    expect(theme.shouldUseDarkColors).toBe(true)
    expect(updates).toEqual(['dark'])

    const power = new PowerMonitor()
    power.setSuspended(true)
    expect(power.isSuspended()).toBe(true)
  })

  test('web contents title and zoom propagate', () => {
    const driver = new HeadlessDriver()
    const app = new App(driver)
    const window = app.createWindow()
    window.setTitle('ZYRAXON')
    expect(driver.windows.get(window.id)!.title).toBe('ZYRAXON')
    window.webContents.setZoomFactor(1.5)
    expect(window.webContents.zoomFactor).toBe(1.5)
    expect(() => window.webContents.setZoomFactor(0)).toThrow(RangeError)
    window.webContents.openDevTools()
    window.maximize()
    window.setFullScreen(true)
    expect(window.isMaximized()).toBe(true)
    expect(window.isFullScreen()).toBe(true)
    window.unmaximize()
    expect(window.isMaximized()).toBe(false)
  })

  test('sessions are shared by partition name', () => {
    const session = new Session('persist:x')
    expect(session.partition).toBe('persist:x')
    expect(session.metrics.permissionChecks).toBe(0)
  })
})
