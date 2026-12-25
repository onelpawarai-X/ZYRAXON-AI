// Copyright (c) 2026 onelpawarai. All rights reserved.

import { Dialog, DialogBody, DialogHeader, DialogTitle } from "@zyraxon-ai/ui/v2/dialog-v2"
import { type Component, For, Show, createMemo } from "solid-js"
import { Link } from "../link"
import { useLanguage } from "@/context/language"
import thirdParty from "@/legal/third-party.md?raw"
import ownLibraries from "@/legal/own-libraries.md?raw"
import "./settings-v2.css"

type Entry = { name: string; version: string; licence: string; copyright: string; links: { label: string; href: string }[] }

const cells = (line: string) =>
  line
    .split("|")
    .slice(1, -1)
    .map((cell) => cell.trim())

function parseThirdParty(text: string): Entry[] {
  return text
    .split("\n")
    .filter((line) => line.startsWith("| `"))
    .map((line) => {
      const [name, version, licence, copyright, links] = cells(line)
      const found = [...(links ?? "").matchAll(/\[([^\]]+)\]\((https?:[^)]+)\)/g)].map((m) => ({ label: m[1], href: m[2] }))
      return { name: name.replace(/`/g, ""), version, licence, copyright, links: found }
    })
}

function parseOwn(text: string): { group: string; items: string[] }[] {
  const groups: { group: string; items: string[] }[] = []
  for (const line of text.split("\n")) {
    if (line.startsWith("## ")) groups.push({ group: line.slice(3), items: [] })
    else if (line.startsWith("| `") && groups.length) groups[groups.length - 1].items.push(cells(line)[0].replace(/`/g, ""))
  }
  return groups
}

export const DialogNoticesV2: Component<{ kind: "third-party" | "own" }> = (props) => {
  const language = useLanguage()
  const entries = createMemo(() => parseThirdParty(thirdParty))
  const own = createMemo(() => parseOwn(ownLibraries))

  return (
    <Dialog size="large" class="zy-notices-dialog">
      <DialogHeader>
        <DialogTitle>
          {props.kind === "third-party" ? language.t("settings.about.notices.title") : language.t("settings.about.own.title")}
        </DialogTitle>
      </DialogHeader>
      <DialogBody>
        <div class="zy-notices">
          <p class="zy-about-text">
            {props.kind === "third-party"
              ? language.t("settings.about.notices.intro", { count: String(entries().length) })
              : language.t("settings.about.own.intro")}
          </p>
          <Show when={props.kind === "third-party"}>
            <For each={entries()}>
              {(entry) => (
                <div class="zy-notice-row">
                  <div class="zy-notice-main">
                    <span class="zy-notice-name">{entry.name}</span>
                    <span class="zy-notice-meta">
                      {entry.version} · {entry.licence}
                    </span>
                  </div>
                  <div class="zy-notice-copy">{entry.copyright}</div>
                  <div class="zy-notice-links">
                    <For each={entry.links}>
                      {(link) => (
                        <Link class="settings-v2-link" href={link.href}>
                          {link.label}
                        </Link>
                      )}
                    </For>
                  </div>
                </div>
              )}
            </For>
          </Show>
          <Show when={props.kind === "own"}>
            <For each={own()}>
              {(group) => (
                <div class="zy-notice-group">
                  <div class="zy-notice-group-title">{group.group}</div>
                  <div class="zy-notice-chips">
                    <For each={group.items}>{(item) => <span class="zy-notice-chip">{item}</span>}</For>
                  </div>
                </div>
              )}
            </For>
          </Show>
        </div>
      </DialogBody>
    </Dialog>
  )
}
