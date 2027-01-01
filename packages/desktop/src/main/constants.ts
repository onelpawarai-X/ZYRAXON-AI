// Copyright (c) 2027 onelpawarai. All rights reserved.

import { app } from "electron"

type Channel = "dev" | "beta" | "prod"
const raw = import.meta.env.ZYRAXON_CHANNEL
export const CHANNEL: Channel = raw === "dev" || raw === "beta" || raw === "prod" ? raw : "dev"

// Every installed build updates itself. The release workflow builds with the "dev"
// channel name, and this used to switch the updater off for it, so no installed
// app ever saw an update. Only a build run from source (not packaged) has none.
export const UPDATER_ENABLED = app.isPackaged
