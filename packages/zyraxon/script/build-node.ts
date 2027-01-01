#!/usr/bin/env bun
// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Builds the ZYRAXON server as a Bun-compatible ESM bundle for Node runtime.
 * Output: dist/node/node.js — imported by the desktop sidecar at runtime.
 */
import { Script } from "@zyraxon-ai/script"
import path from "path"
import { fileURLToPath } from "url"
import { createSolidTransformPlugin } from "@opentui/solid/bun-plugin"

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const dir = path.resolve(__dirname, "..")

process.chdir(dir)

const releaseVersion = "20.0.1"
const pendingVersion = Script.version
const installVersion = pendingVersion.startsWith("0.0.0-") ? releaseVersion : pendingVersion
const installChannel = pendingVersion.startsWith("0.0.0-") ? "latest" : Script.channel

// Embed the ZYRAXON provider catalogue so a fresh install can list providers
// before it has ever reached the network.
const modelsUrl = process.env.ZYRAXON_MODELS_URL || "https://zyraxonal-provider.lovable.app"
let modelsData = "({})"
try {
  const resp = await fetch(`${modelsUrl}/api.json`)
  if (resp.ok) {
    modelsData = await resp.text()
    console.log(`Loaded provider catalogue snapshot from ${modelsUrl}`)
  }
} catch (e) {
  console.warn(`Failed to fetch the provider catalogue, using an empty snapshot:`, e)
}

const plugin = createSolidTransformPlugin()
const treeSitterWorker = await Bun.file(
  fileURLToPath(import.meta.resolve("@opentui/core/parser.worker")),
).text()

const result = await Bun.build({
  target: "bun",
  conditions: ["bun", "node"],
  tsconfig: "./tsconfig.json",
  plugins: [plugin],
  // `@lydell/node-pty` stays out of the bundle on purpose: it is a native binding, and the
  // packaged app loads it from its own node_modules (the desktop ships it, with the
  // platform prebuilds). Inlined, the binding's own path arithmetic would point at a file
  // that does not exist inside the bundle.
  external: [
    "node-gyp",
    "@lydell/node-pty",
    "@lydell/node-pty-darwin-arm64",
    "@lydell/node-pty-darwin-x64",
    "@lydell/node-pty-linux-arm64",
    "@lydell/node-pty-linux-x64",
    "@lydell/node-pty-win32-arm64",
    "@lydell/node-pty-win32-x64",
  ],
  format: "esm",
  // The desktop app ships this bundle as zyraxon-server.js. Minified, the
  // shipped server keeps its behaviour but no longer reads as plain source.
  minify: true,
  sourcemap: "none",
  splitting: false,
  entrypoints: ["./src/node.ts"],
  outdir: "./dist/node",
  naming: "node.js",
  files: {
    "opentui-tree-sitter-worker.js": treeSitterWorker,
  },
  define: {
    ZYRAXON_VERSION: `'${installVersion}'`,
    ZYRAXON_MODELS_DEV: modelsData,
    ZYRAXON_CHANNEL: `'${installChannel}'`,
    ZYRAXON_LIBC: "",
    OTUI_TREE_SITTER_WORKER_PATH: "/$bunfs/root/opentui-tree-sitter-worker.js",
    ZYRAXON_WORKER_PATH: "src/cli/tui/worker.ts",
    FFF_LIBC: '"gnu"',
  },
})

if (!result.success) {
  console.error("Build failed:")
  for (const log of result.logs) {
    console.error(log)
  }
  process.exit(1)
}

const outPath = path.join(dir, "dist", "node", "node.js")
const stat = Bun.file(outPath)
console.log(`Server bundle: ${outPath} (${(await stat.size) / 1024 / 1024} MB)`)