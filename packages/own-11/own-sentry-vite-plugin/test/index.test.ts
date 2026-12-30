// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterEach, describe, expect, test } from 'bun:test'
import {
  debugIdFor,
  injectReleaseIntoHtml,
  isDebugId,
  releaseScriptTag,
  resolveRelease,
  SentryBuildPlugin,
  sentryVitePlugin,
  withDebugId,
  withMapDebugId,
  type Bundle,
} from '../src/index.ts'

let server: ReturnType<typeof Bun.serve> | null = null

afterEach(() => {
  server?.stop(true)
  server = null
})

function startServer(handler: (request: Request) => Response | Promise<Response>) {
  server = Bun.serve({ port: 0, fetch: handler })
  return `http://localhost:${server.port}`
}

function bundle(): Bundle {
  return {
    'assets/index.js': {
      type: 'chunk',
      fileName: 'assets/index.js',
      code: 'console.log("hello")',
      map: { version: 3, sources: ['src/index.ts'], mappings: 'AAAA' },
    },
    'assets/index.js.map': { type: 'asset', fileName: 'assets/index.js.map', source: '{}' },
    'assets/vendor.js': {
      type: 'chunk',
      fileName: 'assets/vendor.js',
      code: 'console.log("vendor")',
      map: { version: 3, sources: ['vendor.ts'], mappings: 'AAAA' },
    },
    'assets/style.css': { type: 'asset', fileName: 'assets/style.css', source: 'body{}' },
  }
}

describe('release resolution', () => {
  test('derives from package and commit', () => {
    const release = resolveRelease({
      package: { name: 'web', version: '2.1.0' },
      env: { GITHUB_SHA: 'abcdef1234567890' },
    })
    expect(release).toEqual({
      name: 'web',
      version: '2.1.0',
      commit: 'abcdef1234567890',
      release: 'web@2.1.0+abcdef123456',
    })
    expect(resolveRelease({ package: { name: 'web', version: '1.0.0' }, env: {} }).release).toBe('web@1.0.0')
    expect(resolveRelease({ release: 'custom@9.9.9', package: { name: 'web', version: '1.0.0' }, env: {} })).toMatchObject({
      release: 'custom@9.9.9',
      version: '9.9.9',
    })
    expect(resolveRelease({ commit: 'deadbeef', package: { name: 'x', version: '0' }, env: {} }).commit).toBe('deadbeef')
  })

  test('injects the release into html', () => {
    const release = resolveRelease({ release: 'web@1.0.0', env: {} })
    const html = '<html><head><title>x</title></head><body></body></html>'
    const injected = injectReleaseIntoHtml(html, release)
    expect(injected).toContain('<script>window.__ZYRAXON_RELEASE__=')
    expect(injected.indexOf('__ZYRAXON_RELEASE__')).toBeLessThan(injected.indexOf('</head>'))
    expect(injectReleaseIntoHtml(injected, release)).toBe(injected)
    expect(injectReleaseIntoHtml('<html></html>', release)).toStartWith('<script>')
    expect(releaseScriptTag(release)).toContain('"release":"web@1.0.0"')
  })
})

describe('debug ids', () => {
  test('are deterministic uuids', () => {
    const first = debugIdFor('console.log(1)')
    expect(first).toBe(debugIdFor('console.log(1)'))
    expect(first).not.toBe(debugIdFor('console.log(2)'))
    expect(isDebugId(first)).toBe(true)
    expect(isDebugId('nope')).toBe(false)
  })

  test('are added to code and maps idempotently', () => {
    const code = withDebugId('let a = 1', 'abc')
    expect(code).toBe('let a = 1\n//# debugId=abc\n')
    expect(withDebugId(code, 'other')).toBe(code)
    expect(withMapDebugId({ version: 3 }, 'abc')).toEqual({ version: 3, debugId: 'abc' })
  })
})

describe('SentryBuildPlugin', () => {
  test('config enables source maps when uploading', () => {
    const plugin = new SentryBuildPlugin({ uploadSourceMaps: true })
    expect(plugin.config({ build: { outDir: 'dist' } })).toEqual({ build: { outDir: 'dist', sourcemap: true } })
    const disabled = new SentryBuildPlugin({ uploadSourceMaps: false })
    expect(disabled.config({})).toBeUndefined()
  })

  test('generateBundle assigns debug ids and collects uploads', () => {
    const plugin = new SentryBuildPlugin({ release: 'web@1.0.0' })
    const output = bundle()
    plugin.generateBundle({}, output)
    const chunk = output['assets/index.js'] as { code: string; map: Record<string, unknown> }
    expect(chunk.code).toContain('//# debugId=')
    expect(isDebugId(String(chunk.map.debugId))).toBe(true)
    expect(plugin.uploads).toHaveLength(2)
    expect(plugin.uploads[0]).toMatchObject({ fileName: 'assets/index.js', mapFileName: 'assets/index.js.map' })
    expect(plugin.uploads[0]!.size).toBeGreaterThan(0)
    expect(plugin.metrics.chunksProcessed).toBe(2)
    expect(plugin.metrics.bytes).toBeGreaterThan(0)
  })

  test('respects include and exclude filters', () => {
    const plugin = new SentryBuildPlugin({ include: [/index/], exclude: [/vendor/] })
    const output = bundle()
    plugin.generateBundle({}, output)
    expect(plugin.uploads.map((upload) => upload.fileName)).toEqual(['assets/index.js'])
  })

  test('strips maps when configured', () => {
    const plugin = new SentryBuildPlugin({ stripSourceMaps: true })
    const output = bundle()
    output['assets/index.js']!.code = 'let a = 1\n//# sourceMappingURL=index.js.map'
    plugin.generateBundle({}, output)
    expect((output['assets/index.js'] as { map?: unknown }).map).toBeUndefined()
    expect(output['assets/index.js.map']).toBeUndefined()
    expect(output['assets/index.js']!.code).not.toContain('sourceMappingURL')
    expect(plugin.metrics.stripped).toBeGreaterThan(0)
  })

  test('uploads maps with auth headers', async () => {
    const requests: Array<{ url: string; auth: string | null; body: any }> = []
    const url = startServer(async (request) => {
      requests.push({
        url: request.url,
        auth: request.headers.get('authorization'),
        body: await request.json(),
      })
      return new Response('{}')
    })
    const plugin = new SentryBuildPlugin({
      release: 'web@1.0.0',
      url,
      authToken: 'secret-token',
      org: 'zyraxon',
      project: 'web',
    })
    plugin.generateBundle({}, bundle())
    await plugin.upload()
    expect(requests).toHaveLength(1)
    expect(requests[0]!.url).toBe(`${url}/api/0/projects/zyraxon/web/releases/web%401.0.0/files/`)
    expect(requests[0]!.auth).toBe('Bearer secret-token')
    expect(requests[0]!.body.release).toBe('web@1.0.0')
    expect(requests[0]!.body.files).toHaveLength(2)
    expect(plugin.metrics.mapsUploaded).toBe(2)
  })

  test('retries transient upload failures', async () => {
    let attempts = 0
    const url = startServer(() => {
      attempts++
      return attempts < 3 ? new Response('busy', { status: 503 }) : new Response('{}')
    })
    const delays: number[] = []
    const plugin = new SentryBuildPlugin({
      release: 'web@1.0.0',
      url,
      retries: 3,
      retryDelayMillis: 10,
      sleep: async (millis) => void delays.push(millis),
    })
    plugin.generateBundle({}, bundle())
    await plugin.upload()
    expect(attempts).toBe(3)
    expect(plugin.metrics.uploadAttempts).toBe(3)
    expect(plugin.metrics.uploadFailures).toBe(2)
    expect(delays).toEqual([10, 20])
  })

  test('does not retry client errors', async () => {
    let attempts = 0
    const url = startServer(() => {
      attempts++
      return new Response('bad', { status: 400 })
    })
    const plugin = new SentryBuildPlugin({ release: 'x@1', url, retries: 5, sleep: async () => {} })
    await plugin.upload()
    expect(attempts).toBe(1)
    expect(plugin.metrics.lastError).toBe('status 400')
  })

  test('dry run performs no request but writes a manifest', async () => {
    const written: Array<{ path: string; contents: string }> = []
    const plugin = new SentryBuildPlugin({
      release: 'web@1.0.0',
      dryRun: true,
      metadataPath: 'dist/sourcemaps.json',
      writeFile: (path, contents) => void written.push({ path, contents }),
      url: 'http://127.0.0.1:1',
    })
    plugin.generateBundle({}, bundle())
    await plugin.upload()
    expect(written).toHaveLength(1)
    const manifest = JSON.parse(written[0]!.contents)
    expect(manifest.release.release).toBe('web@1.0.0')
    expect(manifest.maps).toHaveLength(2)
    expect(plugin.metrics.uploadAttempts).toBe(0)
  })

  test('warns when no endpoint is configured', async () => {
    const warnings: string[] = []
    const plugin = new SentryBuildPlugin({
      release: 'web@1.0.0',
      env: {},
      logger: { info: () => {}, warn: (message) => void warnings.push(message) },
    })
    plugin.generateBundle({}, bundle())
    await plugin.upload()
    expect(warnings[0]).toContain('no upload endpoint')
  })

  test('vite plugin object wires the hooks', async () => {
    const plugin = sentryVitePlugin({ release: 'web@1.0.0', dryRun: true, injectRelease: true })
    expect(plugin.name).toBe('zyraxon-sentry-vite-plugin')
    expect(plugin.apply).toBe('build')
    expect(plugin.enforce).toBe('post')
    expect(plugin.config!({})).toEqual({ build: { sourcemap: true } })
    plugin.configResolved!({ build: { outDir: 'out' } })
    expect(plugin.transformIndexHtml!('<html><head></head></html>')).toContain('__ZYRAXON_RELEASE__')
    const output = bundle()
    plugin.generateBundle!({ dir: 'out' }, output)
    expect(plugin.api!.uploads).toHaveLength(2)
    expect(plugin.api!.release.release).toBe('web@1.0.0')
    await plugin.closeBundle!()
    expect(plugin.api!.metrics.chunksProcessed).toBe(2)
  })
})
