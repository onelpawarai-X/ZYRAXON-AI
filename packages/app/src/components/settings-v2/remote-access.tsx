// Copyright (c) 2026 onelpawarai. All rights reserved.

import { ButtonV2 } from "@zyraxon-ai/ui/v2/button-v2"
import { TextInputV2 } from "@zyraxon-ai/ui/v2/text-input-v2"
import { Switch } from "@zyraxon-ai/ui/v2/switch-v2"
import { type Component, For, Show, createEffect, createResource, createSignal, onCleanup } from "solid-js"
import { useLanguage } from "@/context/language"
import { usePlatform } from "@/context/platform"
import { SettingsListV2 } from "./parts/list"
import { SettingsRowV2 } from "./parts/row"
import "./settings-v2.css"

export const RemoteAccessV2: Component = () => {
  const language = useLanguage()
  const platform = usePlatform()
  const api = platform.remoteAccess
  const [state, { refetch, mutate }] = createResource(() => api?.get())
  const [username, setUsername] = createSignal("")
  const [password, setPassword] = createSignal("")
  const [link, setLink] = createSignal("")
  const [copied, setCopied] = createSignal(false)
  const [saved, setSaved] = createSignal(false)
  const [resetDone, setResetDone] = createSignal(false)

  createEffect(() => {
    const current = state()
    if (!current) return
    setUsername(current.username)
    setPassword(current.password)
  })

  // The tunnel reports its address a few seconds after it starts.
  createEffect(() => {
    const status = state()?.tunnelState.status
    if (status !== "starting") return
    const timer = setInterval(() => void refetch(), 1500)
    onCleanup(() => clearInterval(timer))
  })

  const update = async (patch: Parameters<NonNullable<typeof api>["set"]>[0]) => {
    if (!api) return
    mutate(await api.set(patch))
    setLink("")
  }

  const saveLogin = async () => {
    await update({ username: username(), password: password() })
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  const reset = async () => {
    if (!api?.reset) return
    mutate(await api.reset())
    setLink("")
    setResetDone(true)
    setTimeout(() => setResetDone(false), 2000)
  }

  // The link has to exist even when the tunnel is still opening or the machine has
  // no network address of its own, so this computer is always offered.
  const bases = () => {
    const current = state()
    if (!current) return []
    const tunnel = current.tunnelState.status === "on" && current.tunnelState.url ? [current.tunnelState.url] : []
    const addresses = current.addresses.map((address) => `http://${address}:${current.port}`)
    return [...tunnel, ...addresses, `http://127.0.0.1:${current.port}`]
  }

  const generate = (base: string) => {
    const current = state()
    if (!current) return
    setCopied(false)
    const token = btoa(`${current.username}:${current.password}`)
    setLink(`${base}/?auth_token=${encodeURIComponent(token)}`)
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link())
      setCopied(true)
    } catch {}
  }

  return (
    <Show when={api}>
      <div class="settings-v2-section">
        <h3 class="settings-v2-section-title">{language.t("settings.remote.title")}</h3>
        <p class="zy-about-text">{language.t("settings.remote.description")}</p>
        <SettingsListV2>
          <SettingsRowV2
            title={language.t("settings.remote.enable.title")}
            description={state()?.error || language.t("settings.remote.enable.description")}
          >
            <Switch
              checked={state()?.enabled ?? false}
              onChange={(value) => void update({ enabled: value })}
              data-action="settings-remote-toggle"
            />
          </SettingsRowV2>

          <Show when={state()?.enabled}>
            <SettingsRowV2
              title={language.t("settings.remote.login.title")}
              description={language.t("settings.remote.login.description")}
            >
              <div class="zy-remote-login">
                <TextInputV2
                  appearance="base"
                  value={username()}
                  placeholder={language.t("settings.remote.username")}
                  spellcheck={false}
                  autocomplete="off"
                  onInput={(event) => setUsername(event.currentTarget.value)}
                />
                <TextInputV2
                  appearance="base"
                  value={password()}
                  placeholder={language.t("settings.remote.password")}
                  spellcheck={false}
                  autocomplete="off"
                  onInput={(event) => setPassword(event.currentTarget.value)}
                />
                <ButtonV2
                  size="normal"
                  variant="neutral"
                  disabled={!username().trim() || password().length < 4}
                  onClick={() => void saveLogin()}
                >
                  {saved() ? language.t("settings.remote.saved") : language.t("settings.remote.save")}
                </ButtonV2>
              </div>
            </SettingsRowV2>

            <SettingsRowV2
              title={language.t("settings.remote.tunnel.title")}
              description={
                state()?.tunnelState.status === "error"
                  ? state()!.tunnelState.message
                  : state()?.tunnelState.status === "starting"
                    ? state()!.tunnelState.message
                    : language.t("settings.remote.tunnel.description")
              }
            >
              <Switch
                checked={state()?.tunnel ?? false}
                onChange={(value) => void update({ tunnel: value })}
                data-action="settings-remote-tunnel"
              />
            </SettingsRowV2>

            <SettingsRowV2
              title={language.t("settings.remote.reset.title")}
              description={language.t("settings.remote.reset.description")}
            >
              <ButtonV2 size="small" variant="neutral" onClick={() => void reset()}>
                {resetDone() ? language.t("settings.remote.reset.done") : language.t("settings.remote.reset.action")}
              </ButtonV2>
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
          </Show>
        </SettingsListV2>
      </div>
    </Show>
  )
}
