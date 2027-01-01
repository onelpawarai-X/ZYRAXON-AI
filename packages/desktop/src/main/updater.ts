// Copyright (c) 2027 onelpawarai. All rights reserved.

import { existsSync } from "node:fs"
import path from "node:path"
import { app, dialog } from "electron"
import pkg from "electron-updater"
import { UPDATER_ENABLED } from "./constants"
import { createUpdaterController, type UpdaterReadyRecord } from "./updater-controller"
import { getLogger } from "./logging"
import { releaseDownloadUrl } from "./release-check"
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
  // A downloaded update used to wait for a button that a closed window never
  // pressed, so the next launch was still the old build. Installing on quit is
  // what makes an update land without the user doing anything.
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.disableWebInstaller = true
  logger.log("auto updater configured", {
    channel: autoUpdater.channel,
    allowPrerelease: autoUpdater.allowPrerelease,
    allowDowngrade: autoUpdater.allowDowngrade,
    autoInstallOnAppQuit: autoUpdater.autoInstallOnAppQuit,
    currentVersion: app.getVersion(),
  })

  // A packaged build reads `app-update.yml` out of its resources. When a release
  // ships without that file electron-updater has no feed at all and every check
  // answers "no update" without an error, which is exactly what an installed app
  // showed: no banner, no download, nothing. The feed is therefore always named
  // here, from the official repository, so a check never depends on whether the
  // file was bundled and never points anywhere but GitHub.
  if (app.isPackaged) {
    const config = path.join(process.resourcesPath, "app-update.yml")
    autoUpdater.setFeedURL({
      provider: "github",
      owner: "onelpawarai-X",
      repo: "ZYRAXON-AI",
      releaseType: "release",
    })
    logger.log("auto updater feed set from code", { exists: existsSync(config), config })
  }

  // The GitHub provider resolves the newest release through the Atom feed and
  // then reads `latest.yml` out of it, which is two answers that can disagree
  // with the release the app is actually offered. Once GitHub has named a
  // version, the feed is pinned to that release's own directory, so the check
  // reads that release's `latest.yml` directly and cannot land on an older one.
  const pinRelease = (version: string) => {
    const url = releaseDownloadUrl(version)
    autoUpdater.setFeedURL({ provider: "generic", url, channel: "latest" })
    logger.log("auto updater feed pinned to release", { version, url })
  }

  autoUpdater.on("error", (error) => {
    logger.log("auto updater error", { message: error instanceof Error ? error.message : String(error) })
  })
  autoUpdater.on("checking-for-update", () => logger.log("auto updater is checking"))
  autoUpdater.on("update-available", (info) => logger.log("auto updater found a release", { version: info.version }))
  autoUpdater.on("update-not-available", () => logger.log("auto updater: current build is the newest"))
  autoUpdater.on("download-progress", (progress) =>
    logger.log("auto updater download", {
      percent: Math.round(progress.percent),
      transferred: progress.transferred,
      total: progress.total,
    }),
  )
  autoUpdater.on("update-downloaded", (info) =>
    logger.log("auto updater downloaded the release; it installs on quit", { version: info.version }),
  )

  const store = getStore("zyraxon.updater")
  const controller = createUpdaterController({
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

  return Object.assign(controller, {
    /** Pins the feed to one release and checks it. The manual button and the
     *  daily check both come through here, so neither depends on the provider
     *  guessing which release is newest. */
    checkRelease(version: string) {
      pinRelease(version)
      return controller.check()
    },
  })
}

export async function showUpdaterDialog(
  controller: ReturnType<typeof setupAutoUpdater>,
  alertOnFail: boolean,
  refresh?: () => Promise<unknown>,
) {
  // A manual check asks GitHub which release exists before the updater is
  // asked, so the button answers the same way the daily check does.
  if (refresh) await refresh()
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
