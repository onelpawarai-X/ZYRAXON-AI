// Copyright (c) 2026 onelpawarai. All rights reserved.

import { type Component, Show } from "solid-js"
import { Icon } from "@zyraxon-ai/ui/icon"
import { useLanguage } from "@/context/language"
import { SettingsListV2 } from "./parts/list"
import { SettingsRowV2 } from "./parts/row"
import "./settings-v2.css"

export const SettingsAdvancedV2: Component = () => {
  const language = useLanguage()

  return (
    <>
      <div class="settings-v2-tab-header">
        <h2 class="settings-v2-tab-title">{language.t("settings.tab.advanced")}</h2>
      </div>
      <div class="settings-v2-tab-body">
        <div class="settings-v2-section">
      <h3 class="settings-v2-section-title">{language.t("settings.advanced.behaviour")}</h3>
      <SettingsListV2>
        <SettingsRowV2
          title={language.t("settings.advanced.telemetry.title")}
          description={language.t("settings.advanced.telemetry.description")}
        >
          <div class="settings-v2-mono">{language.t("settings.advanced.telemetry.state")}</div>
        </SettingsRowV2>
        <SettingsRowV2
          title={language.t("settings.advanced.layout.title")}
          description={language.t("settings.advanced.layout.description")}
        >
          <div class="settings-v2-mono">{language.t("settings.advanced.layout.state")}</div>
        </SettingsRowV2>
      </SettingsListV2>

      <Show when={false}>
        <Icon name="zy-terminal" size="small" />
      </Show>
        </div>
      </div>
    </>
  )
}