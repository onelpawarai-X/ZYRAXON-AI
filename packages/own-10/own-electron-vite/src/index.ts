// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Electron build tooling.
 *
 * Replaces `electron-vite`: config resolution for main/preload/renderer bundles,
 * dependency externalisation, define/env injection, build orchestration through
 * Bun's native bundler and a dev loop that restarts the main process when
 * sources change.
 */
import { existsSync, mkdirSync, readFileSync, watch, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'

export interface TargetConfig {
  /** Entry file, relative to the project root. */
  entry: string
  outDir?: string
  /** Extra modules that must stay external (e.g. native addons). */
  external?: string[]
  define?: Record<string, string>
  format?: 'esm' | 'cjs'
  target?: 'bun' | 'node' | 'browser'
  minify?: boolean
  sourcemap?: boolean
}

export interface BuildConfig {
  root?: string
  main?: TargetConfig
  preload?: TargetConfig
  renderer?: TargetConfig
  /** Treat every dependency in package.json as external (default true). */
  externalizeDeps?: boolean
  define?: Record<string, string>
  outDir?: string
}

export interface ResolvedTarget {
  name: 'main' | 'preload' | 'renderer'
  entry: string
  outDir: string
  outfile: string
  external: string[]
  define: Record<string, string>
  format: 'esm' | 'cjs'
  target: 'bun' | 'node' | 'browser'
  minify: boolean
  sourcemap: boolean
}

export interface ResolvedConfig {
  root: string
  outDir: string
  targets: ResolvedTarget[]
  define: Record<string, string>
}

export interface BuildArtifact {
  target: 'main' | 'preload' | 'renderer'
  path: string
  bytes: number
  imports: string[]
}

export interface BuildResult {
  artifacts: BuildArtifact[]
  durationMs: number
  warnings: string[]
}

export interface BuildSystem {
  build(options: {
    entrypoints: string[]
    outdir?: string
    target?: 'bun' | 'node' | 'browser'
    external?: string[]
    define?: Record<string, string>
    format?: 'esm' | 'cjs'
    minify?: boolean
    sourcemap?: 'none' | 'linked' | 'inline' | 'external'
    naming?: string
  }): Promise<{ success: boolean; logs: unknown[]; outputs: { path: string; size?: number; kind: string }[] }>
}

export function defineConfig(config: BuildConfig): BuildConfig {
  return config
}

export function loadPackageJson(root: string): { name?: string; version?: string; main?: string; dependencies?: Record<string, string>; devDependencies?: Record<string, string> } {
  const path = join(root, 'package.json')
  if (!existsSync(path)) return {}
  return JSON.parse(readFileSync(path, 'utf8'))
}

export function externalPackages(root: string): string[] {
  const pkg = loadPackageJson(root)
  return [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})]
}

/** Collect `VITE_`/`ZYRAXON_` environment variables as compile-time defines. */
export function envDefines(env: Record<string, string | undefined> = process.env, prefixes = ['VITE_', 'ZYRAXON_']): Record<string, string> {
  const defines: Record<string, string> = {}
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) continue
    if (!prefixes.some((prefix) => key.startsWith(prefix))) continue
    defines[`import.meta.env.${key}`] = JSON.stringify(value)
    defines[`process.env.${key}`] = JSON.stringify(value)
  }
  return defines
}

export function resolveConfig(config: BuildConfig, env: Record<string, string | undefined> = process.env): ResolvedConfig {
  const root = resolve(config.root ?? process.cwd())
  const outDir = resolve(root, config.outDir ?? 'dist')
  const dependencyExternal = config.externalizeDeps === false ? [] : externalPackages(root)
  const globalDefine = { ...envDefines(env), ...config.define }
  const targets: ResolvedTarget[] = []
  const entries: [ResolvedTarget['name'], TargetConfig | undefined, string][] = [
    ['main', config.main, 'esm'],
    ['preload', config.preload, 'cjs'],
    ['renderer', config.renderer, 'esm'],
  ]
  for (const [name, target, defaultFormat] of entries) {
    if (!target) continue
    const entry = resolve(root, target.entry)
    const targetOutDir = resolve(outDir, name)
    const extension = target.format === 'cjs' || (target.format ?? defaultFormat) === 'cjs' ? 'cjs' : 'mjs'
    targets.push({
      name,
      entry,
      outDir: targetOutDir,
      outfile: join(targetOutDir, `index.${extension}`),
      external: [...new Set([...dependencyExternal, ...(target.external ?? [])])],
      define: { ...globalDefine, ...target.define },
      format: target.format ?? (defaultFormat as 'esm' | 'cjs'),
      target: target.target ?? (name === 'renderer' ? 'browser' : 'node'),
      minify: target.minify ?? false,
      sourcemap: target.sourcemap ?? true,
    })
  }
  if (targets.length === 0) throw new Error('electron-vite: at least one of main, preload or renderer must be configured')
  return { root, outDir, targets, define: globalDefine }
}

export interface BuilderOptions {
  system?: BuildSystem
}

export class ElectronBuilder {
  private readonly system: BuildSystem
  readonly metrics = { builds: 0, files: 0, bytes: 0 }

  constructor(options: BuilderOptions = {}) {
    const bun = (globalThis as { Bun?: { build: BuildSystem['build'] } }).Bun
    if (!options.system && !bun?.build) throw new Error('electron-vite: no bundler available (Bun.build is required)')
    this.system = options.system ?? { build: (options) => bun!.build(options as never) as never }
  }

  async build(config: BuildConfig, env: Record<string, string | undefined> = process.env): Promise<BuildResult> {
    const started = performance.now()
    const resolved = resolveConfig(config, env)
    const artifacts: BuildArtifact[] = []
    const warnings: string[] = []
    for (const target of resolved.targets) {
      if (!existsSync(target.entry)) {
        warnings.push(`missing entry for ${target.name}: ${target.entry}`)
        continue
      }
      mkdirSync(target.outDir, { recursive: true })
      const result = await this.system.build({
        entrypoints: [target.entry],
        outdir: target.outDir,
        target: target.target,
        external: target.external,
        define: target.define,
        format: target.format,
        minify: target.minify,
        sourcemap: target.sourcemap ? 'linked' : 'none',
        naming: target.format === 'cjs' ? 'index.cjs' : 'index.mjs',
      })
      if (!result.success) {
        throw new Error(`electron-vite: build failed for ${target.name}: ${JSON.stringify(result.logs)}`)
      }
      for (const output of result.outputs) {
        if (output.kind !== 'entry-point' && output.kind !== 'chunk' && output.kind !== 'asset') continue
        artifacts.push({
          target: target.name,
          path: output.path,
          bytes: output.size ?? (existsSync(output.path) ? readFileSync(output.path).byteLength : 0),
          imports: target.external,
        })
      }
      if (target.name === 'main') {
        writeFileSync(
          join(target.outDir, 'package.json'),
          JSON.stringify({ type: target.format === 'cjs' ? 'commonjs' : 'module', main: `index.${target.format === 'cjs' ? 'cjs' : 'mjs'}` }, null, 2),
        )
      }
      this.metrics.builds++
    }
    this.metrics.files += artifacts.length
    this.metrics.bytes += artifacts.reduce((sum, artifact) => sum + artifact.bytes, 0)
    return { artifacts, durationMs: performance.now() - started, warnings }
  }
}

export interface DevServerOptions {
  config: BuildConfig
  /** Spawns the main process; returns a handle with `kill`. */
  spawn?: (entry: string) => { kill(): void; pid?: number }
  /** Debounce for restart, in ms (default 150). */
  debounceMs?: number
  env?: Record<string, string | undefined>
}

/** Watch the main/preload sources and restart the host process on change. */
export class DevServer {
  readonly metrics = { restarts: 0, changes: 0, builds: 0, errors: 0 }
  private watchers: Array<{ close(): void }> = []
  private handle?: { kill(): void; pid?: number }
  private timer: ReturnType<typeof setTimeout> | undefined
  private stopped = false

  constructor(private readonly options: DevServerOptions) {}

  async start(): Promise<void> {
    const resolved = resolveConfig(this.options.config, this.options.env ?? process.env)
    await this.rebuild(resolved)
    const main = resolved.targets.find((target) => target.name === 'main')
    if (main) this.launch(main)
    for (const target of resolved.targets) {
      if (target.name === 'renderer') continue
      const directory = dirname(target.entry)
      if (!existsSync(directory)) continue
      const watcher = watch(directory, { recursive: true }, () => this.schedule(resolved))
      this.watchers.push(watcher)
    }
  }

  private launch(target: ResolvedTarget): void {
    if (!this.options.spawn) return
    this.handle?.kill()
    this.handle = this.options.spawn(target.outfile)
  }

  private schedule(resolved: ResolvedConfig): void {
    this.metrics.changes++
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      void this.rebuild(resolved).then(() => {
        const main = resolved.targets.find((target) => target.name === 'main')
        if (main) this.launch(main)
        this.metrics.restarts++
      })
    }, this.options.debounceMs ?? 150)
  }

  private async rebuild(resolved: ResolvedConfig): Promise<void> {
    const builder = new ElectronBuilder()
    try {
      await builder.build({ ...this.options.config, root: resolved.root, outDir: resolved.outDir }, this.options.env ?? process.env)
      this.metrics.builds++
    } catch (error) {
      this.metrics.errors++
      throw error
    }
  }

  async stop(): Promise<void> {
    this.stopped = true
    if (this.timer) clearTimeout(this.timer)
    for (const watcher of this.watchers) watcher.close()
    this.watchers = []
    this.handle?.kill()
    this.handle = undefined
  }

  get isStopped(): boolean {
    return this.stopped
  }
}

export function createDevServer(options: DevServerOptions): DevServer {
  return new DevServer(options)
}

export function resolveEntryPath(root: string, entry: string): string {
  return isAbsolute(entry) ? entry : join(root, entry)
}
