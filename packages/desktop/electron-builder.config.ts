// Copyright (c) 2026 onelpawarai. All rights reserved.

import { execFile } from "node:child_process"
import { existsSync, chmodSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"

import type { Configuration } from "electron-builder"

const execFileAsync = promisify(execFile)
const packageDir = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(packageDir, "../..")
const signScript = path.join(rootDir, "script", "sign-windows.ps1")
const legacyDesktopEntry = path.join(packageDir, "resources", "linux", "zyraxon-desktop.desktop")
const legacyDesktopEntryFpm = `${legacyDesktopEntry}=/usr/share/applications/zyraxon-desktop.desktop`

async function signWindows(configuration: { path: string }) {
  if (process.platform !== "win32") return
  // A PFX certificate signs local builds too; CI can use Azure Trusted Signing.
  if (process.env.GITHUB_ACTIONS !== "true" && !process.env.WINDOWS_CERTIFICATE) return

  await execFileAsync(
    "pwsh",
    ["-NoLogo", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", signScript, configuration.path],
    { cwd: rootDir },
  )
}

const channel = (() => {
  const raw = process.env.ZYRAXON_CHANNEL
  if (raw === "dev" || raw === "beta" || raw === "prod") return raw
  return "dev"
})()

const APP_IDS = {
  dev: "ai.zyraxon.desktop.dev",
  beta: "ai.zyraxon.desktop.beta",
  prod: "ai.zyraxon.desktop",
} as const

// The display name carries a space ("ZYRAXON Dev"), but a space in a release
// asset name becomes a dot in the GitHub download URL while electron-updater
// looks the asset up under the sanitized name written into latest.yml. Keep a
// space-free slug for file names and use it for the installer artifact.
const PRODUCT_SLUGS = {
  dev: "ZYRAXON-Dev",
  beta: "ZYRAXON-Beta",
  prod: "ZYRAXON",
} as const

const afterPack = (context: { appOutDir: string }) => {
  const resourcesDst = path.join(context.appOutDir, "resources")
  // The heavy MCP payloads are downloaded after installation, so the only
  // server file that ships is the launcher. Its exec bit is set here because a
  // checkout with core.filemode=false (CI) drops it.
  if (process.platform !== "win32") {
    const launcher = path.join(resourcesDst, "mcp-launcher.cjs")
    if (existsSync(launcher)) {
      chmodSync(launcher, 0o755)
      console.log("[afterPack] chmod +x", launcher)
    }
  }
}

// Shared config for every channel; each channel below spreads it and overrides
// the identity fields (appId, productName, publish channel).
const getBase = (appId: string): Configuration =>
  ({
  afterPack,
  compression: "maximum",
  // Electron fuses close the standard ways of reading the shipped code. The
  // renderer is served over a custom protocol (not file://) and the app is always
  // packed into app.asar, so every fuse below is safe for this app.
  //
  // runAsNode stays ENABLED on purpose: the packaged app spawns its bundled MCP
  // servers with the Electron binary itself and ELECTRON_RUN_AS_NODE=1 (there is
  // no `node` on PATH in a packaged install). Disabling the fuse makes that
  // binary start a second copy of the app instead of running the script, so all
  // four built-in MCP servers stop working.
  electronFuses: {
    enableCookieEncryption: true,
    // NODE_OPTIONS / NODE_EXTRA_CA_CERTS and --inspect would otherwise allow a
    // debugger to be attached to the running main process.
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: false,
    // Load code only from app.asar, and verify its hash on load (macOS/Windows),
    // so a swapped or edited asar refuses to start.
    onlyLoadAppFromAsar: true,
    enableEmbeddedAsarIntegrityValidation: true,
    // The renderer is not served over file://, so its extra privileges are unused.
    grantFileProtocolExtraPrivileges: false,
  },
  artifactName: "zyraxon-desktop-${os}-${arch}.${ext}",
  directories: {
    output: "dist",
    buildResources: "resources",
  },
  // Linux launchers are .desktop files, so this is the desktop file name,
  // not just the app id. For prod, app id "ai.zyraxon.desktop" becomes
  // "ai.zyraxon.desktop.desktop".
  // https://developer.gnome.org/documentation/guidelines/maintainer/integrating.html
  // https://www.electron.build/docs/linux/
  extraMetadata: {
    desktopName: `${appId}.desktop`,
    companyName: "ZYRAXON",
    publisherName: "ZYRAXON",
    legalTrademarks: "ZYRAXON",
    copyright: "Copyright © 2026 ZYRAXON",
    fileDescription: "ZYRAXON AI — the desktop agent",
    description: "ZYRAXON AI — the desktop agent that builds, tests and ships software.",
    homepage: "https://zyraxonai.lovable.app/",
    license: "SEE LICENSE IN LICENSE",
    author: { name: "ZYRAXON", email: "sayidilxs@gmail.com" },
    repository: { type: "git", url: "https://github.com/onelpawarai-X/ZYRAXON-AI.git" },
    bugs: { url: "https://github.com/onelpawarai-X/ZYRAXON-AI/issues" },
  },
  files: [
    "out/**/*",
    "resources/icons/**",
    "resources/entitlements.plist",
    // Source maps and the debug builds of sql.js are never loaded at runtime;
    // shipping them only inflates the installer and slows cold reads.
    "!**/*.map",
    "!**/node_modules/sql.js/dist/sql-asm-debug.js",
    "!**/node_modules/sql.js/dist/worker.sql-asm-debug.js",
  ],
  // Playwright stays unpacked because the launcher spawns it from disk; the
  // heavy servers it drives arrive as tool packs, not as app files.
  asarUnpack: [
    "node_modules/@playwright/**",
    "node_modules/playwright-core/**",
    "node_modules/playwright/**",
    "node_modules/chromium-bidi/**",
  ],
  extraResources: [
    {
      from: "native/",
      to: "native/",
      filter: ["index.js", "index.d.ts", "build/Release/mac_window.node", "swift-build/**"],
    },
    {
      // Resolves every downloaded pack and starts its server. This is the only
      // MCP file inside the installer; the payloads arrive as tool packs.
      from: "resources/mcp-launcher.cjs",
      to: "mcp-launcher.cjs",
    },
    {
      // Metadata-only manifest: lets Settings list the packs before the site
      // is reachable, so a fresh offline install still explains itself.
      from: "resources/tools-manifest.json",
      to: "tools-manifest.json",
    },
    {
      from: "resources/default-mcp-config.json",
      to: "default-mcp-config.json",
    },
    {
      from: "resources/utilsBundle.js",
      to: "utilsBundle.js",
    },

    ...(existsSync(path.join(packageDir, "resources", "zyraxon-task-daemon"))
      ? [
          {
            from: "resources/zyraxon-task-daemon",
            to: "zyraxon-task-daemon",
            // Only the daemon's own sources. The daemon also writes daemon-state.json,
            // daemon.lock and daemon.log next to the script, so a developer who ran it
            // in place would otherwise have their wake markers - and a task already
            // consumed for the day - packaged into every install.
            filter: ["*.py", "*.md"],
          },
        ]
      : []),
    {
      from: "assets/videos",
      to: "videos",
    },
    // The bundled MCP servers and the media binaries are what the app's tools
    // actually spawn. Leaving them out of extraResources produced installers whose
    // terminal-adjacent tools and screen capture had nothing to run: the launcher
    // was inside the package, the servers it launches were not.
    {
      from: "resources/bin",
      to: "bin",
    },
    {
      from: "resources/desktop-commander",
      to: "desktop-commander",
    },
    {
      from: "resources/jarvis-browser",
      to: "jarvis-browser",
    },
    {
      from: "resources/touchpoint-mcp",
      to: "touchpoint-mcp",
    },
    {
      from: "resources/nuphus-mcp",
      to: "nuphus-mcp",
    },
  ],
  mac: {
    category: "public.app-category.developer-tools",
    icon: `resources/icons/icon.icns`,
    hardenedRuntime: true,
    gatekeeperAssess: false,
    entitlements: "resources/entitlements.plist",
    entitlementsInherit: "resources/entitlements.plist",
    notarize: true,
    target: ["dmg", "zip"],
  },
  dmg: {
    sign: true,
  },
  protocols: {
    name: "ZYRAXON",
    schemes: ["zyraxon"],
  },
  win: {
    icon: `resources/icons/icon.ico`,
    legalTrademarks: "ZYRAXON",
    requestedExecutionLevel: "asInvoker",
    signAndEditExecutable: true,
    signtoolOptions: {
      // electron-builder 26 only accepts publisherName inside signtoolOptions;
      // a top-level win.publisherName fails WindowsConfiguration validation.
      publisherName: "ZYRAXON",
      sign: signWindows,
    },
    target: ["nsis"],
    verifyUpdateCodeSignature: true,
  },
  nsis: {
    oneClick: false,
    uninstallDisplayName: "${productName}",
    shortcutName: "${productName}",
    perMachine: false,
    allowToChangeInstallationDirectory: false,
    license: "../../LICENSE",
    language: "1033",
    // NSIS warns 9100 when it generates version info for a bundled language
    // without FileVersion; electron-builder treats warnings as errors by
    // default, which aborted every Windows installer.
    warningsAsErrors: false,
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    menuCategory: "ZYRAXON",
    runAfterFinish: true,
    deleteAppDataOnUninstall: false,
    installerIcon: `resources/icons/icon.ico`,
    installerHeaderIcon: `resources/icons/icon.ico`,
    installerSidebar: `resources/installer-sidebar.bmp`,
    uninstallerSidebar: `resources/uninstaller-sidebar.bmp`,
    // The task daemon registers itself for logon under HKCU on first run, so the
    // uninstaller has to take that entry (and the copied script) back out.
    include: "resources/installer.nsh",
    // ${productName} carries the channel name with a space in it ("ZYRAXON Dev"),
    // and spaces in a release asset name become dots in the GitHub download URL
    // while electron-updater looks the asset up under the sanitized name written
    // into latest.yml. Build the name from the channel directly so both agree.
    // ${arch} keeps the x64 and arm64 installers apart — without it both
    // targets write the same name and the second upload clobbers the first.
    artifactName: `${PRODUCT_SLUGS[channel]}-\${os}-\${arch}-installer.\${ext}`,
  },
  linux: {
    icon: `resources/icons`,
    category: "Development",
    executableName: appId,
    desktop: {
      entry: {
        // Match the installed .desktop file and hicolor icon basename so
        // Linux shells can associate the running Electron window with its launcher.
        StartupWMClass: appId,
      },
    },
    target: ["AppImage", "deb", "rpm"],
  },
  }) as Configuration

function getConfig() {
  const appId = APP_IDS[channel]
  const base = getBase(appId)

  switch (channel) {
    case "dev": {
      return {
        ...base,
        appId,
        productName: "ZYRAXON Dev",
        publish: { provider: "github", owner: "onelpawarai-X", repo: "ZYRAXON-AI", channel: "latest" },
        rpm: { packageName: "zyraxon-dev" },
      }
    }
    case "beta": {
      return {
        ...base,
        appId,
        productName: "ZYRAXON Beta",
        protocols: { name: "ZYRAXON Beta", schemes: ["zyraxon"] },
        publish: { provider: "github", owner: "onelpawarai-X", repo: "ZYRAXON-AI", channel: "latest" },
        rpm: { packageName: "zyraxon-beta" },
      }
    }
    case "prod": {
      return {
        ...base,
        appId,
        productName: "ZYRAXON",
        protocols: { name: "ZYRAXON", schemes: ["zyraxon"] },
        publish: { provider: "github", owner: "onelpawarai-X", repo: "ZYRAXON-AI", channel: "latest" },
        deb: { fpm: [legacyDesktopEntryFpm] },
        rpm: { packageName: "zyraxon", fpm: [legacyDesktopEntryFpm] },
      }
    }
  }
}

export default getConfig()
