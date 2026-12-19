// Copyright (c) 2026 onelpawarai. All rights reserved.

import type { useKV } from "../context/kv"

const TOKEN_ENV = () => process.env.ZYRAXON_CLOUD_KEY || process.env.ZYRAXON_CLOUD_TOKEN || ""

export function cloudToken(kv: ReturnType<typeof useKV>) {
  return String(kv.get("cloud.key", TOKEN_ENV()) ?? "")
}
