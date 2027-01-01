// Copyright (c) 2027 onelpawarai. All rights reserved.

import { Plugin } from "@zyraxon-ai/plugin/tui"
import { createMermaidCodeBlockRenderer } from "./markdown.js"
import { resolvezyraxonDiagramPalette } from "./palette.js"

export default Plugin.define({
  id: "zyraxon.merman",
  setup(context) {
    context.markdown.registerCodeBlockRenderer(
      "mermaid",
      createMermaidCodeBlockRenderer(context.renderer, () => ({
        colors: resolvezyraxonDiagramPalette(context.theme, context.themeMode),
      })),
    )
  },
})
