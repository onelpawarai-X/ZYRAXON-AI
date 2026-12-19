// Copyright (c) 2026 onelpawarai. All rights reserved.

import type { TuiPlugin, TuiPluginApi } from "@zyraxon-ai/plugin/tui"
import type { BuiltinTuiPlugin } from "../builtins"
import { createMemo, Match, Show, Switch } from "solid-js"
import { abbreviateHome } from "../../runtime"
import { useTuiPaths } from "../../context/runtime"
import { useLocal } from "../../context/local"
import { useCommandShortcut } from "../../keymap"
import { useDialog } from "../../ui/dialog"
import { DialogCloudConversations } from "../../component/dialog-cloud-conversations"
import { useHomeSessionDestination } from "../../routes/home/session-destination"

const id = "internal:home-footer"

function Directory(props: { api: TuiPluginApi }) {
  const theme = () => props.api.theme.current
  const destination = useHomeSessionDestination()
  const paths = useTuiPaths()
  const dir = createMemo(() => {
    const selected = destination?.destination()
    if (!selected || selected.type === "new") return
    const out = abbreviateHome(selected.directory, paths.home)
    const branch =
      selected.directory === (props.api.state.path.directory || paths.cwd) ? props.api.state.vcs?.branch : undefined
    if (branch) return out + ":" + branch
    return out
  })

  return <Show when={dir()}>{(value) => <text fg={theme().textMuted}>{value()}</text>}</Show>
}

function Mcp(props: { api: TuiPluginApi }) {
  const theme = () => props.api.theme.current
  const list = createMemo(() => props.api.state.mcp())
  const has = createMemo(() => list().length > 0)
  const err = createMemo(() => list().some((item) => item.status === "failed"))
  const count = createMemo(() => list().filter((item) => item.status === "connected").length)

  return (
    <Show when={has()}>
      <box gap={1} flexDirection="row" flexShrink={0}>
        <text fg={theme().text}>
          <Switch>
            <Match when={err()}>
              <span style={{ fg: theme().error }}>⊙ </span>
            </Match>
            <Match when={true}>
              <span style={{ fg: count() > 0 ? theme().success : theme().textMuted }}>⊙ </span>
            </Match>
          </Switch>
          {count()} MCP
        </text>
        <text fg={theme().textMuted}>/status</text>
      </box>
    </Show>
  )
}

function Hint(props: { api: TuiPluginApi }) {
  const theme = () => props.api.theme.current
  const commandShortcut = useCommandShortcut("command.palette.show")
  const modelShortcut = useCommandShortcut("model.list")
  const agentShortcut = useCommandShortcut("agent.list")
  const local = useLocal()
  const dialog = useDialog()
  const currentModel = createMemo(() => {
    const value = local.model.current()
    if (!value) return undefined
    return `${value.providerID}/${value.modelID}`
  })
  const currentAgent = createMemo(() => local.agent.current()?.name)

  return (
    <box gap={2} flexDirection="row" alignItems="center" flexShrink={0}>
      <text fg={theme().textMuted}>
        {commandShortcut()} commands
      </text>
      <text fg={theme().textMuted}>·</text>
      <text fg={theme().textMuted}>
        {modelShortcut()} model
      </text>
      <Show when={currentModel()}>{(value) => <text fg={theme().text}>{value()}</text>}</Show>
      <Show when={currentAgent()}>
        {(value) => (
          <>
            <text fg={theme().textMuted}>·</text>
            <text fg={theme().textMuted}>
              {agentShortcut()} agent
            </text>
            <text fg={theme().text}>{value()}</text>
          </>
        )}
      </Show>
      <text fg={theme().textMuted}>·</text>
      <text fg={theme().textMuted} onMouseUp={() => dialog.replace(() => <DialogCloudConversations />)}>
        conversation
      </text>
    </box>
  )
}

function Version(props: { api: TuiPluginApi }) {
  const theme = () => props.api.theme.current

  return (
    <box flexShrink={0}>
      <text fg={theme().textMuted}>{props.api.app.version}</text>
    </box>
  )
}

function View(props: { api: TuiPluginApi }) {
  return (
    <box
      width="100%"
      paddingTop={1}
      paddingBottom={1}
      paddingLeft={2}
      paddingRight={2}
      flexDirection="row"
      flexShrink={0}
      gap={2}
    >
      <Directory api={props.api} />
      <Mcp api={props.api} />
      <box flexGrow={1} />
      <Hint api={props.api} />
      <box flexGrow={1} />
      <Version api={props.api} />
    </box>
  )
}

const tui: TuiPlugin = async (api) => {
  api.slots.register({
    order: 100,
    slots: {
      home_footer() {
        return <View api={api} />
      },
    },
  })
}

const plugin: BuiltinTuiPlugin = {
  id,
  tui,
}

export default plugin
