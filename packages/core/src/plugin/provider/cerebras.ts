// ZYRAXON Cerebras integration plugin
// Copyright (c) 2026 onelpawarai. All rights reserved.

import { Effect } from "effect"
import { define } from "../internal"

const CEREBRAS_PACKAGE = "@ai-sdk/cerebras"

function isCerebrasProvider(item: any): boolean {
  const provider = item?.provider
  if (!provider) return false
  if (provider.api?.type !== "aisdk") return false
  if (provider.api?.package !== CEREBRAS_PACKAGE) return false
  return true
}

export const CerebrasPlugin = define({
  id: "cerebras",
  effect: Effect.fn(function* (ctx) {
    yield* ctx.catalog.transform(
      Effect.fn(function* (evt) {
        for (const item of evt.provider.list()) {
          if (!isCerebrasProvider(item)) continue
          evt.provider.update(item.provider.id, (provider) => {
            provider.request.headers["X-Cerebras-3rd-Party-Integration"] = "zyraxon"
          })
        }
      }),
    )
    yield* ctx.aisdk.sdk(
      Effect.fn(function* (evt) {
        if (evt.package !== CEREBRAS_PACKAGE) return
        const mod = yield* Effect.promise(() => import(CEREBRAS_PACKAGE))
        evt.sdk = mod.createCerebras(evt.options)
      }),
    )
  }),
})