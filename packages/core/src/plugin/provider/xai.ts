// ZYRAXON xAI (Grok) integration plugin
// Copyright (c) 2026 onelpawarai. All rights reserved.

import { Effect } from "effect"
import { define } from "../internal"
import { ProviderV2 } from "../../provider"

const XAI_PACKAGE = "@ai-sdk/xai"

export const XAIPlugin = define({
  id: "xai",
  effect: Effect.fn(function* (ctx) {
    yield* ctx.aisdk.sdk(
      Effect.fn(function* (evt) {
        if (evt.package !== XAI_PACKAGE) return
        const mod = yield* Effect.promise(() => import(XAI_PACKAGE))
        evt.sdk = mod.createXai(evt.options)
      }),
    )
    yield* ctx.aisdk.language(
      Effect.fn(function* (evt) {
        if (evt.model.providerID !== ProviderV2.ID.make("xai")) return
        evt.language = evt.sdk.responses(evt.model.api.id)
      }),
    )
  }),
})