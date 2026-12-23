// Copyright (c) 2026 onelpawarai. All rights reserved.

import { For, Show } from "solid-js"
import { useNavigate, useParams } from "@solidjs/router"
import { Icon } from "@zyraxon-ai/ui/icon"
import { Icon as IconV2 } from "@zyraxon-ai/ui/v2/icon"
import { IconButtonV2 } from "@zyraxon-ai/ui/v2/icon-button-v2"
import { TooltipV2 } from "@zyraxon-ai/ui/v2/tooltip-v2"
import { useDialog } from "@zyraxon-ai/ui/context/dialog"
import { useLanguage } from "@/context/language"
import { useCloudConversations } from "@/context/cloud-conversations"
import { DialogCloudConnect } from "@/components/cloud-connect-dialog"

/**
 * The cloud account's conversations, in the sidebar's own session dock.
 *
 * It reuses the session list's markup so the section reads as another list in
 * the same sidebar, not as a second design. Opening a row goes to the session
 * UI's conversation page.
 */
/** A status the cloud reports while a turn is still running. */
const IDLE = new Set(["", "finished", "idle", "waiting_for_user_input", "stuck", "error"])
const busy = (status: string) => !IDLE.has(status)

export function SidebarCloudConversations() {
  const cloud = useCloudConversations()
  const language = useLanguage()
  const navigate = useNavigate()
  const params = useParams<{ id?: string }>()
  const dialog = useDialog()

  const activeID = () => (params.id && params.id !== "new" ? params.id : "")

  return (
    <div class="session-dock" role="group" aria-label={language.t("cloud.title")} data-component="cloud-dock">
      <div class="session-dock-inner">
        <div class="session-dock-scan" aria-hidden="true" />
        <div class="session-dock-header">
          <IconV2 name="message-square" size="small" class="session-dock-header-icon" />
          <span class="session-dock-title">{language.t("cloud.title")}</span>
          <TooltipV2 placement="bottom" value={language.t("cloud.title.new")}>
            <IconButtonV2
              type="button"
              variant="ghost-muted"
              size="small"
              class="ml-auto !w-6 !h-6"
              icon={<Icon name="plus" size="small" />}
              onClick={() => navigate("/cloud/new")}
              aria-label={language.t("cloud.title.new")}
            />
          </TooltipV2>
          <span class="session-dock-count" aria-hidden="true">
            {cloud.conversations().length}
          </span>
        </div>
        <div class="session-scroll-wrap">
          <div class="session-scroll-fade session-scroll-fade-top" aria-hidden="true" />
          <div class="session-scroll">
            <Show
              when={cloud.connected()}
              fallback={
                <div class="session-empty">
                  <IconV2 name="message-square" size="large" class="session-empty-icon" />
                  <p>{language.t("cloud.connect.description")}</p>
                  <button
                    type="button"
                    class="mt-2 rounded-md border border-v2-border-border-weak px-2 py-1 text-xs"
                    onClick={() => dialog.show(() => <DialogCloudConnect />)}
                  >
                    {language.t("cloud.connect.action")}
                  </button>
                </div>
              }
            >
              <Show
                when={cloud.conversations().length > 0}
                fallback={
                  <div class="session-empty">
                    <IconV2 name="message-square" size="large" class="session-empty-icon" />
                    <p>{language.t("cloud.new.hint")}</p>
                  </div>
                }
              >
                <For each={cloud.conversations()}>
                  {(conversation) => (
                    <div class="session-item" data-active={activeID() === conversation.id}>
                      <button
                        type="button"
                        class="session-item-main"
                        onClick={() => navigate(`/cloud/${encodeURIComponent(conversation.id)}`)}
                        aria-current={activeID() === conversation.id ? "true" : undefined}
                        title={conversation.title || conversation.id}
                      >
                        <span class="session-item-rail" aria-hidden="true" />
                        <IconV2 name="message-square" size="small" class="session-item-icon" />
                        <span class="session-item-text">{conversation.title || conversation.id}</span>
                        <Show when={busy(conversation.status)}>
                          <span
                            class="ml-auto size-1.5 shrink-0 rounded-full bg-v2-icon-icon-info-base animate-pulse"
                            aria-label={language.t("cloud.running")}
                          />
                        </Show>
                      </button>
                    </div>
                  )}
                </For>
              </Show>
            </Show>
          </div>
          <div class="session-scroll-fade session-scroll-fade-bottom" aria-hidden="true" />
        </div>
      </div>
    </div>
  )
}
