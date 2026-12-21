// Copyright (c) 2026 onelpawarai. All rights reserved.

import { For, Show, createMemo } from "solid-js"
import { useLocation, useNavigate } from "@solidjs/router"
import { Icon } from "@zyraxon-ai/ui/icon"
import { Icon as IconV2 } from "@zyraxon-ai/ui/v2/icon"
import { IconButtonV2 } from "@zyraxon-ai/ui/v2/icon-button-v2"
import { TooltipV2 } from "@zyraxon-ai/ui/v2/tooltip-v2"
import { useDialog } from "@zyraxon-ai/ui/context/dialog"
import { useLanguage } from "@/context/language"
import { useCloudConversations } from "@/context/cloud-conversations"
import { DialogCloudConnect } from "@/components/cloud-connect-dialog"
import "./sidebar-conversations.css"

/**
 * The cloud side of the sidebar. It is deliberately separate from the session
 * dock: a session is local, a conversation lives on the cloud, and mixing the
 * two made it impossible to tell which list a row belonged to.
 */
export function SidebarConversations() {
  const language = useLanguage()
  const cloud = useCloudConversations()
  const dialog = useDialog()
  const navigate = useNavigate()
  const location = useLocation()

  const activeId = createMemo(() => {
    const parts = location.pathname.split("/").filter(Boolean)
    return parts[0] === "conversations" ? (parts[1] ?? "") : ""
  })

  const connect = () => {
    dialog.show(() => <DialogCloudConnect />)
  }

  const newConversation = () => {
    if (cloud.connected()) {
      navigate("/conversations/new")
      return
    }
    dialog.show(() => <DialogCloudConnect onConnected={() => navigate("/conversations/new")} />)
  }

  return (
    <div class="conversation-dock" data-component="conversation-dock">
      <div class="conversation-dock-header">
        <Icon name="bubble-5" size="small" class="conversation-dock-icon" />
        <span class="conversation-dock-title">Conversations</span>
        <span class="conversation-dock-count" aria-hidden="true">
          {cloud.conversations().length}
        </span>
        <Show when={cloud.connected()}>
          <TooltipV2 placement="bottom" value={language.t("sidebar.conversations.refresh")}>
            <IconButtonV2
              type="button"
              variant="ghost-muted"
              size="small"
              class="ml-auto !h-6 !w-6"
              icon={<IconV2 name="reset" size="small" />}
              aria-label={language.t("sidebar.conversations.refresh")}
              onClick={() => void cloud.refresh()}
            />
          </TooltipV2>
        </Show>
      </div>

      <button type="button" class="conversation-dock-new" onClick={newConversation}>
        <IconV2 name="plus" size="small" />
        <span>New conversation</span>
      </button>

      <Show
        when={cloud.connected()}
        fallback={
          <button type="button" class="conversation-dock-connect" onClick={connect}>
            <IconV2 name="plus" size="small" />
            <span>{language.t("sidebar.conversations.connect")}</span>
          </button>
        }
      >
        <Show when={cloud.error()}>
          <p class="conversation-dock-error">{language.t("sidebar.conversations.error")}</p>
        </Show>
        <div class="conversation-dock-list">
          <Show
            when={cloud.conversations().length > 0}
            fallback={
              <p class="conversation-dock-empty">
                {cloud.loading() ? language.t("sidebar.conversations.loading") : language.t("sidebar.conversations.empty")}
              </p>
            }
          >
            <For each={cloud.conversations()}>
              {(conversation) => (
                <button
                  type="button"
                  class="conversation-dock-row"
                  data-active={activeId() === conversation.id ? "" : undefined}
                  title={conversation.title || conversation.id}
                  onClick={() => navigate(`/conversations/${encodeURIComponent(conversation.id)}`)}
                >
                  <Icon name="bubble-5" size="small" class="conversation-dock-row-icon" />
                  <span class="conversation-dock-row-title">{conversation.title || conversation.id}</span>
                </button>
              )}
            </For>
          </Show>
        </div>
        <button type="button" class="conversation-dock-disconnect" onClick={() => cloud.disconnect()}>
          {language.t("sidebar.conversations.disconnect")}
        </button>
      </Show>
    </div>
  )
}
