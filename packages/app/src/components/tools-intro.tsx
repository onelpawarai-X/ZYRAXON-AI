// Copyright (c) 2026 onelpawarai. All rights reserved.

import { type Component, onMount } from "solid-js"
import { useDialog } from "@zyraxon-ai/ui/context/dialog"
import { usePlatform } from "@/context/platform"

const SEEN = "zyraxon.tools.intro"
const DELAY = 2500

/**
 * First run shows the download surface once the window has settled, so a new
 * install visibly explains where the browser and media engine are. The flag is
 * written before the dialog opens, so closing it does not bring it back.
 */
export const ToolsIntro: Component = () => {
  const platform = usePlatform()
  const dialog = useDialog()

  onMount(() => {
    const api = platform.tools
    if (!api) return
    try {
      if (localStorage.getItem(SEEN) === "1") return
    } catch {
      return
    }

    const timer = setTimeout(() => {
      void api
        .list()
        .then((packs) => {
          if (!packs.some((pack) => pack.auto && pack.available && pack.status !== "ready")) return
          localStorage.setItem(SEEN, "1")
          // Not docked: the docked layout lives inside the app shell, and this
          // component mounts above it.
          void import("./settings-v2/dialog-settings-v2").then(({ DialogSettings }) => {
            void dialog.show(() => <DialogSettings defaultValue="tools" />)
          })
        })
        .catch(() => {})
    }, DELAY)

    return () => clearTimeout(timer)
  })

  return null
}
