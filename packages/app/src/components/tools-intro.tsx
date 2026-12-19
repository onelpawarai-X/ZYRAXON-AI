// Copyright (c) 2026 onelpawarai. All rights reserved.

import { type Component, For, createSignal, onMount } from "solid-js"
import { useDialog } from "@zyraxon-ai/ui/context/dialog"
import { Dialog } from "@zyraxon-ai/ui/dialog"
import { Button } from "@zyraxon-ai/ui/button"
import { usePlatform } from "@/context/platform"

const SEEN = "zyraxon.tools.intro"
const DELAY = 2500
const RETRY = 1000
const ATTEMPTS = 60

type Api = NonNullable<ReturnType<typeof usePlatform>["tools"]>
type Pack = Awaited<ReturnType<Api["list"]>>[number]

const megabytes = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`

const label = (pack: Pack) => {
  if (pack.status === "downloading") return `${Math.round(pack.percent)}%`
  if (pack.status === "ready") return "Ready"
  if (pack.status === "error") return "Failed"
  return megabytes(pack.size)
}

/**
 * A fresh install downloads the browser, the media engine and the desktop
 * servers in the background, so the first run explains that once. The flag is
 * written before the dialog opens, so closing it does not bring it back.
 *
 * This is deliberately not the settings dialog: that one reads the layout
 * context, and this component mounts above the shell that provides it.
 */
export const ToolsIntro: Component = () => {
  const platform = usePlatform()
  const dialog = useDialog()

  const Intro: Component = () => {
    const api = platform.tools!
    const [packs, setPacks] = createSignal<Pack[]>([])

    onMount(() => {
      let stop = false
      const tick = () => {
        void api.list().then((next) => {
          if (stop) return
          setPacks(next)
          if (next.some((pack) => pack.auto && pack.available && pack.status !== "ready")) setTimeout(tick, RETRY)
        })
      }
      tick()
      return () => {
        stop = true
      }
    })

    return (
      <Dialog
        title="Getting your tools ready"
        description="The heavy parts of ZYRAXON download after installation. The app stays usable while they arrive."
      >
        <div class="flex flex-col gap-2 pb-4">
          <For each={packs().filter((pack) => pack.auto && pack.available)}>
            {(pack) => (
              <div class="flex items-center justify-between gap-4">
                <div class="flex flex-col">
                  <span class="text-14-regular text-text-strong">{pack.name}</span>
                  <span class="text-12-regular text-text-weak">{pack.description}</span>
                </div>
                <span class="shrink-0 text-12-regular text-text-weak">{label(pack)}</span>
              </div>
            )}
          </For>
        </div>
        <div class="flex justify-end">
          <Button onClick={() => dialog.close()}>Continue</Button>
        </div>
      </Dialog>
    )
  }

  onMount(() => {
    const api = platform.tools
    if (!api) return
    try {
      if (localStorage.getItem(SEEN) === "1") return
    } catch {
      return
    }

    let attempt = 0
    let timer: ReturnType<typeof setTimeout> | undefined

    const check = () => {
      void api
        .list()
        .then((packs) => {
          // The catalog arrives asynchronously, so an empty answer means "ask
          // again", not "nothing to download".
          if (packs.length === 0 && attempt++ < ATTEMPTS) {
            timer = setTimeout(check, RETRY)
            return
          }
          if (!packs.some((pack) => pack.auto && pack.available && pack.status !== "ready")) return
          localStorage.setItem(SEEN, "1")
          void dialog.show(() => <Intro />)
        })
        .catch(() => {
          if (attempt++ < ATTEMPTS) timer = setTimeout(check, RETRY)
        })
    }

    timer = setTimeout(check, DELAY)

    return () => {
      if (timer) clearTimeout(timer)
    }
  })

  return null
}
