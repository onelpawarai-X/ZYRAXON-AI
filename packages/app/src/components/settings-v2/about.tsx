// Copyright (c) 2026 onelpawarai. All rights reserved.

import { type Component, For, createMemo } from "solid-js"
import { useDialog } from "@zyraxon-ai/ui/context/dialog"
import { Link } from "../link"
import { useLanguage } from "@/context/language"
import { usePlatform } from "@/context/platform"
import { DialogNoticesV2 } from "./notices-dialog"
import "./settings-v2.css"

const WEBSITE_URL = "https://zyraxonai.lovable.app"
const CLOUD_URL = "https://zyraxon-pro-x.lovable.app"

const PILLARS = [
  ["settings.about.pillar.agent", "settings.about.pillar.agent.text"],
  ["settings.about.pillar.surfaces", "settings.about.pillar.surfaces.text"],
  ["settings.about.pillar.control", "settings.about.pillar.control.text"],
  ["settings.about.pillar.tools", "settings.about.pillar.tools.text"],
  ["settings.about.pillar.own", "settings.about.pillar.own.text"],
  ["settings.about.pillar.private", "settings.about.pillar.private.text"],
] as const

export const SettingsAboutV2: Component = () => {
  const language = useLanguage()
  const platform = usePlatform()
  const dialog = useDialog()

  const build = createMemo(() => {
    if (platform.platform === "web") return "web"
    return platform.os ? `desktop · ${platform.os}` : "desktop"
  })

  return (
    <>
      <div class="settings-v2-tab-header">
        <h2 class="settings-v2-tab-title">{language.t("settings.tab.about")}</h2>
      </div>

      <div class="settings-v2-tab-body zy-about">
        <section class="zy-about-hero">
          <div class="zy-about-name">{language.t("app.name.desktop")}</div>
          <p class="zy-about-tagline">{language.t("settings.about.tagline")}</p>
          <div class="zy-about-facts">
            <span>
              {language.t("settings.about.version")} <b>{platform.version ? `v${platform.version}` : "—"}</b>
            </span>
            <span>
              {language.t("settings.about.platform")} <b>{build()}</b>
            </span>
            <span>
              <b>{language.t("settings.about.footer.copyright")}</b>
            </span>
          </div>
        </section>

        <section class="zy-about-block">
          <h3 class="zy-about-heading">{language.t("settings.about.description.title")}</h3>
          <p class="zy-about-text">{language.t("settings.about.description")}</p>
          <p class="zy-about-text">{language.t("settings.about.description.more")}</p>
        </section>

        <section class="zy-about-block">
          <h3 class="zy-about-heading">{language.t("settings.about.pillars.title")}</h3>
          <div class="zy-about-grid">
            <For each={PILLARS}>
              {([title, text]) => (
                <div class="zy-about-pillar">
                  <div class="zy-about-pillar-title">{language.t(title)}</div>
                  <p class="zy-about-text">{language.t(text)}</p>
                </div>
              )}
            </For>
          </div>
        </section>

        <section class="zy-about-block">
          <h3 class="zy-about-heading">{language.t("settings.about.links.title")}</h3>
          <div class="zy-about-links">
            <Link class="settings-v2-link" href={WEBSITE_URL}>
              {language.t("settings.about.link.website")}
            </Link>
            <Link class="settings-v2-link" href={CLOUD_URL}>
              {language.t("settings.about.link.cloud")}
            </Link>
            <button type="button" class="settings-v2-link zy-about-linkbtn" onClick={() => dialog.push(() => <DialogNoticesV2 kind="third-party" />)}>
              {language.t("settings.about.link.notices")}
            </button>
            <button type="button" class="settings-v2-link zy-about-linkbtn" onClick={() => dialog.push(() => <DialogNoticesV2 kind="own" />)}>
              {language.t("settings.about.link.own")}
            </button>
          </div>
        </section>

      </div>
    </>
  )
}
