// Copyright (c) 2026 onelpawarai. All rights reserved.

import { ButtonV2 } from "@zyraxon-ai/ui/v2/button-v2"
import { TextInputV2 } from "@zyraxon-ai/ui/v2/text-input-v2"
import { Switch } from "@zyraxon-ai/ui/v2/switch-v2"
import { type Component, For, Show, createMemo, createResource, createSignal } from "solid-js"
import { useLanguage } from "@/context/language"
import { usePlatform } from "@/context/platform"
import { SettingsListV2 } from "./parts/list"
import { SettingsRowV2 } from "./parts/row"
import "./settings-v2.css"

const PUBLIC_KEY = "zyraxon.remoteAccess.publicUrl"

const read = () => {
  try {
    return localStorage.getItem(PUBLIC_KEY) ?? ""
  } catch {
    return ""
  }
}

export const RemoteAccessV2: Component = () => {
  const language = useLanguage()
  const platform = usePlatform()
  const api = platform.remoteAccess
  const [state, { refetch, mutate }] = createResource(() => api?.get())
  const [publicUrl, setPublicUrl] = createSignal(read())
  const [link, setLink] = createSignal("")
  const [copied, setCopied] = createSignal(false)

  const auth = () => btoa(`zyraxon:${state()?.token ?? ""}`).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "")

  const bases = createMemo(() => {
    const current = state()
    if (!current) return []
    const custom = publicUrl().trim().replace(/\/+$/, "")
    const lan = current.addresses.map((address) => `http://${address}:${current.port}`)
    return custom ? [custom, ...lan] : lan
  })

  const generate = (base: string) => {
    setCopied(false)
    setLink(`${base}/?auth_token=${auth()}`)
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link())
      setCopied(true)
    } catch {}
  }

  const update = async (patch: { enabled?: boolean; rotate?: boolean }) => {
    if (!api) return
    mutate(await api.set(patch))
    setLink("")
    if (patch.rotate) await refetch()
  }

  return (
    <Show when={api}>
      <div class="settings-v2-section">
        <h3 class="settings-v2-section-title">{language.t("settings.remote.title")}</h3>
        <p class="zy-about-text">{language.t("settings.remote.description")}</p>
        <SettingsListV2>
          <SettingsRowV2
            title={language.t("settings.remote.enable.title")}
            description={language.t("settings.remote.enable.description")}
          >
            <Switch
              checked={state()?.enabled ?? false}
              onChange={(value) => void update({ enabled: value })}
              data-action="settings-remote-toggle"
            />
          </SettingsRowV2>

          <Show when={state()?.enabled && !state()?.active}>
            <SettingsRowV2
              title={language.t("settings.remote.restart.title")}
              description={language.t("settings.remote.restart.description")}
            >
              <ButtonV2 size="normal" variant="neutral" onClick={() => void api?.apply()}>
                {language.t("settings.remote.restart.action")}
              </ButtonV2>
            </SettingsRowV2>
          </Show>

          <Show when={state()?.enabled && state()?.active}>
            <SettingsRowV2
              title={language.t("settings.remote.public.title")}
              description={language.t("settings.remote.public.description")}
            >
              <div class="w-full sm:w-[280px]">
                <TextInputV2
                  appearance="base"
                  value={publicUrl()}
                  placeholder="https://my-tunnel.example.com"
                  spellcheck={false}
                  onInput={(event) => {
                    setPublicUrl(event.currentTarget.value)
                    try {
                      localStorage.setItem(PUBLIC_KEY, event.currentTarget.value)
                    } catch {}
                  }}
                />
              </div>
            </SettingsRowV2>
            <SettingsRowV2
              title={language.t("settings.remote.generate.title")}
              description={language.t("settings.remote.generate.description")}
            >
              <div class="zy-remote-bases">
                <For each={bases()}>
                  {(base) => (
                    <ButtonV2 size="small" variant="neutral" onClick={() => generate(base)}>
                      {base.replace(/^https?:\/\//, "")}
                    </ButtonV2>
                  )}
                </For>
              </div>
            </SettingsRowV2>
            <Show when={link()}>
              <SettingsRowV2 title={language.t("settings.remote.link.title")} description={language.t("settings.remote.link.description")}>
                <div class="zy-remote-link">
                  <code class="settings-v2-mono zy-remote-code">{link()}</code>
                  <ButtonV2 size="small" variant="neutral" onClick={() => void copy()}>
                    {copied() ? language.t("ui.message.copied") : language.t("ui.message.copy")}
                  </ButtonV2>
                </div>
              </SettingsRowV2>
            </Show>
            <SettingsRowV2
              title={language.t("settings.remote.rotate.title")}
              description={language.t("settings.remote.rotate.description")}
            >
              <ButtonV2 size="normal" variant="danger" onClick={() => void update({ rotate: true }).then(() => api?.apply())}>
                {language.t("settings.remote.rotate.action")}
              </ButtonV2>
            </SettingsRowV2>
          </Show>
        </SettingsListV2>
      </div>
    </Show>
  )
}
