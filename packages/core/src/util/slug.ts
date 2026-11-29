// ZYRAXON slug generator - unique identifier names
// Copyright (c) 2026 onelpawarai. All rights reserved.

export namespace Slug {
  const MODIFIERS = [
    "amber", "arctic", "atomic", "aurora", "azure", "blaze", "bliss",
    "bloom", "bold", "brisk", "bronze", "carbon", "chrome", "cipher",
    "cobalt", "coral", "crimson", "crystal", "daring", "delta", "echo",
    "ember", "fierce", "frost", "golden", "granite", "hazel", "hollow",
    "indigo", "iron", "ivory", "jade", "lava", "lunar", "magma",
    "marble", "maven", "midnight", "mocha", "monarch", "nebula", "nova",
    "obsidian", "onyx", "opal", "pearl", "phantom", "plasma", "prism",
    "quantum", "raven", "ruby", "sable", "sapphire", "scarlet", "shadow",
    "silver", "solar", "sonic", "spectral", "stellar", "storm", "summit",
    "titan", "ultra", "velvet", "violet", "wild", "zenith",
  ] as const

  const TARGETS = [
    "atlas", "bastion", "beacon", "citadel", "cipher", "core", "cortex",
    "forge", "gateway", "genesis", "haven", "helix", "horizon", "nexus",
    "oracle", "origin", "outpost", "phantom", "pillar", "portal", "prime",
    "pulse", "quantum", "relay", "sentinel", "shard", "signal", "spark",
    "spectrum", "spire", "synergy", "synth", "vault", "vector", "vertex",
    "vortex", "zenith", "zephyr",
  ] as const

  export function create(): string {
    const mod = MODIFIERS[Math.floor(Math.random() * MODIFIERS.length)]
    const tgt = TARGETS[Math.floor(Math.random() * TARGETS.length)]
    return `${mod}-${tgt}`
  }
}