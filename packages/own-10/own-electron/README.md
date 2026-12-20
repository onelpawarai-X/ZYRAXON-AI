# @zyraxon-ai/own-electron

**Desktop application runtime** — replaces `electron`.

Driver-based desktop runtime: app lifecycle, single-instance lock, windows, web contents, IPC, sessions, menus, tray, dialogs, shell, screen and protocols.

## Highlights

- Single-instance locking with stale-lock recovery and `second-instance` events
- Windows, web contents, zoom/title/devtools and session partitions
- Typed IPC (main ↔ renderer) with reply channels and `invoke`
- Cookie jars, permission decisions, menus, tray, dialogs, clipboard and custom protocols
- `HeadlessDriver` for CI and headless smoke tests

## Usage

```ts
import { createApp } from '@zyraxon-ai/own-electron'

const app = createApp()
if (!app.requestSingleInstanceLock()) app.quit()
await app.whenReady()
const window = app.createWindow({ title: 'ZYRAXON', width: 1280, height: 800 })
app.ipcMain.handle('ping', (event, value) => event.reply('pong', value))
await window.loadURL('app://index.html')
```

## API

`App` (`whenReady`, `createWindow`, `session`, `requestSingleInstanceLock`, `handle`, `quit`), `BrowserWindow`, `WebContents`, `IpcMain`, `IpcRenderer`, `Session`, `Menu`, `Tray`, `NativeTheme`, `PowerMonitor`, `HeadlessDriver`.

## Design notes

- The native layer is an injectable `Driver`; the headless driver is a supported target, not a test double.
- `openExternal` only allows `http(s)` and `mailto` URLs.
- IPC replies are routed to the originating window only.

## Testing

```sh
bun test          # behavioural tests, real code paths (no mocks of this package)
bun run typecheck # tsc --noEmit
```

Zero external runtime dependencies. Typed end to end; every subsystem exposes counters through a `metrics` object for observability.
