// Copyright (c) 2026 onelpawarai. All rights reserved.

import { app } from "electron"

type Channel = "dev" | "beta" | "prod"
const raw = import.meta.env.ZYRAXON_CHANNEL
export const CHANNEL: Channel = raw === "dev" || raw === "beta" || raw === "prod" ? raw : "dev"

// Every installed build updates itself. This used to be switched off for the dev
// channel, so no installed app ever saw an update. Only a build run from source
// (not packaged) has none.
export const UPDATER_ENABLED = app.isPackaged
