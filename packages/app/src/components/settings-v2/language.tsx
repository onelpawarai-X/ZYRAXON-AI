// Copyright (c) 2026 onelpawarai. All rights reserved.

import { createMemo, createSignal, For, Show } from "solid-js"
import { Icon } from "@zyraxon-ai/ui/icon"
import { ButtonV2 } from "@zyraxon-ai/ui/v2/button-v2"
import { TextInputV2 } from "@zyraxon-ai/ui/v2/text-input-v2"
import { useLanguage } from "@/context/language"
import { localeCoverage } from "@/context/language"
import { GROUPS, LANGUAGES, direction, findLanguage, searchLanguages, type Language } from "@/i18n/languages"
import { SettingsCardV2 } from "./parts/layout"
import { SettingsListV2 } from "./parts/list"
import { SettingsRowV2 } from "./parts/row"
import "./settings-v2.css"

const POPULAR = GROUPS.find((group) => group.label === "Popular")

function LanguageRow(props: { entry: Language; active: boolean }) {
  const language = useLanguage()
  return (
    <SettingsRowV2
      title={
        <span class="language-picker-name">
          <span class={`language-picker-flag fi fi-${props.entry.region.toLowerCase()}`} aria-hidden="true" />
          <span class="language-picker-native" dir={direction(props.entry.code)}>
            {props.entry.native}
          </span>
        </span>
      }
      description={
        <span class="language-picker-meta">
          <span>{props.entry.english}</span>
          <span class="language-picker-code">{props.entry.code}</span>
          <Show when={localeCoverage(props.entry.code) === 1}>
            <span class="language-picker-badge">{language.t("settings.language.badge.full")}</span>
          </Show>
          <Show when={localeCoverage(props.entry.code) === 0.25}>
            <span class="language-picker-badge language-picker-badge-partial">
              {language.t("settings.language.badge.partial")}
            </span>
          </Show>
        </span>
      }
    >
      <Show
        when={props.active}
        fallback={
          <ButtonV2
            size="small"
            variant="ghost-muted"
            icon="plus"
            aria-label={`${language.t("settings.tab.language")}: ${props.entry.english}`}
            onClick={() => language.setLocale(props.entry.code)}
          />
        }
      >
        <span class="language-picker-selected" aria-label={language.t("settings.language.badge.full")}>
          <Icon name="check-small" size="small" />
        </span>
      </Show>
    </SettingsRowV2>
  )
}

export function SettingsLanguageV2() {
  const language = useLanguage()
  const [query, setQuery] = createSignal("")

  const current = createMemo(() => findLanguage(language.locale()))
  const popular = createMemo(() =>
    POPULAR ? LANGUAGES.filter((entry) => POPULAR.match(entry) && entry.code !== language.locale()) : [],
  )
  const results = createMemo(() =>
    [...searchLanguages(query())].sort((left, right) => left.english.localeCompare(right.english)),
  )
  const rest = createMemo(() => {
    if (query().trim()) return results()
    const seen = new Set(popular().map((entry) => entry.code))
    return results().filter((entry) => !seen.has(entry.code))
  })

  return (
    <>
      <div class="settings-v2-tab-header">
        <h2 class="settings-v2-tab-title">{language.t("settings.tab.language")}</h2>
      </div>
      <div class="settings-v2-tab-body">
        <SettingsCardV2
          icon="zy-language"
          title={language.t("settings.tab.language")}
          padded
        >
          <div class="language-picker-search">
            <TextInputV2
              type="search"
              value={query()}
              onInput={(event) => setQuery(event.currentTarget.value)}
              placeholder={language.t("settings.language.search.placeholder")}
              aria-label={language.t("settings.language.search.placeholder")}
              leadingIcon={<Icon name="zy-search" size="small" />}
              showClearButton
              onClearClick={() => setQuery("")}
            />
          </div>

          <Show when={!query().trim()}>
            <Show when={current()}>
              {(entry) => (
                <div class="language-picker-section">
                  <SettingsListV2>
                    <LanguageRow entry={entry()} active={true} />
                  </SettingsListV2>
                </div>
              )}
            </Show>
            <div class="language-picker-section">
              <SettingsListV2>
                <For each={popular()}>
                  {(entry) => <LanguageRow entry={entry} active={entry.code === language.locale()} />}
                </For>
              </SettingsListV2>
            </div>
          </Show>

          <div class="language-picker-section">
            <div class="language-picker-section-title">{language.t("settings.language.unit")}</div>
            <Show
              when={rest().length > 0}
              fallback={<p class="settings-v2-empty">{language.t("settings.language.country.empty")}</p>}
            >
              <SettingsListV2>
                <For each={rest()}>
                  {(entry) => <LanguageRow entry={entry} active={entry.code === language.locale()} />}
                </For>
              </SettingsListV2>
            </Show>
          </div>
        </SettingsCardV2>
      </div>
    </>
  )
}
