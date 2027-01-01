// Copyright (c) 2027 onelpawarai. All rights reserved.

import { createEffect, Show, Suspense, type ParentProps } from "solid-js"
import { useLocation, useNavigate } from "@solidjs/router"
import { DebugBar } from "@/components/debug-bar"
import { TabsInfoPopup } from "@/components/help-button"
import { Titlebar } from "@/components/titlebar"
import { setNavigate } from "@/utils/notification-click"
import { setV2Toast, ToastRegion } from "@/utils/toast"
import { NewSidebarRail } from "./layout/new-sidebar"

export default function NewLayout(props: ParentProps) {
  const navigate = useNavigate()
  const location = useLocation()
  setNavigate(navigate)

  createEffect(() => setV2Toast(true))

  // The home screen is a landing surface, not a workspace: it has no session to
  // navigate and its own full-width layout, so the session rail belongs only to
  // session routes. Rendering it on "/" was what pushed the hero off-centre.
  const isHome = () => location.pathname === "/"

  return (
    <div
      class="relative bg-v2-background-bg-deep flex-1 min-h-0 min-w-0 flex flex-col select-none [&_input]:select-text [&_textarea]:select-text [&_[contenteditable]]:select-text"
      style={{
        "padding-top": "env(safe-area-inset-top, 0px)",
        "padding-bottom": "env(safe-area-inset-bottom, 0px)",
      }}
    >
      <Titlebar />
      <div class="flex flex-1 min-h-0 min-w-0 overflow-hidden">
        <Show when={!isHome()}>
          <NewSidebarRail />
        </Show>
        <main class="flex-1 min-h-0 min-w-0 overflow-x-hidden flex flex-col items-start">
          <Suspense>{props.children}</Suspense>
        </main>
      </div>
      {import.meta.env.DEV && <DebugBar inline />}
      <TabsInfoPopup />
      <ToastRegion v2 />
    </div>
  )
}
