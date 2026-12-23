// Copyright (c) 2026 onelpawarai. All rights reserved.

import { Effect } from "effect"
import { effectCmd } from "../effect-cmd"
import { withNetworkOptions, resolveNetworkOptions } from "../network"
import { Flag } from "@zyraxon-ai/core/flag/flag"
import { PromptVault } from "../../subscription/prompt-vault"

export const ServeCommand = effectCmd({
  command: "serve",
  builder: (yargs) => withNetworkOptions(yargs),
  describe: "starts a headless zyraxon server",
  // Server loads instances per-request via x-zyraxon-directory header — no
  // need for an ambient project InstanceContext at startup.
  instance: false,
  handler: Effect.fn("Cli.serve")(function* (args) {
    // Every launch re-reads the prompts the website serves, so a change there
    // reaches this app on the next open without a new build.
    void PromptVault.refresh()
    const { Server } = yield* Effect.promise(() => import("../../server/server"))
    if (!Flag.ZYRAXON_SERVER_PASSWORD) {
      console.log("Warning: ZYRAXON_SERVER_PASSWORD is not set; server is unsecured.")
    }
    const opts = yield* resolveNetworkOptions(args)
    const server = yield* Effect.promise(() => Server.listen(opts))
    console.log(`zyraxon server listening on http://${server.hostname}:${server.port}`)

    yield* Effect.never
  }),
})
