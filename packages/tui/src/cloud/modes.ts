// Copyright (c) 2026 onelpawarai. All rights reserved.

/** The 11 ZYRAXON modes the cloud accepts on every turn. */
export const CLOUD_MODES = [
  { id: "general", name: "General", tier: "FREE" },
  { id: "build", name: "Build", tier: "FREE" },
  { id: "plan", name: "Plan", tier: "FREE" },
  { id: "explore", name: "Explore", tier: "FREE" },
  { id: "vision", name: "Vision", tier: "FREE" },
  { id: "pro", name: "Pro", tier: "PRO" },
  { id: "pro-builder", name: "Pro Builder", tier: "PRO" },
  { id: "beast", name: "Beast", tier: "MAX" },
  { id: "auto", name: "Auto", tier: "ULTRA" },
  { id: "apex", name: "Apex", tier: "ULTRA" },
  { id: "dark-emperor", name: "Dark Emperor", tier: "ULTRA" },
] as const

export type CloudMode = (typeof CLOUD_MODES)[number]
