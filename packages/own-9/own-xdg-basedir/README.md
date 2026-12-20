# @zyraxon-ai/own-xdg-basedir

> Own-stack replacement for `xdg-basedir` · zero runtime dependencies · MIT

XDG base directories as a pure function of environment, platform and home.

## Highlights
- `resolveXdg({ env, platform, home })` returns `data`, `config`, `cache`, `state` and `runtime` with Linux (`~/.local/share`, `~/.config`), macOS (`~/Library/…`) and Windows (`APPDATA`/`LOCALAPPDATA`) fallbacks.
- Absolute paths only — relative `XDG_*` values are ignored per spec; trailing separators are stripped.
- Helpers: `dataPath()`, `configPath()`, `cachePath()`, `statePath()`, `runtimePath()`, `ensureDir`, `ensureDataDir`, `ensureConfigDir`.

## Usage
```ts
import { dataPath, ensureDataDir } from '@zyraxon-ai/own-xdg-basedir'

ensureDataDir('zyraxon')
const dbFile = dataPath('zyraxon', 'state.db')
```

## Testing

```bash
cd packages/own-9/own-xdg-basedir
bun test
tsc --noEmit -p tsconfig.json
```
