// Copyright (c) 2026 onelpawarai. All rights reserved.

import { Effect, Stream } from "effect"
import { Credential } from "../../credential"
import { EventV2 } from "../../event"
import { Integration } from "../../integration"
import { ProviderV2 } from "../../provider"
import { CLOUD_PROVIDER, resolveKey } from "../../cloud/access"
import { listModels } from "../../cloud/client"
import { define } from "../internal"

/**
 * The cloud agent as a provider the model picker can offer.
 *
 * A conversation-based session is a session whose model belongs to this
 * provider: the picker lists it, the session row stores it, and the runner
 * hands the turn to the cloud engine. The route below is never called — it
 * exists so the catalog can describe the model with the same shape every other
 * provider uses, which is what keeps one selector serving both systems.
 */
const PUBLIC_API = process.env["ZYRAXON_CLOUD_PUBLIC_API"] || "https://zyraxon-pro-x.lovable.app/api/public/v1"

/** Offered before a key is added, so the provider can be connected at all. */
const SEED_MODELS = [{ id: "zyraxon-agent", name: "ZYRAXON Agent" }]

const providerID = ProviderV2.ID.make(CLOUD_PROVIDER)

/** The model list the account's key unlocks; an unreachable cloud keeps the seed. */
function accountModels(credentials: Credential.Interface) {
  return Effect.gen(function* () {
    const key = yield* resolveKey(credentials)
    if (!key) return SEED_MODELS
    const ids = yield* Effect.tryPromise({
      try: () => listModels(key),
      catch: () => [] as string[],
    }).pipe(Effect.orElseSucceed(() => [] as string[]))
    return ids.length === 0 ? SEED_MODELS : ids.map((id) => ({ id, name: id }))
  })
}

export const CloudPlugin = define({
  id: "zyraxon-cloud",
  effect: Effect.fn(function* (ctx) {
    const credentials = yield* Credential.Service
    const events = yield* EventV2.Service
    let models: ReadonlyArray<{ id: string; name: string }> = SEED_MODELS

    yield* ctx.integration.transform((draft) => {
      draft.update(CLOUD_PROVIDER, (integration) => {
        integration.name = "ZYRAXON Cloud"
      })
      draft.method.update({
        integrationID: Integration.ID.make(CLOUD_PROVIDER),
        method: { type: "key", label: "Cloud key (zyx_live_…)" },
      })
    })

    yield* ctx.catalog.transform((catalog) => {
      catalog.provider.update(providerID, (provider) => {
        provider.name = "ZYRAXON Cloud"
        provider.integrationID = Integration.ID.make(CLOUD_PROVIDER)
        provider.api = { type: "aisdk", package: "@ai-sdk/openai-compatible", url: PUBLIC_API }
        provider.request.headers["X-Zyraxon-Surface"] = "desktop"
      })
      for (const model of models) {
        catalog.model.update(providerID, model.id, (draft) => {
          draft.name = model.name
          draft.api = { id: model.id, type: "aisdk", package: "@ai-sdk/openai-compatible", url: PUBLIC_API }
          draft.capabilities.tools = true
          draft.capabilities.input = ["text", "image"]
          draft.capabilities.output = ["text"]
          draft.limit = { context: 200_000, output: 32_000 }
          draft.status = "active"
          draft.enabled = true
        })
      }
    })

    const refresh = Effect.fn("CloudPlugin.refresh")(function* () {
      const next = yield* accountModels(credentials)
      models = next
      yield* ctx.catalog.reload()
    })

    // A key added, replaced or removed is a different account: the list changes with it.
    yield* events.subscribe(Integration.Event.ConnectionUpdated).pipe(
      Stream.filter((event) => event.data.integrationID === Integration.ID.make(CLOUD_PROVIDER)),
      Stream.runForEach(() => refresh()),
      Effect.forkScoped({ startImmediately: true }),
    )
    yield* refresh().pipe(Effect.forkScoped)
  }),
})
