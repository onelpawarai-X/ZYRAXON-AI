// Copyright (c) 2026 onelpawarai. All rights reserved.

import { FSUtil } from "@zyraxon-ai/core/fs-util"
import { Effect } from "effect"
import { HttpServerRequest, HttpServerResponse } from "effect/unstable/http"
import { createHash } from "node:crypto"
import { existsSync } from "node:fs"
import { join, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"

let embeddedUIPromise: Promise<Record<string, string> | null> | undefined

// The app loads its display fonts from Google Fonts, which is cross-origin, so a
// policy that only allowed `self` silently dropped the fonts (every heading fell
// back to a system face). The origin is named explicitly rather than widening to
// `*`, so the policy still constrains everything else to the app itself.
const FONT_STYLE_ORIGINS = "https://fonts.googleapis.com"
const FONT_FILE_ORIGINS = "https://fonts.gstatic.com"

export const csp = (hash = "") =>
  `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'${hash ? ` 'sha256-${hash}'` : ""}; style-src 'self' 'unsafe-inline' ${FONT_STYLE_ORIGINS}; img-src 'self' data: https:; font-src 'self' data: ${FONT_FILE_ORIGINS}; media-src 'self' data:; frame-src 'self'; connect-src * data:`
export const DEFAULT_CSP = csp()

export function themePreloadHash(body: string) {
  return body.match(/<script\b(?![^>]*\bsrc\s*=)[^>]*\bid=(['"])oc-theme-preload-script\1[^>]*>([\s\S]*?)<\/script>/i)
}

export function cspForHtml(body: string) {
  const match = themePreloadHash(body)
  return csp(match ? createHash("sha256").update(match[2]).digest("base64") : "")
}

export function embeddedUI(disableEmbeddedWebUi: boolean) {
  if (disableEmbeddedWebUi) return Promise.resolve(null)
  return (embeddedUIPromise ??=
    // The generated file lives at the package root, so a relative specifier is
    // what resolves both from source (`bun run src/index.ts`) and from the
    // compiled binary. A bare `zyraxon-web-ui.gen.ts` specifier only resolves in
    // the bunfs-compiled binary and fails in dev.
    import("../../../zyraxon-web-ui.gen.ts").then((module) => module.default as unknown as Record<string, string>).catch(() => null))
}

/**
 * The app's own interface, and never anything else.
 *
 * This route used to fall through to `https://zyraxonaix.lovable.app` whenever the
 * build carried no embedded UI — so a browser pointed at the server, which is
 * exactly what the remote access link and its tunnel do, got the marketing site
 * instead of the agent. The agent is the only thing this route may serve: the
 * embedded file map, then a directory named by `ZYRAXON_WEB_UI_DIR`, then a page
 * that says this build has no interface.
 */
function localUIDir(): string | undefined {
  const here = fileURLToPath(new URL(".", import.meta.url))
  const candidates = [
    (process.env.ZYRAXON_WEB_UI_DIR ?? "").trim(),
    join(here, "..", "..", "..", "app", "dist"),
    join(here, "..", "..", "..", "..", "app", "dist"),
  ]
  return candidates.find((dir) => dir && existsSync(join(dir, "index.html")))
}

function notFound() {
  return HttpServerResponse.jsonUnsafe({ error: "Not Found" }, { status: 404 })
}

function htmlResponse(body: string) {
  const bytes = new TextEncoder().encode(body)
  const headers = new Headers({ "content-type": "text/html; charset=utf-8" })
  headers.set("content-security-policy", cspForHtml(body))
  return HttpServerResponse.raw(bytes, { headers })
}

function embeddedUIResponse(file: string, body: Uint8Array) {
  const mime = FSUtil.mimeType(file)
  const headers = new Headers({ "content-type": mime })
  if (mime.startsWith("text/html")) {
    headers.set("content-security-policy", cspForHtml(new TextDecoder().decode(body)))
  }
  return HttpServerResponse.raw(body, { headers })
}

export function serveEmbeddedUIEffect(
  requestPath: string,
  fs: FSUtil.Interface,
  embeddedWebUI: Record<string, string>,
) {
  const file = embeddedWebUI[requestPath.replace(/^\//, "")] ?? embeddedWebUI["index.html"] ?? null
  if (!file) return Effect.succeed(notFound())

  return fs.readFile(file).pipe(
    Effect.map((body) => embeddedUIResponse(file, body)),
    Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed(notFound())),
  )
}

/** A path segment is percent-encoded on the wire, a file name on disk is not. */
function decodePath(value: string) {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

function serveLocalUIEffect(requestPath: string, fs: FSUtil.Interface, dir: string) {
  const root = resolve(dir)
  const wanted = resolve(root, decodePath(requestPath).replace(/^\/+/, "") || "index.html")
  // Anything that climbs out of the directory is a traversal attempt, not a file.
  if (wanted !== root && !wanted.startsWith(root + sep)) return Effect.succeed(notFound())
  // A single-page build answers unknown paths with its own index.
  const file = existsSync(wanted) ? wanted : join(root, "index.html")

  return fs.readFile(file).pipe(
    Effect.map((body) => embeddedUIResponse(file, body)),
    Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed(notFound())),
  )
}

/** Shown only when a build genuinely carries no interface. Never a remote site. */
function noUI() {
  return htmlResponse(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>ZYRAXON</title>
    <style>
      :root { color-scheme: dark light }
      body {
        margin: 0;
        min-height: 100dvh;
        display: grid;
        place-items: center;
        font: 15px/1.6 system-ui, -apple-system, "Segoe UI", sans-serif;
        background: Canvas;
        color: CanvasText;
      }
      main { max-width: 34rem; padding: 2rem }
      h1 { margin: 0 0 0.75rem; font-size: 1.25rem }
      p { margin: 0 0 0.5rem; opacity: 0.75 }
      code { opacity: 0.9 }
    </style>
  </head>
  <body>
    <main>
      <h1>ZYRAXON is running on this machine</h1>
      <p>This build carries no bundled interface, so there is no page to show here. The agent and its API are up.</p>
      <p>Open the ZYRAXON app on this computer, or point a build that embeds the interface at <code>ZYRAXON_WEB_UI_DIR</code>.</p>
      <p lang="bn">এই কম্পিউটারে ZYRAXON চলছে। এই বিল্ডে ইন্টারফেস সংযুক্ত নেই, তাই এখানে দেখানোর মতো পেজ নেই।</p>
    </main>
  </body>
</html>`)
}

export function serveUIEffect(
  request: HttpServerRequest.HttpServerRequest,
  services: { fs: FSUtil.Interface; disableEmbeddedWebUi: boolean },
) {
  return Effect.gen(function* () {
    const path = new URL(request.url, "http://localhost").pathname
    const embeddedWebUI = yield* Effect.promise(() => embeddedUI(services.disableEmbeddedWebUi))
    if (embeddedWebUI) return yield* serveEmbeddedUIEffect(path, services.fs, embeddedWebUI)

    const dir = localUIDir()
    if (dir) return yield* serveLocalUIEffect(path, services.fs, dir)

    return noUI()
  })
}
