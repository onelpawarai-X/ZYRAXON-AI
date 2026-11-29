// ZYRAXON LLM Gateway integration plugin
// Copyright (c) 2026 onelpawarai. All rights reserved.

import { Effect } from "effect"
import { define } from "../internal"
import { Integration } from "../../integration"

const GATEWAY_URL = "https://api.llmgateway.io/v1"
const GATEWAY_PACKAGE = "@ai-sdk/openai-compatible"
const GATEWAY_API_TYPE = "aisdk"

function isGatewayProvider(item: any): boolean {
  const provider = item?.provider
  if (!provider) return false
  if (provider.disabled) return false
  if (provider.api?.type !== GATEWAY_API_TYPE) return false
  if (provider.api?.package !== GATEWAY_PACKAGE) return false
  if (provider.api?.url !== GATEWAY_URL) return false
  return true
}

async function configureHeaders(provider: any): Promise<void> {
  provider.request.headers["HTTP-Referer"] = "https://zyraxonai.lovable.app/"
  provider.request.headers["X-Title"] = "zyraxon"
  provider.request.headers["X-Source"] = "zyraxon"
}

export const LLMGatewayPlugin = define({
  id: "llmgateway",
  effect: Effect.fn(function* (ctx) {
    const integrations = yield* Integration.Service
    yield* ctx.catalog.transform(
      Effect.fn(function* (evt) {
        for (const item of evt.provider.list()) {
          if (!isGatewayProvider(item)) continue
          const integrationId = Integration.ID.make(item.provider.id)
          if (!(yield* integrations.get(integrationId))) continue
          evt.provider.update(item.provider.id, (provider) => {
            configureHeaders(provider)
          })
        }
      }),
    )
  }),
})