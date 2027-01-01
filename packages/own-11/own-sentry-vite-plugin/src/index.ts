// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Build-time release and source map plugin.
 *
 * Runs as a Vite/Rollup plugin (`config`, `transformIndexHtml`, `generateBundle`,
 * `closeBundle`) but depends only on the plugin contract, so it can be driven by
 * any bundler. It resolves a release, injects it into the HTML entry, assigns
 * deterministic debug IDs to chunks and maps, optionally strips maps from the
 * output and uploads everything with retries and a local manifest fallback.
 */

export interface SourceMapUpload {
  fileName: string
  mapFileName: string
  debugId: string
  size: number
}

export interface ReleaseInfo {
  name: string
  version: string
  commit: string | null
  release: string
}

export interface PackageInfo {
  name: string
  version: string
}

export interface PluginConfig {
  /** Explicit release string; otherwise derived from package + commit. */
  release?: string
  /** Package metadata used to derive the release. */
  package?: PackageInfo
  /** Commit SHA override (defaults to CI env vars). */
  commit?: string
  /** Upload endpoint (defaults to `SENTRY_URL`/`ZYRAXON_TELEMETRY_URL`). */
  url?: string
  authToken?: string
  org?: string
  project?: string
  /** Only these files are uploaded/stripped (default: everything). */
  include?: RegExp[]
  exclude?: RegExp[]
  injectRelease?: boolean
  uploadSourceMaps?: boolean
  stripSourceMaps?: boolean
  dryRun?: boolean
  retries?: number
  retryDelayMillis?: number
  /** Local manifest path written when no endpoint is configured. */
  metadataPath?: string
  env?: Record<string, string | undefined>
  fetch?: typeof fetch
  now?: () => number
  sleep?: (millis: number) => Promise<void>
  writeFile?: (path: string, contents: string) => void
  logger?: { info(message: string): void; warn(message: string): void }
}

export interface PluginMetrics {
  injected: number
  chunksProcessed: number
  mapsUploaded: number
  uploadAttempts: number
  uploadFailures: number
  stripped: number
  bytes: number
  lastError?: string
}

export interface BundleChunk {
  type: 'chunk' | 'asset'
  fileName: string
  code?: string
  source?: string | Uint8Array
  map?: unknown
  names?: string[]
}

export type Bundle = Record<string, BundleChunk>

export interface VitePlugin {
  name: string
  apply?: 'build' | 'serve' | ((config: unknown, env: unknown) => boolean)
  enforce?: 'pre' | 'post'
  config?: (config: Record<string, unknown>) => Record<string, unknown> | void
  configResolved?: (config: { root?: string; build?: { outDir?: string }; base?: string }) => void
  transformIndexHtml?: (html: string) => string | { html: string; tags: Array<Record<string, unknown>> }
  generateBundle?: (options: { dir?: string }, bundle: Bundle) => void
  closeBundle?: () => Promise<void>
  api?: {
    release: ReleaseInfo
    metrics: PluginMetrics
    uploads: SourceMapUpload[]
    upload(): Promise<void>
  }
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** Deterministic 128-bit id derived from content (debug-ID format). */
export function debugIdFor(content: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x01000193
  let h3 = 0x9e3779b9
  let h4 = 0x85ebca6b
  for (let i = 0; i < content.length; i++) {
    const code = content.charCodeAt(i)
    h1 = Math.imul(h1 ^ code, 0x01000193)
    h2 = Math.imul(h2 + code, 0x85ebca6b)
    h3 = Math.imul(h3 ^ (code + i), 0xc2b2ae35)
    h4 = Math.imul(h4 + (code ^ i), 0x27d4eb2f)
  }
  const hex = [h1, h2, h3, h4].map((value) => (value >>> 0).toString(16).padStart(8, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`
}

export function isDebugId(value: string): boolean {
  return UUID_PATTERN.test(value)
}

/** Resolve the release from explicit config, package metadata and CI env. */
export function resolveRelease(config: PluginConfig): ReleaseInfo {
  const env = config.env ?? process.env
  const commit =
    config.commit ??
    env.ZYRAXON_COMMIT ??
    env.GITHUB_SHA ??
    env.VERCEL_GIT_COMMIT_SHA ??
    env.CI_COMMIT_SHA ??
    null
  const pkg = config.package ?? { name: 'zyraxon-app', version: '0.0.0' }
  if (config.release) {
    const explicit = config.release
    const version = explicit.includes('@') ? explicit.split('@').at(-1)! : pkg.version
    return { name: explicit, version, commit, release: explicit }
  }
  const release = commit ? `${pkg.name}@${pkg.version}+${commit.slice(0, 12)}` : `${pkg.name}@${pkg.version}`
  return { name: pkg.name, version: pkg.version, commit, release }
}

/** Build the `<script>` tag that exposes the release to the browser runtime. */
export function releaseScriptTag(release: ReleaseInfo): string {
  const payload = JSON.stringify({
    release: release.release,
    version: release.version,
    commit: release.commit,
  })
  return `<script>window.__ZYRAXON_RELEASE__=${payload};</script>`
}

export function injectReleaseIntoHtml(html: string, release: ReleaseInfo): string {
  const tag = releaseScriptTag(release)
  if (html.includes('__ZYRAXON_RELEASE__')) return html
  if (html.includes('</head>')) return html.replace('</head>', `${tag}\n</head>`)
  return `${tag}\n${html}`
}

export function withDebugId(code: string, debugId: string): string {
  if (code.includes('debugId=')) return code
  return `${code}\n//# debugId=${debugId}\n`
}

export function withMapDebugId(map: Record<string, unknown>, debugId: string): Record<string, unknown> {
  return { ...map, debugId }
}

function matches(fileName: string, patterns: RegExp[] | undefined): boolean {
  if (!patterns || patterns.length === 0) return false
  return patterns.some((pattern) => pattern.test(fileName))
}

/** The plugin implementation, exposed for tests and custom bundlers. */
export class SentryBuildPlugin {
  readonly name = 'zyraxon-sentry-vite-plugin'
  readonly metrics: PluginMetrics = {
    injected: 0,
    chunksProcessed: 0,
    mapsUploaded: 0,
    uploadAttempts: 0,
    uploadFailures: 0,
    stripped: 0,
    bytes: 0,
  }
  readonly release: ReleaseInfo
  readonly uploads: SourceMapUpload[] = []
  private readonly logger: { info(message: string): void; warn(message: string): void }
  private readonly sleep: (millis: number) => Promise<void>
  private resolvedOutDir = 'dist'

  constructor(private readonly options: PluginConfig = {}) {
    this.release = resolveRelease(options)
    this.logger = options.logger ?? { info: () => {}, warn: () => {} }
    this.sleep =
      options.sleep ??
      ((millis) =>
        new Promise((resolve) => {
          const timer = setTimeout(resolve, millis)
          timer.unref?.()
        }))
  }

  /** Ensure the bundler emits source maps when they are needed. */
  config(bundlerConfig: Record<string, unknown>): Record<string, unknown> | void {
    if (this.options.uploadSourceMaps === false && this.options.stripSourceMaps !== true) return
    const build = (bundlerConfig.build as Record<string, unknown> | undefined) ?? {}
    return { ...bundlerConfig, build: { ...build, sourcemap: true } }
  }

  configResolved(config: { build?: { outDir?: string } }): void {
    if (config.build?.outDir) this.resolvedOutDir = config.build.outDir
  }

  transformIndexHtml(html: string): string {
    if (this.options.injectRelease === false) return html
    const injected = injectReleaseIntoHtml(html, this.release)
    if (injected !== html) this.metrics.injected++
    return injected
  }

  generateBundle(_options: { dir?: string }, bundle: Bundle): void {
    for (const [fileName, item] of Object.entries(bundle)) {
      if (item.type !== 'chunk' || !item.map || typeof item.code !== 'string') continue
      if (this.options.include && !matches(fileName, this.options.include)) continue
      if (matches(fileName, this.options.exclude)) continue
      this.metrics.chunksProcessed++
      const map = (typeof item.map === 'string' ? JSON.parse(item.map) : item.map) as Record<string, unknown>
      const debugId = debugIdFor(item.code)
      item.code = withDebugId(item.code, debugId)
      item.map = withMapDebugId(map, debugId)
      const mapFileName = `${fileName}.map`
      const serialized = JSON.stringify(item.map)
      this.uploads.push({
        fileName,
        mapFileName,
        debugId,
        size: new TextEncoder().encode(serialized).byteLength,
      })
      this.metrics.bytes += new TextEncoder().encode(serialized).byteLength
      if (this.options.stripSourceMaps) {
        delete item.map
        if (bundle[mapFileName]) {
          delete bundle[mapFileName]
          this.metrics.stripped++
        }
        item.code = item.code.replace(/\n?\/\/# sourceMappingURL=.*$/m, '')
        this.metrics.stripped++
      }
    }
  }

  private uploadUrl(): string | null {
    const env = this.options.env ?? process.env
    const base = this.options.url ?? env.ZYRAXON_TELEMETRY_URL ?? env.SENTRY_URL
    if (!base) return null
    const org = this.options.org ?? 'zyraxon'
    const project = this.options.project ?? this.options.package?.name ?? 'app'
    return `${base.replace(/\/+$/, '')}/api/0/projects/${org}/${project}/releases/${encodeURIComponent(
      this.release.release,
    )}/files/`
  }

  /** Upload collected maps (or write a manifest when no endpoint exists). */
  async upload(): Promise<void> {
    const manifest = JSON.stringify(
      { release: this.release, outDir: this.resolvedOutDir, maps: this.uploads },
      null,
      2,
    )
    if (this.options.metadataPath && this.options.writeFile) {
      this.options.writeFile(this.options.metadataPath, manifest)
      this.logger.info(`wrote source map manifest to ${this.options.metadataPath}`)
    }
    if (this.options.dryRun) return
    const url = this.uploadUrl()
    if (!url) {
      if (!this.options.metadataPath) this.logger.warn('no upload endpoint configured; source maps were not uploaded')
      return
    }
    const fetchImpl = this.options.fetch ?? fetch
    const attempts = Math.max(1, this.options.retries ?? 3)
    const payload = JSON.stringify({
      release: this.release.release,
      commit: this.release.commit,
      files: this.uploads,
    })
    for (let attempt = 1; attempt <= attempts; attempt++) {
      this.metrics.uploadAttempts++
      try {
        const response = await fetchImpl(url, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(this.options.authToken ? { authorization: `Bearer ${this.options.authToken}` } : {}),
          },
          body: payload,
        })
        if (response.ok) {
          this.metrics.mapsUploaded = this.uploads.length
          this.logger.info(`uploaded ${this.uploads.length} source maps for ${this.release.release}`)
          return
        }
        this.metrics.uploadFailures++
        this.metrics.lastError = `status ${response.status}`
        if (response.status < 500 && response.status !== 429) return
      } catch (error) {
        this.metrics.uploadFailures++
        this.metrics.lastError = (error as Error).message
      }
      if (attempt < attempts) await this.sleep((this.options.retryDelayMillis ?? 100) * attempt)
    }
  }

  async closeBundle(): Promise<void> {
    await this.upload()
  }

  /** Vite plugin object. */
  toVitePlugin(): VitePlugin {
    return {
      name: this.name,
      apply: 'build',
      enforce: 'post',
      config: (bundlerConfig) => this.config(bundlerConfig) as Record<string, unknown> | void,
      configResolved: (config) => this.configResolved(config),
      transformIndexHtml: (html) => this.transformIndexHtml(html),
      generateBundle: (options, bundle) => this.generateBundle(options, bundle),
      closeBundle: () => this.closeBundle(),
      api: {
        release: this.release,
        metrics: this.metrics,
        uploads: this.uploads,
        upload: () => this.upload(),
      },
    }
  }
}

export function sentryVitePlugin(config: PluginConfig = {}): VitePlugin {
  return new SentryBuildPlugin(config).toVitePlugin()
}
