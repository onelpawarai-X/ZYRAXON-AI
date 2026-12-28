// Copyright (c) 2026 onelpawarai. All rights reserved.

import { app } from "electron"
import log from "electron-log/main.js"
import { cpSync, existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { CHANNEL } from "./constants"
import { getStore } from "./store"

const TAURI_MIGRATED_KEY = "tauriMigrated"

const CHANNEL_ADOPTED_KEY = "channelDataAdopted"

// Each channel writes to appData/<app id>, so an install that moves from the dev
// build to the prod build would otherwise start with no settings, no sessions and
// no memory. Adopt the older channel's files once, newest channel first, and never
// overwrite a file the current channel already wrote.
const CHANNEL_APP_IDS: Record<string, string> = {
  dev: "ai.zyraxon.desktop.dev",
  beta: "ai.zyraxon.desktop.beta",
  prod: "ai.zyraxon.desktop",
}

// Chromium and Electron rebuild these on every launch; copying them would only
// carry stale caches, locks and logs into the new channel.
const TRANSIENT = new Set([
  "Cache",
  "Code Cache",
  "Crashpad",
  "DawnGraphiteCache",
  "DawnWebGPUCache",
  "GPUCache",
  "GrShaderCache",
  "Local State",
  "Local Storage",
  "Network",
  "Preferences",
  "Service Worker",
  "Session Storage",
  "ShaderCache",
  "SingletonCookie",
  "SingletonLock",
  "SingletonSocket",
  "WebStorage",
  "blob_storage",
  "databases",
  "logs",
  "sentry",
  "shared_proto_db",
])

function adoptChannelData() {
  const store = getStore()
  if (store.get(CHANNEL_ADOPTED_KEY)) return
  if (!app.isPackaged) return

  const current = app.getPath("userData")
  const candidates = Object.entries(CHANNEL_APP_IDS)
    .filter(([channel]) => channel !== CHANNEL)
    .map(([, id]) => join(app.getPath("appData"), id))
    .filter((dir) => dir !== current && existsSync(dir))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)

  if (candidates.length === 0) return

  log.log("channel migration: adopting data from", candidates)
  for (const dir of candidates) {
    for (const entry of readdirSync(dir)) {
      if (TRANSIENT.has(entry)) continue
      const dest = join(current, entry)
      if (existsSync(dest)) continue
      try {
        cpSync(join(dir, entry), dest, { recursive: true, force: false, errorOnExist: false })
      } catch (err) {
        log.warn("channel migration: could not copy", entry, err)
      }
    }
  }
  store.set(CHANNEL_ADOPTED_KEY, true)
}

// Resolve the directory where Tauri stored its .dat files for the given app identifier.
// Mirrors Tauri's AppLocalData / AppData resolution per OS.
function tauriDir(id: string) {
  switch (process.platform) {
    case "darwin":
      return join(homedir(), "Library", "Application Support", id)
    case "win32":
      return join(process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"), id)
    default:
      return join(process.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share"), id)
  }
}

// The Tauri app identifier changes between dev/beta/prod builds.
const TAURI_APP_IDS: Record<string, string> = {
  dev: "ai.zyraxon.desktop.dev",
  beta: "ai.zyraxon.desktop.beta",
  prod: "ai.zyraxon.desktop",
}
function tauriAppId() {
  return app.isPackaged ? TAURI_APP_IDS[CHANNEL] : "ai.zyraxon.desktop.dev"
}

// Migrate a single Tauri .dat file into the corresponding electron-store.
// `zyraxon.settings.dat` is special: it maps to the `zyraxon.settings` store
// (the electron-store name without the `.dat` extension). All other .dat files
// keep their full filename as the electron-store name so they match what the
// renderer already passes via IPC (e.g. `"default.dat"`, `"zyraxon.global.dat"`).
function migrateFile(datPath: string, filename: string) {
  let data: Record<string, unknown>
  try {
    data = JSON.parse(readFileSync(datPath, "utf-8"))
  } catch (err) {
    log.warn("tauri migration: failed to parse", filename, err)
    return
  }

  // zyraxon.settings.dat → the electron settings store ("zyraxon.settings").
  // All other .dat files keep their full filename as the store name so they match
  // what the renderer passes via IPC (e.g. "default.dat", "zyraxon.global.dat").
  const storeName = filename === "zyraxon.settings.dat" ? "zyraxon.settings" : filename
  const target = getStore(storeName)
  const migrated: string[] = []
  const skipped: string[] = []

  for (const [key, value] of Object.entries(data)) {
    // Don't overwrite values the user has already set in the Electron app.
    if (target.has(key)) {
      skipped.push(key)
      continue
    }
    target.set(key, value)
    migrated.push(key)
  }

  log.log("tauri migration: migrated", filename, "→", storeName, { migrated, skipped })
}

export function migrate() {
  adoptChannelData()

  if (getStore().get(TAURI_MIGRATED_KEY)) {
    log.log("tauri migration: already done, skipping")
    return
  }

  const dir = tauriDir(tauriAppId())
  log.log("tauri migration: starting", { dir })

  if (!existsSync(dir)) {
    log.log("tauri migration: no tauri data directory found, nothing to migrate")
    getStore().set(TAURI_MIGRATED_KEY, true)
    return
  }

  for (const filename of readdirSync(dir)) {
    if (!filename.endsWith(".dat")) continue
    migrateFile(join(dir, filename), filename)
  }

  log.log("tauri migration: complete")
  getStore().set(TAURI_MIGRATED_KEY, true)
}
