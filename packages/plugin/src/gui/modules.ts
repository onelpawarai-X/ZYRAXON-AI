// The module lists only: `gui()` reads them at build time, so this file imports nothing.

/**
 * The modules a plugin's `./gui-experimental` bundle may require that both processes provide, each its own instance.
 * Main maps `@zyraxon-ai/plugin/gui` to the main SDK and a window maps `@zyraxon-ai/plugin/gui/main` to the window SDK:
 * both export the same `Plugin`, `Store`, `Ipc`, `Contract` and `Registry`, so one definition and contract serve both
 * processes. `@zyraxon-ai/plugin/rpc` is here because a plugin's `./rpc` contract imports it, and its GUI imports that
 * contract.
 */
export const pluginSharedModules = [
  "effect",
  "@zyraxon-ai/plugin/gui",
  "@zyraxon-ai/plugin/gui/main",
  "@zyraxon-ai/plugin/rpc",
  "@zyraxon-ai/schema/rpc",
  "@zyraxon-ai/client",
  "@zyraxon-ai/client/effect",
] as const

/**
 * The modules only a window provides to a plugin's `./gui-experimental` bundle; main gives the bundle an inert
 * placeholder.
 */
export const pluginWindowModules = [
  "solid-js",
  "solid-js/web",
  "solid-js/store",
  "@zyraxon-ai/plugin/gui/file",
  "@zyraxon-ai/plugin/gui/review",
  "@zyraxon-ai/plugin/gui/browser",
  "@zyraxon-ai/client/solid",
] as const

/** A module name in `pluginSharedModules` or `pluginWindowModules`. */
export type PluginModule = (typeof pluginSharedModules)[number] | (typeof pluginWindowModules)[number]
