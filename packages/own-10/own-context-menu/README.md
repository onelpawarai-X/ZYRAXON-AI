# @zyraxon-ai/own-context-menu

**Context menu builder** — replaces `electron-context-menu`.

Builds context-menu templates from web-contents params: selection, links, images, editable fields, spellcheck and custom items.

## Highlights

- Selection, link, image and editable-field menus with correct separators
- Spellcheck suggestions and add-to-dictionary actions
- Localisable labels, `prepend`/`append` hooks and `shouldShowMenu` gating
- Deterministic normalisation of duplicate and trailing separators

## Usage

```ts
import { buildContextMenu } from '@zyraxon-ai/own-context-menu'

window.webContents.on('context-menu', (_event, params) => {
  const template = buildContextMenu(params, {
    showInspectElement: true,
    showSaveImageAs: true,
    onAction: (action, params) => telemetry.track('context-menu', { action, x: params.x, y: params.y }),
  })
  Menu.buildFromTemplate(template).popup()
})
```

## API

`buildContextMenu`, `normalize`, `triggerAction`, `DEFAULT_LABELS`, `ContextMenuItem`, `ContextMenuOptions`.

## Design notes

- Pure template builder: no DOM or native dependency, so it is trivially testable and reusable in other shells.

## Testing

```sh
bun test          # behavioural tests, real code paths (no mocks of this package)
bun run typecheck # tsc --noEmit
```

Zero external runtime dependencies. Typed end to end; every subsystem exposes counters through a `metrics` object for observability.
