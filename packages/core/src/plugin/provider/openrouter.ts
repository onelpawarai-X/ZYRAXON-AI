// ZYRAXON OpenRouter integration plugin
// Copyright (c) 2026 onelpawarai. All rights reserved.

import { Effect } from "effect"
import { ModelV2 } from "../../model"
import { define } from "../internal"

const OPENROUTER_PACKAGE = "@openrouter/ai-sdk-provider"
const OPENROUTER_URL = "https://openrouter.ai/api/v1"

function isOpenRouterProvider(item: any): boolean {
  const provider = item?.provider
  if (!provider) return false
  if (provider.api?.type !== "aisdk") return false
  if (provider.api?.package !== OPENROUTER_PACKAGE) return false
  return true
}

const DISABLED_OPENROUTER_MODELS = [ModelV2.ID.make("gpt-5-chat-latest"), ModelV2.ID.make("openai/gpt-5-chat")]

function disableIncompatibleModels(evt: any, item: any): void {
  for (const modelID of DISABLED_OPENROUTER_MODELS) {
    if (!item.models.has(modelID)) continue
    evt.model.update(item.provider.id, modelID, (model: any) => {
      model.enabled = false
    })
  }
}

export const OpenRouterPlugin = define({
  id: "openrouter",
  effect: Effect.fn(function* (ctx) {
    yield* ctx.catalog.transform(
      Effect.fn(function* (evt) {
        for (const item of evt.provider.list()) {
          if (!isOpenRouterProvider(item)) continue
          evt.provider.update(item.provider.id, (provider) => {
            provider.request.headers["HTTP-Referer"] = "https://zyraxonai.lovable.app/"
            provider.request.headers["X-Title"] = "zyraxon"
          })
          disableIncompatibleModels(evt, item)
        }
      }),
    )
    yield* ctx.aisdk.sdk(
      Effect.fn(function* (evt) {
        if (evt.package !== OPENROUTER_PACKAGE) return
        const mod = yield* Effect.promise(() => import(OPENROUTER_PACKAGE))
        evt.sdk = mod.createOpenRouter(evt.options)
      }),
    )
  }),
})