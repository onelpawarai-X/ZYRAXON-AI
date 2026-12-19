// Copyright (c) 2026 onelpawarai. All rights reserved.

import type { Component } from "solid-js"
import { ButtonV2 } from "@zyraxon-ai/ui/v2/button-v2"
import { useDialog } from "@zyraxon-ai/ui/context/dialog"
import { useLanguage } from "@/context/language"
import { useCloudConversations } from "@/context/cloud-conversations"
import { DialogCloudConnect } from "@/components/cloud-connect-dialog"
import { SettingsListV2 } from "./parts/list"
import { SettingsRowV2 } from "./parts/row"

export const SettingsCloudV2: Component = () => {
  const language = useLanguage()
  const cloud = useCloudConversations()
  const dialog = useDialog()

  return (
    <div class="settings-v2-tab-body" style={{ "padding-top": "40px" }}>
      <SettingsListV2>
        <SettingsRowV2
          title={language.t("settings.cloud.title")}
          description={language.t("settings.cloud.description")}
        >
          <div class="settings-v2-inline">
            <span class="text-xs opacity-70">
              {cloud.connected() ? language.t("settings.cloud.connected") : language.t("settings.cloud.disconnected")}
            </span>
            <ButtonV2
              size="small"
              variant={cloud.connected() ? "ghost-muted" : "neutral"}
              onClick={() => {
                if (cloud.connected()) {
                  cloud.disconnect()
                  return
                }
                dialog.show(() => <DialogCloudConnect />)
              }}
            >
              {cloud.connected() ? language.t("cloud.disconnect") : language.t("cloud.connect.action")}
            </ButtonV2>
          </div>
        </SettingsRowV2>
      </SettingsListV2>
    </div>
  )
}
