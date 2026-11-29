// ZYRAXON NVIDIA NIM integration plugin
// Copyright (c) 2026 onelpawarai. All rights reserved.

import { Effect } from "effect"
import { define } from "../internal"

const NVIDIA_API_URL = "https://integrate.api.nvidia.com/v1"
const NVIDIA_PACKAGE = "@ai-sdk/openai-compatible"

function isNvidiaProvider(item: any): boolean {
  const provider = item?.provider
  if (!provider) return false
  if (provider.api?.type !== "aisdk") return false
  if (provider.api?.package !== NVIDIA_PACKAGE) return false
  if (provider.api?.url !== NVIDIA_API_URL) return false
  return true
}

export const NvidiaPlugin = define({
  id: "nvidia",
  effect: Effect.fn(function* (ctx) {
    yield* ctx.catalog.transform(
      Effect.fn(function* (evt) {
        for (const item of evt.provider.list()) {
          if (!isNvidiaProvider(item)) continue
          evt.provider.update(item.provider.id, (provider) => {
            provider.request.headers["HTTP-Referer"] = "https://zyraxonai.lovable.app/"
            provider.request.headers["X-Title"] = "zyraxon"
            provider.request.headers["X-BILLING-INVOKE-ORIGIN"] ??= "ZYRAXON"
          })
        }
      }),
    )
  }),
})