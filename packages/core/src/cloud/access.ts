// Copyright (c) 2026 onelpawarai. All rights reserved.

export * as CloudAccess from "./access"

import { Effect } from "effect"
import type { Credential } from "../credential"
import { Integration } from "../integration"

/**
 * The provider identity the cloud models are filed under.
 *
 * It is a normal provider ID: the model picker, the session's model row and the
 * runner's branch all read the same string, so a session that chose the cloud is
 * a session like any other.
 */
export const CLOUD_PROVIDER = "zyraxon-cloud"

/** Where the key is kept when it comes from the environment instead of Settings. */
export const CLOUD_KEY_ENV = "ZYRAXON_CLOUD_KEY"

/** The `zyx_live_…` key stored for this provider, if the person added one. */
export function credentialKey(credentials: Credential.Interface) {
  return credentials.list(Integration.ID.make(CLOUD_PROVIDER)).pipe(
    Effect.map((list) => {
      for (const item of list) {
        if (item.value.type === "key" && item.value.key.trim()) return item.value.key.trim()
      }
      return undefined
    }),
    Effect.catchCause(() => Effect.succeed(undefined)),
  )
}

/** The key the engine runs with: the stored one first, then the environment. */
export function resolveKey(credentials: Credential.Interface) {
  return credentialKey(credentials).pipe(
    Effect.map((key) => key ?? (process.env[CLOUD_KEY_ENV]?.trim() || undefined)),
  )
}
