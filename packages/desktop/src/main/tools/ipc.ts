// Copyright (c) 2026 onelpawarai. All rights reserved.

import { BrowserWindow, ipcMain, shell } from "electron"

import type { ToolManager } from "./manager"

const CHANNEL = "tools:change"

/**
 * One broadcast per state change, sent to every window. The manager already
 * coalesces progress, so this stays cheap while a pack is downloading.
 */
export function registerToolsIpc(manager: ToolManager): void {
  const broadcast = (views: unknown) => {
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) window.webContents.send(CHANNEL, views)
    }
  }

  manager.on("change", broadcast)
  manager.on("installed", () => broadcast(manager.list()))

  ipcMain.handle("tools:list", () => manager.list())
  ipcMain.handle("tools:download", (_event, id: string) => {
    manager.download(id)
    return manager.list()
  })
  ipcMain.handle("tools:download-all", () => {
    manager.downloadAll()
    return manager.list()
  })
  ipcMain.handle("tools:cancel", (_event, id: string) => {
    manager.cancel(id)
    return manager.list()
  })
  ipcMain.handle("tools:remove", async (_event, id: string) => {
    await manager.remove(id)
    return manager.list()
  })
  ipcMain.handle("tools:open-folder", async () => {
    await shell.openPath(manager.root)
  })
  ipcMain.handle("tools:root", () => manager.root)
}
