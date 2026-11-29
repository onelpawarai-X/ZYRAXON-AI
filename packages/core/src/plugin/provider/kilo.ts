// ZYRAXON Kilo integration plugin
// Copyright (c) 2026 onelpawarai. All rights reserved.

import { Effect } from "effect"
import { define } from "../internal"

const KILO_API_URL = "https://api.kilo.ai/api/gateway"
const KILO_PACKAGE = "@ai-sdk/openai-compatible"

function isKiloProvider(item: any): boolean {
  const provider = item?.provider
  if (!provider) return false
  if (provider.api?.type !== "aisdk") return false
  if (provider.api?.package !== KILO_PACKAGE) return false
  if (provider.api?.url !== KILO_API_URL) return false
  return true
}

export const KiloPlugin = define({
  id: "kilo",
  effect: Effect.fn(function* (ctx) {
    yield* ctx.catalog.transform(
      Effect.fn(function* (evt) {
        for (const item of evt.provider.list()) {
          if (!isKiloProvider(item)) continue
          evt.provider.update(item.provider.id, (provider) => {
            provider.request.headers["HTTP-Referer"] = "https://zyraxonai.lovable.app/"
            provider.request.headers["X-Title"] = "zyraxon"
          })
        }
      }),
    )
  }),
})