// ZYRAXON Zenmux integration plugin
// Copyright (c) 2026 onelpawarai. All rights reserved.

import { Effect } from "effect"
import { define } from "../internal"

const ZENMUX_API_URL = "https://zenmux.ai/api/v1"
const ZENMUX_PACKAGE = "@ai-sdk/openai-compatible"

function isZenmuxProvider(item: any): boolean {
  const provider = item?.provider
  if (!provider) return false
  if (provider.api?.type !== "aisdk") return false
  if (provider.api?.package !== ZENMUX_PACKAGE) return false
  if (provider.api?.url !== ZENMUX_API_URL) return false
  return true
}

export const ZenmuxPlugin = define({
  id: "zenmux",
  effect: Effect.fn(function* (ctx) {
    yield* ctx.catalog.transform(
      Effect.fn(function* (evt) {
        for (const item of evt.provider.list()) {
          if (!isZenmuxProvider(item)) continue
          evt.provider.update(item.provider.id, (provider) => {
            provider.request.headers["HTTP-Referer"] ??= "https://zyraxonai.lovable.app/"
            provider.request.headers["X-Title"] ??= "zyraxon"
          })
        }
      }),
    )
  }),
})