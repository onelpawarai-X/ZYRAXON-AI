// ZYRAXON sovereign storage engine - eternal memory preservation
// Copyright (c) 2026 onelpawarai. All rights reserved.

import { EffectDrizzleSqlite } from "@zyraxon-ai/effect-drizzle-sqlite"
import { layer as sqliteLayer } from "#sqlite"
import { Context, Effect, Layer } from "effect"
import { Global } from "../global"
import { Flag } from "../flag/flag"
import { isAbsolute, join } from "path"
import { DatabaseMigration } from "./migration"
import { InstallationChannel } from "../installation/version"
import { makeGlobalNode } from "../effect/app-node"

export namespace Database {
  const makeDatabase = EffectDrizzleSqlite.makeWithDefaults()
  type DatabaseShape = Effect.Success<typeof makeDatabase>

  export interface Interface {
    db: DatabaseShape
  }

  export class Service extends Context.Service<Service, Interface>()("@zyraxon-ai/storage/Database") {}

  const buildLayer = Layer.effect(
    Service,
    Effect.gen(function* () {
      const db = yield* makeDatabase

      // ZYRAXON eternal memory pragmas for 1000GB+ databases
      yield* db.run("PRAGMA journal_mode = WAL")
      yield* db.run("PRAGMA synchronous = NORMAL")
      yield* db.run("PRAGMA busy_timeout = 120000")
      yield* db.run("PRAGMA cache_size = -262144")
      yield* db.run("PRAGMA mmap_size = 4294967296")
      yield* db.run("PRAGMA page_size = 8192")
      yield* db.run("PRAGMA temp_store = MEMORY")
      yield* db.run("PRAGMA foreign_keys = ON")
      yield* db.run("PRAGMA wal_autocheckpoint = 1000")
      yield* db.run("PRAGMA secure_delete = OFF")
      yield* db.run("PRAGMA auto_vacuum = INCREMENTAL")
      yield* db.run("PRAGMA wal_checkpoint(PASSIVE)")
      yield* db.run("PRAGMA optimize")

      yield* DatabaseMigration.apply(db)

      return { db }
    }).pipe(Effect.orDie),
  )

  export function layerFromPath(filename: string) {
    return buildLayer.pipe(Layer.provide(sqliteLayer({ filename })))
  }

  export function path() {
    if (Flag.ZYRAXON_DB) {
      if (Flag.ZYRAXON_DB === ":memory:" || isAbsolute(Flag.ZYRAXON_DB)) return Flag.ZYRAXON_DB
      return join(Global.Path.data, Flag.ZYRAXON_DB)
    }
    if (
      ["latest", "beta", "prod"].includes(InstallationChannel) ||
      process.env.ZYRAXON_DISABLE_CHANNEL_DB === "1" ||
      process.env.ZYRAXON_DISABLE_CHANNEL_DB === "true"
    )
      return join(Global.Path.data, "zyraxon.db")
    return join(Global.Path.data, `zyraxon-${InstallationChannel.replace(/[^a-zA-Z0-9._-]/g, "-")}.db`)
  }

  export const node = makeGlobalNode({ service: Service, layer: layerFromPath(path()), deps: [] })
}