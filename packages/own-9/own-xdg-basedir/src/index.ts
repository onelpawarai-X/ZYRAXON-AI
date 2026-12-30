// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * XDG base directories with platform-aware fallbacks.
 *
 * Resolution is a pure function of `(env, platform, home)` so callers (and tests)
 * never depend on the ambient process state. Paths are absolute and never end in
 * a separator.
 */
import { homedir } from 'node:os'
import { join } from 'node:path'
import { mkdirSync } from 'node:fs'

export interface XdgEnvironment {
  env: Record<string, string | undefined>
  platform: NodeJS.Platform
  home: string
}

export interface XdgPaths {
  data: string
  config: string
  cache: string
  state: string
  runtime: string
}

function stripTrailingSeparator(path: string): string {
  if (path.length <= 1) return path
  return path.replace(/[/\\]+$/, '')
}

function absolute(value: string | undefined): string | undefined {
  if (!value) return undefined
  if (value.startsWith('/') || /^[A-Za-z]:[\\/]/.test(value)) return stripTrailingSeparator(value)
  return undefined
}

/** Resolve every XDG base directory for a given environment. */
export function resolveXdg(
  options: Partial<XdgEnvironment> = {},
): XdgPaths {
  const env = options.env ?? process.env
  const platform = options.platform ?? process.platform
  const home = options.home ?? homedir()

  const windows = platform === 'win32'
  const macos = platform === 'darwin'
  const appData = env.APPDATA ?? join(home, 'AppData', 'Roaming')
  const localAppData = env.LOCALAPPDATA ?? join(home, 'AppData', 'Local')

  const defaults = windows
    ? {
        data: appData,
        config: appData,
        cache: join(localAppData, 'Temp'),
        state: localAppData,
        runtime: join(localAppData, 'Temp'),
      }
    : macos
      ? {
          data: join(home, 'Library', 'Application Support'),
          config: join(home, 'Library', 'Preferences'),
          cache: join(home, 'Library', 'Caches'),
          state: join(home, 'Library', 'Application Support'),
          runtime: env.TMPDIR ?? '/tmp',
        }
      : {
          data: join(home, '.local', 'share'),
          config: join(home, '.config'),
          cache: join(home, '.cache'),
          state: join(home, '.local', 'state'),
          runtime: env.TMPDIR ?? '/tmp',
        }

  return {
    data: absolute(env.XDG_DATA_HOME) ?? defaults.data,
    config: absolute(env.XDG_CONFIG_HOME) ?? defaults.config,
    cache: absolute(env.XDG_CACHE_HOME) ?? defaults.cache,
    state: absolute(env.XDG_STATE_HOME) ?? defaults.state,
    runtime: absolute(env.XDG_RUNTIME_DIR) ?? defaults.runtime,
  }
}

const paths = resolveXdg()

export const xdgData: string = paths.data
export const xdgConfig: string = paths.config
export const xdgCache: string = paths.cache
export const xdgState: string = paths.state
export const xdgRuntime: string = paths.runtime

function build(kind: keyof XdgPaths, segments: string[]): string {
  return join(resolveXdg()[kind], ...segments)
}

export const dataPath = (...segments: string[]): string => build('data', segments)
export const configPath = (...segments: string[]): string => build('config', segments)
export const cachePath = (...segments: string[]): string => build('cache', segments)
export const statePath = (...segments: string[]): string => build('state', segments)
export const runtimePath = (...segments: string[]): string => build('runtime', segments)

/** Create a directory (recursively) and return the path. */
export function ensureDir(path: string): string {
  mkdirSync(path, { recursive: true })
  return path
}

/** Create the data directory for an app and return it. */
export function ensureDataDir(app: string): string {
  return ensureDir(dataPath(app))
}

/** Create the config directory for an app and return it. */
export function ensureConfigDir(app: string): string {
  return ensureDir(configPath(app))
}

/** Relative XDG directory names, useful for diagnostics. */
export const xdgDirectoryNames = ['data', 'config', 'cache', 'state', 'runtime'] as const
export type XdgDirectoryName = (typeof xdgDirectoryNames)[number]

export const xdg = {
  get data(): string {
    return xdgData
  },
  get config(): string {
    return xdgConfig
  },
  get cache(): string {
    return xdgCache
  },
  get state(): string {
    return xdgState
  },
  get runtime(): string {
    return xdgRuntime
  },
} as const
