// Copyright (c) 2026 onelpawarai. All rights reserved.

import { existsSync } from "node:fs"
import path from "node:path"
import { app, dialog } from "electron"
import pkg from "electron-updater"
import { UPDATER_ENABLED } from "./constants"
import { createUpdaterController, type UpdaterReadyRecord } from "./updater-controller"
import { getLogger } from "./logging"
import { getStore } from "./store"
import { setAppQuitting } from "./windows"

const { autoUpdater } = pkg
const key = "ready"

export function setupAutoUpdater(stop: () => Promise<void>) {
  const logger = getLogger()
  autoUpdater.logger = logger
  autoUpdater.channel = "latest"
  autoUpdater.allowPrerelease = false
  autoUpdater.allowDowngrade = true
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = false
  autoUpdater.disableWebInstaller = true
  logger.log("auto updater configured", {
    channel: autoUpdater.channel,
    allowPrerelease: autoUpdater.allowPrerelease,
    allowDowngrade: autoUpdater.allowDowngrade,
    currentVersion: app.getVersion(),
  })

  // A packaged build reads `app-update.yml` out of its resources. When a release
  // ships without that file electron-updater has no feed at all and every check
  // answers "no update" without an error, which is exactly what an installed app
  // showed: no banner, no download, nothing. Naming the release feed here makes
  // the check independent of whether the file was bundled.
  if (app.isPackaged) {
    const config = path.join(process.resourcesPath, "app-update.yml")
    if (!existsSync(config)) {
      autoUpdater.setFeedURL({
        provider: "github",
        owner: "onelpawarai-X",
        repo: "ZYRAXON-AI",
        releaseType: "release",
      })
      logger.log("auto updater feed set from code", { reason: "app-update.yml missing", config })
    }
  }

  autoUpdater.on("error", (error) => {
    logger.log("auto updater error", { message: error instanceof Error ? error.message : String(error) })
  })
  autoUpdater.on("update-available", (info) => logger.log("auto updater found a release", { version: info.version }))
  autoUpdater.on("update-not-available", () => logger.log("auto updater: current build is the newest"))

  const store = getStore("zyraxon.updater")
  return createUpdaterController({
    enabled: UPDATER_ENABLED,
    currentVersion: app.getVersion(),
    backend: {
      // No fixed time limit on either step. A 15 second cap on the check made a slow
      // GitHub answer read as "no update", and a 5 minute cap on the download killed
      // every download on a slow connection; both ends are real errors from the
      // network itself, so they are left to it.
      checkForUpdates: () => autoUpdater.checkForUpdates(),
      downloadUpdate: () => autoUpdater.downloadUpdate(),
      quitAndInstall: () => {
        setAppQuitting()
        try {
          autoUpdater.quitAndInstall()
        } catch (error) {
          setAppQuitting(false)
          throw error
        }
      },
    },
    persistence: {
      get() {
        const value = store.get(key)
        if (!value || typeof value !== "object" || !("version" in value) || typeof value.version !== "string") return
        return { version: value.version } satisfies UpdaterReadyRecord
      },
      set: (value) => store.set(key, value),
      clear: () => store.delete(key),
    },
    stop,
    log: (message, data) => logger.log(message, data),
  })
}

export async function showUpdaterDialog(controller: ReturnType<typeof setupAutoUpdater>, alertOnFail: boolean) {
  const state = await controller.check()
  if (state.status === "error") {
    if (!alertOnFail) return
    await dialog.showMessageBox({ type: "error", message: "Update check failed.", title: "Update Error" })
    return
  }
  if (state.status === "up-to-date") {
    if (!alertOnFail) return
    await dialog.showMessageBox({ type: "info", message: "You're up to date.", title: "No Updates" })
    return
  }
  if (state.status !== "ready") return

  const response = await dialog.showMessageBox({
    type: "info",
    message: `Update ${state.version} downloaded. Restart now?`,
    title: "Update Ready",
    buttons: ["Restart", "Later"],
    defaultId: 0,
    cancelId: 1,
  })
  if (response.response === 0) await controller.install()
}
