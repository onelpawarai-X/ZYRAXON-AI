# own-sentry-vite-plugin

> Replaces `@sentry/vite-plugin` · `@zyraxon-ai/own-sentry-vite-plugin` · MIT · zero runtime dependencies

Build-time release injection, deterministic debug IDs for chunks and maps, optional map stripping and upload with retries and a manifest fallback.

## API

- `sentryVitePlugin(config)` — Vite/Rollup plugin with `config`, `transformIndexHtml`, `generateBundle` and `closeBundle` hooks
- `resolveRelease(config)` — explicit release, or `name@version+commit` from package metadata and CI env
- `debugIdFor(content)` — deterministic UUID-format debug IDs
- `SentryBuildPlugin` — the implementation, usable from any bundler

## Usage

```ts
import { sentryVitePlugin } from '@zyraxon-ai/own-sentry-vite-plugin'

export default {
  plugins: [
    sentryVitePlugin({
      org: 'zyraxon',
      project: 'web',
      authToken: process.env.SENTRY_AUTH_TOKEN,
      package: { name: 'web', version: '1.2.3' },
      stripSourceMaps: true,
    }),
  ],
}
```

## Notes

- Without an upload endpoint the plugin writes a source map manifest instead of failing the build; `dryRun` skips network access entirely.
- Built only on Bun/Node built-ins and sibling `@zyraxon-ai/own-*` packages.
- `bun test` runs the suite; `bun run typecheck` runs the package typecheck.
