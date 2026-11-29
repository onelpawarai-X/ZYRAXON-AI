import { ensurePluginRuntime, provides } from "@zyraxon-ai/plugin/runtime"
import { Plugin, PluginContextProvider, usePlugin } from "@zyraxon-ai/plugin/tui"
import { ensureRuntimePluginSupport } from "@opentui/solid/runtime-plugin-support/configure"

ensurePluginRuntime()
ensureRuntimePluginSupport({
  additional: {
    "@zyraxon-ai/plugin/tui": { Plugin, PluginContextProvider, usePlugin },
  },
  preserve: provides,
})
