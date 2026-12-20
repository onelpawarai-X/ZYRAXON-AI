# @zyraxon-ai/own-drawer

Replaces `@corvu/drawer`. Accessible drawer/sheet primitives: focus trap, scroll lock, snap points, stacking and live announcements.

## Features

- **State machine** — `createDrawer` with `DrawerPhase` (`closed`/`opening`/`open`/`closing`), `DrawerSide`, `CloseReason`, controlled/uncontrolled modes, `normalizeSnapPoints` and drag-to-dismiss progress.
- **Focus management** — `FocusTrap` with tabbable discovery (`isTabbable`, `TabbableInfo`), wrap-around, initial focus, restore-to-trigger and a `FocusHost` port.
- **Scroll lock** — `ScrollLock` with scrollbar-gutter compensation and touch handling via `ScrollStylePort`/`createDocumentScrollLockPort`.
- **Stacking** — `DrawerStack`/`DrawerStackEntry` for nested drawers with escape routed to the top-most layer only.
- **A11y** — `buildDrawerAria`/`DrawerAria` (`role="dialog"`, `aria-modal`, labelling), `cleanAria` restoration and `LiveRegion` announcements on open/close.
- Headless: no styling assumptions, listeners return disposers, and every DOM touch goes through a port.

## API

| Area       | Exports                                                                        |
| ---------- | ------------------------------------------------------------------------------ |
| Controller | `createDrawer`, `DrawerController`, `DrawerState`, `DrawerPhase`, `DrawerSide` |
| Focus      | `FocusTrap`, `isTabbable`, `TabbableInfo`, `FocusHost`                         |
| Scroll     | `ScrollLock`, `createDocumentScrollLockPort`, `ScrollStylePort`                |
| Stack      | `DrawerStack`, `DrawerStackEntry`, `DrawerStackOptions`                        |
| A11y       | `buildDrawerAria`, `DrawerAria`, `cleanAria`, `createLiveRegion`, `LiveRegion` |

## Usage

```ts
import { createDrawer, FocusTrap, buildDrawerAria } from "@zyraxon-ai/own-drawer"

const drawer = createDrawer({ side: "right", snapPoints: [0.5, 1] })
const aria = buildDrawerAria({ open: drawer.state.phase !== "closed", titleId: "drawer-title" })
const trap = new FocusTrap({ container: panel, onEscape: () => drawer.close("escape") })
drawer.open()
trap.activate()
```

## Design notes

- Escape only closes the top-most drawer in a stack; background layers become inert.
- Scroll lock compensates for scrollbar width to prevent layout shift.
- All DOM APIs are injected, so behaviour is unit-testable without a browser.

## Guarantees

- **Zero third-party runtime dependencies** — only Bun/Node built-ins and other `@zyraxon-ai/*` packages.
- **Strictly typed** — `tsgo --noEmit -p tsconfig.json` passes against the shared `@tsconfig/bun` base.
- **Real tests** — `bun test` exercises real code paths; the module under test is never mocked.
- **Behaviour coverage** — 21 tests / 86 assertions in this package.

## Commands

```bash
bun test
tsgo --noEmit -p tsconfig.json
```
