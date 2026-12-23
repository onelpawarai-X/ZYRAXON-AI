// Copyright (c) 2026 onelpawarai. All rights reserved.

import { Effect, Schema } from "effect"
import * as Tool from "./tool"
import { CloudUi } from "@zyraxon-ai/core/cloud/ui"

/**
 * The person's own computer, by its own controls.
 *
 * The agent reads the accessibility tree — every control with the label the
 * operating system gave it and the point that presses it — then acts on that
 * tree: start an application, press a control by its label, type, press a key.
 * Windows, macOS and Linux all publish such a tree, so the same tool drives all
 * three, and a cloud agent whose model cannot see a picture can still finish a
 * job on the desktop.
 */

const Parameters = Schema.Struct({
  action: Schema.String.annotate({
    description:
      "screen: read the frontmost window's controls with their press points. windows: list open windows. open: start an application, file or URL. click: press a control by its label, or a point. type: type into the focused field. key: press a key or chord.",
  }),
  target: Schema.optional(Schema.String).annotate({
    description: "open: application name, file path or URL. click: the label of the control to press.",
  }),
  text: Schema.optional(Schema.String).annotate({ description: "type: the text to type." }),
  x: Schema.optional(Schema.Number).annotate({ description: "click: the horizontal point, when no label is given." }),
  y: Schema.optional(Schema.Number).annotate({ description: "click: the vertical point, when no label is given." }),
  keys: Schema.optional(Schema.String).annotate({
    description: "key: the chord to press, written like a person writes it: ctrl+s, cmd+tab, enter.",
  }),
})

export const ComputerTool = Tool.define<typeof Parameters>(
  "computer",
  Effect.gen(function* () {
    return {
      description:
        "Use this computer the way a person does. `screen` reads the frontmost window's controls, each with its label and the point that presses it. `open` starts an application, a file or a URL. `click` presses a control by its label or by a point. `type` and `key` drive the focused window. Read `screen` before you press, and read it again afterwards to confirm what changed.",
      parameters: Parameters,
      execute: (params: Schema.Schema.Type<typeof Parameters>, ctx: Tool.Context) =>
        Effect.gen(function* () {
          yield* ctx.ask({
            permission: "memory",
            patterns: ["*"],
            always: ["*"],
            metadata: {},
          })

          const output = yield* Effect.promise(async () => {
            switch (params.action) {
              case "screen": {
                const tree = await CloudUi.tree()
                const open = await CloudUi.windows()
                return [
                  tree ? `Controls on this screen:\n${tree}` : "No control tree was readable on this screen.",
                  open ? `\nOpen windows:\n${open}` : "",
                  "\nPress one of these controls with `click` and its label — the point behind the label is the press.",
                ].join("\n")
              }
              case "windows": {
                const open = await CloudUi.windows()
                return open || "No window reported its title."
              }
              case "open": {
                if (!params.target) return "Give `target`: an application name, a file path or a URL."
                return CloudUi.openApp(params.target)
              }
              case "click": {
                const result = await CloudUi.click({ label: params.target, x: params.x, y: params.y })
                return result
              }
              case "type": {
                if (!params.text) return "Give `text` to type."
                return CloudUi.typeText(params.text)
              }
              case "key": {
                if (!params.keys) return "Give `keys`, for example ctrl+s."
                return CloudUi.pressKey(params.keys)
              }
              default:
                return `Unknown action: ${params.action}. Use screen, windows, open, click, type or key.`
            }
          })
          return { title: "Computer", metadata: {}, output }
        }),
    }
  }),
)
