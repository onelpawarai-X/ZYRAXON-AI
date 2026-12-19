// Copyright (c) 2026 onelpawarai. All rights reserved.

import type { Effect } from "effect"

export namespace KV {
  /** The small key/value surface the cloud conversation store needs. */
  export interface Interface {
    get(key: string): Effect.Effect<unknown>
    set(key: string, value: unknown): Effect.Effect<void>
  }
}
