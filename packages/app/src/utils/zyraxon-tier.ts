// Copyright (c) 2026 onelpawarai. All rights reserved.

/** The two ZYRAXON models anyone can use with no key. The endpoint marks the same two as free. */
export const ZYRAXON_FREE_MODELS = ["zyraxon-neural", "zyraxon-pulse"] as const

export const isZyraxonFree = (modelID: string) => (ZYRAXON_FREE_MODELS as readonly string[]).includes(modelID)

/** A key from the website (saved login or environment) unlocks every premium model. */
export const zyraxonUnlocked = (source: string | undefined) => source === "api" || source === "env"

/** Picker order inside the ZYRAXON group: the free pair is pinned on top, the rest follow by name. */
export function zyraxonOrder(a: { id: string; name: string }, b: { id: string; name: string }) {
  const rank = (id: string) => {
    const index = (ZYRAXON_FREE_MODELS as readonly string[]).indexOf(id)
    return index >= 0 ? index : ZYRAXON_FREE_MODELS.length
  }
  return rank(a.id) - rank(b.id) || a.name.localeCompare(b.name)
}
