// Copyright (c) 2026 onelpawarai. All rights reserved.

import { createMemo, onCleanup, onMount, Show, type JSX } from "solid-js"
import { Icon } from "@zyraxon-ai/ui/icon"
import { Icon as IconV2 } from "@zyraxon-ai/ui/v2/icon"
import { TooltipV2 } from "@zyraxon-ai/ui/v2/tooltip-v2"
import { ResizeHandle } from "@zyraxon-ai/ui/resize-handle"
import { useCommand } from "@/context/command"
import { useLanguage } from "@/context/language"
import { useLayout } from "@/context/layout"
import { useTabs } from "@/context/tabs"
import { SidebarSessionTabs } from "./sidebar-session-tabs"
import { SidebarCloudConversations } from "./sidebar-cloud"
import { setSidebarPinned, sidebarLocked, sidebarPinned, toggleSidebarLock } from "./sidebar-pin"

const SIDEBAR_MIN = 240
const SIDEBAR_MAX = 960

export function NewSidebarRail(): JSX.Element {
  const layout = useLayout()
  const command = useCommand()
  const language = useLanguage()
  const tabs = useTabs()

  const expanded = createMemo(() => layout.sidebar.opened())
  const width = createMemo(() => Math.max(SIDEBAR_MIN, layout.sidebar.width()))
  // The rail used to be a fixed 18rem box, so the review and preview toggles lived in
  // a space too narrow to read. Dragging the edge now widens it up to most of the
  // window, and the width is kept in the layout store across restarts.
  const maxWidth = () =>
    typeof window === "undefined" ? SIDEBAR_MAX : Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, window.innerWidth - 520))
  const pinned = sidebarPinned
  const locked = sidebarLocked
  const homeActive = () => layout.route().type === "home"
  const homeKeybind = () => command.keybind("home.toggle")
  const toggleHome = () => tabs.toggleHome({ home: homeActive() })

  let closeTimer: ReturnType<typeof setTimeout> | undefined

  const open = () => {
    if (locked()) return
    if (closeTimer) {
      clearTimeout(closeTimer)
      closeTimer = undefined
    }
    layout.sidebar.open()
  }

  // The sidebar is hidden until the pointer reaches the left 80px. A global
  // listener rather than a hover strip keeps the reveal working even when the
  // pointer crosses the boundary quickly. A locked sidebar ignores the edge so
  // right-click / double-click on the titlebar toggle can shut it off for good.
  const scheduleClose = () => {
    if (pinned()) return
    if (closeTimer) clearTimeout(closeTimer)
    closeTimer = setTimeout(() => layout.sidebar.close(), 320)
  }

  onMount(() => {
    const onMove = (event: MouseEvent) => {
      if (event.clientX <= 80) open()
    }
    window.addEventListener("mousemove", onMove)
    onCleanup(() => window.removeEventListener("mousemove", onMove))
  })

  onCleanup(() => {
    if (closeTimer) clearTimeout(closeTimer)
  })

  const newSession = () => {
    setSidebarPinned(true)
    command.trigger("tab.new")
  }

  const toggleLock = () => {
    if (toggleSidebarLock()) layout.sidebar.close()
  }

  return (
    <div class="flex h-full min-w-0 shrink-0 overflow-hidden">
      <div data-component="sidebar-rail" class="w-0 shrink-0" aria-hidden="true" />
      <div
        classList={{
          "relative flex flex-col h-full min-h-0 shrink-0 overflow-hidden transition-[width] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[width]":
            true,
          "border-r border-v2-border-border-weak bg-v2-background-bg-base": expanded(),
          "border-r-0 pointer-events-none": !expanded(),
        }}
        style={{ width: expanded() ? `${width()}px` : "0px" }}
        aria-hidden={!expanded()}
        onMouseEnter={open}
        onMouseLeave={scheduleClose}
      >
        <div class="shrink-0 flex items-center gap-1.5 px-2.5 pt-2.5">
          <button type="button" class="sidebar-new-session" onClick={newSession}>
            <Icon name="plus" size="small" />
            <span class="sidebar-new-session-label">{language.t("command.session.new")}</span>
          </button>
          <TooltipV2
            placement="bottom"
            value={locked() ? language.t("sidebar.lock.unlock") : language.t("sidebar.lock.lock")}
          >
            <button
              type="button"
              class="sidebar-lock-button"
              data-locked={locked() ? "" : undefined}
              aria-pressed={locked()}
              onClick={toggleLock}
              aria-label={locked() ? language.t("sidebar.lock.unlock") : language.t("sidebar.lock.lock")}
            >
              <Icon name={locked() ? "unlock" : "lock"} size="small" />
            </button>
          </TooltipV2>
        </div>
        <Show when={expanded()}>
          <div class="absolute inset-y-0 -right-px z-30 w-1.5 cursor-col-resize">
            <ResizeHandle
              direction="horizontal"
              size={width()}
              min={SIDEBAR_MIN}
              max={maxWidth()}
              onResize={(value) => layout.sidebar.resize(value)}
            />
          </div>
        </Show>
        <div class="shrink-0 px-2.5 pt-2">
          <button
            type="button"
            class="sidebar-home-row"
            data-active={homeActive()}
            aria-pressed={homeActive()}
            onClick={toggleHome}
          >
            <Icon name="zy-home" size="small" class="sidebar-home-row-icon" />
            <span class="sidebar-home-row-label">{language.t("home.title")}</span>
            <Show when={!!homeKeybind()}>
              <kbd class="sidebar-home-row-kbd">{homeKeybind()}</kbd>
            </Show>
          </button>
        </div>
        <div class="shrink-0 px-2.5 pt-2">
          <SidebarSessionTabs />
        </div>
        <div class="zy-conv-scroll min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-2.5 pt-2">
          <SidebarCloudConversations />
        </div>
      </div>
    </div>
  )
}

export { setSidebarPinned, sidebarPinned }
