// Copyright (c) 2026 onelpawarai. All rights reserved.

import { randomBytes } from "node:crypto"
import { networkInterfaces } from "node:os"
import { ipcMain } from "electron"
import { getStore } from "./store"

const KEY = "remoteAccess"
const DEFAULT_PORT = 4747

type Stored = { enabled: boolean; port: number; token: string }

export type RemoteAccessState = {
  enabled: boolean
  port: number
  token: string
  addresses: string[]
  /** true when the running server already matches the saved setting */
  active: boolean
}

export function readRemoteAccess(): Stored {
  const raw = getStore().get(KEY) as Partial<Stored> | undefined
  const port = Number.isInteger(raw?.port) && raw!.port! > 1023 && raw!.port! < 65536 ? raw!.port! : DEFAULT_PORT
  return {
    enabled: raw?.enabled === true,
    port,
    token: typeof raw?.token === "string" && raw.token.length >= 24 ? raw.token : randomBytes(24).toString("hex"),
  }
}

function write(next: Stored) {
  getStore().set(KEY, next)
}

function lanAddresses() {
  const out: string[] = []
  for (const list of Object.values(networkInterfaces())) {
    for (const item of list ?? []) {
      if (item.family === "IPv4" && !item.internal) out.push(item.address)
    }
  }
  return out
}

export function registerRemoteAccessIpc(input: { relaunch: () => void; runningEnabled: boolean }) {
  const state = (): RemoteAccessState => {
    const saved = readRemoteAccess()
    return { ...saved, addresses: lanAddresses(), active: saved.enabled === input.runningEnabled }
  }
  ipcMain.handle("remote-access:get", () => state())
  ipcMain.handle("remote-access:set", (_event, patch: { enabled?: boolean; rotate?: boolean; port?: number }) => {
    const saved = readRemoteAccess()
    write({
      enabled: patch.enabled ?? saved.enabled,
      port: Number.isInteger(patch.port) ? patch.port! : saved.port,
      token: patch.rotate ? randomBytes(24).toString("hex") : saved.token,
    })
    return state()
  })
  ipcMain.handle("remote-access:apply", () => {
    input.relaunch()
  })
}
