// Copyright (c) 2026 onelpawarai. All rights reserved.

import type { DesktopMenuAction } from "@zyraxon-ai/app/desktop-menu"
import type { WslServersPlatform } from "@zyraxon-ai/app/wsl/types"
import type { UpdaterState } from "@zyraxon-ai/app/updater"
import type { ToolPackView } from "@zyraxon-ai/app/tools"
export type {
  WslDistroProbe,
  WslInstalledDistro,
  WslJob,
  WslOnlineDistro,
  WslZyraxonCheck,
  WslRuntimeCheck,
  WslServerConfig,
  WslServerItem,
  WslServerRuntime,
  WslServersEvent,
  WslServersState,
} from "@zyraxon-ai/app/wsl/types"

export type ServerReadyData = {
  url: string
  username: string | null
  password: string | null
}

export type WslServersAPI = WslServersPlatform
export type UpdaterAPI = {
  subscribe: (cb: (state: UpdaterState) => void) => Promise<() => void>
  check: () => Promise<UpdaterState>
  install: () => Promise<void>
}

export type ToolsAPI = {
  list: () => Promise<ToolPackView[]>
  download: (id: string) => Promise<ToolPackView[]>
  downloadAll: () => Promise<ToolPackView[]>
  cancel: (id: string) => Promise<ToolPackView[]>
  remove: (id: string) => Promise<ToolPackView[]>
  openFolder: () => Promise<void>
  root: () => Promise<string>
  subscribe: (cb: (packs: ToolPackView[]) => void) => () => void
}

export type LinuxDisplayBackend = "wayland" | "auto"
export type TitlebarTheme = {
  mode: "light" | "dark"
  scheme?: "system" | "light" | "dark"
}
export type FatalRendererError = {
  error: string
  url: string
  version?: string
  platform: string
  os?: string
}

export type StreamStatus = "idle" | "starting" | "streaming" | "stopping" | "error"

export type StreamState = {
  status: StreamStatus
  error?: string
  viewerCount: number
  streamDuration: number
  rtmpUrl: string
  resolution: string
  captureMode: "fullscreen" | "app"
  audioMode: "none" | "microphone" | "system"
  systemAudioAvailable: boolean
}

export type StreamConfig = {
  streamKey: string
  streamUrl?: string
  youtubeApiKey?: string
  quality?: "4k" | "1440p" | "1080p" | "720p"
  captureMode?: "fullscreen" | "app"
  audioMode?: "none" | "microphone" | "system"
}

export type PreviewState = {
  url: string | null
  siteName: string | null
  siteId: string | null
  /**
   * The running application the agent asked the panel to mirror, if any. The main
   * process watches the shared preview-state file and forwards this so a tool call
   * (`x_preview_attach_window`) puts the window on the user's screen the same way a
   * click on the panel does, and `x_preview_detach_window` clears it again.
   */
  attachedWindow?: { id: string; name: string } | null
  /**
   * The file the agent asked the panel to show, if any. Same watch-and-forward
   * path as `attachedWindow`: `x_preview_open_file` writes it, the panel streams
   * it over `zfile://`, and opening a URL or attaching a window clears it.
   */
  file?: { path: string; name: string; mime: string; kind: PreviewFileKind } | null
  /** "user" marks a write the panel itself made (detaching, closing a file) so the
   *  renderer never treats the echo as a fresh agent target and re-opens the panel. */
  origin?: "agent" | "user"
  /** Bumped by `x_preview_reload`: the panel reloads whatever it shows when this changes. */
  reload?: number
  timestamp: string
}

export type PreviewFileKind = "image" | "video" | "audio" | "pdf" | "html" | "text"

export type TaskDaemonState = {
  /** Autostart registration is implemented for this platform and build. */
  supported: boolean
  installed: boolean
  registered: boolean
  running: boolean
  packaged: boolean
  platform: string
  installDir: string
  tasksFile: string
  script: string | null
  /** Interpreter the logon entry runs: pythonw.exe when it sits beside python.exe. */
  python: string | null
  /** What the autostart registration writes to: HKCU Run value, plist path or unit path. */
  autostart: string | null
  pid: number | null
  /** Why a request was a no-op (not packaged, platform not wired yet, not installed). */
  reason?: string
}

export type BrowserState = {
  kind?: BrowserKind
  url: string
  title: string
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
  secure: boolean
  /** 1 is 100%; the panel shows this and the shortcuts move it. */
  zoom: number
  error?: string
}

export type BrowserBounds = {
  x: number
  y: number
  width: number
  height: number
  visible: boolean
}

export type BrowserPermissionRequest = {
  id: string
  permission: string
  requestingUrl?: string
  origin?: string
  isMainFrame?: boolean
}

export type BrowserReviewSelection = {
  url: string
  title: string
  selector: string
  text: string
  rect: { x: number; y: number; width: number; height: number }
  html: string
}

/**
 * Which panel a browser view belongs to. Each panel owns its own view, so a site
 * opened in Preview stays in Preview and the Browser tab keeps its own page.
 */
export type BrowserKind = "browser" | "preview"

export type BrowserAPI = {
  create: (url?: string, kind?: BrowserKind) => Promise<boolean>
  openWindow: (url: string) => Promise<boolean>
  navigate: (url: string, kind?: BrowserKind) => Promise<boolean>
  back: (kind?: BrowserKind) => Promise<boolean>
  forward: (kind?: BrowserKind) => Promise<boolean>
  reload: (kind?: BrowserKind) => Promise<boolean>
  stop: (kind?: BrowserKind) => Promise<boolean>
  zoom: (direction: "in" | "out" | "reset", kind?: BrowserKind) => Promise<boolean>
  setBounds: (bounds: BrowserBounds, kind?: BrowserKind) => Promise<boolean>
  getState: (kind?: BrowserKind) => Promise<BrowserState>
  openExternal: (kind?: BrowserKind) => Promise<boolean>
  respondPermission: (response: { id: string; allowed: boolean }) => Promise<boolean>
  setReviewMode: (enabled: boolean, kind?: BrowserKind) => Promise<boolean>
  getReviewMode: (kind?: BrowserKind) => Promise<boolean>
  onState: (cb: (state: BrowserState) => void, kind?: BrowserKind) => () => void
  onPermissionRequest: (cb: (request: BrowserPermissionRequest) => void, kind?: BrowserKind) => () => void
  onReviewSelection: (cb: (selection: BrowserReviewSelection) => void, kind?: BrowserKind) => () => void
  onReviewModeChanged: (cb: (enabled: boolean) => void, kind?: BrowserKind) => () => void
}

/**
 * A window that can be mirrored into the in-app Preview panel. Produced by
 * Electron's desktopCapturer, which enumerates windows identically on
 * Windows, macOS and Linux.
 */
export type CaptureSource = {
  id: string
  name: string
  appIcon: string | null
  thumbnail: string | null
}

/**
 * What this host allows for capturing another application's window. `screen` is the
 * macOS Screen Recording switch; `accessibility` is the one that lets a click or a
 * keystroke reach the mirrored app. Both are always true on Windows and Linux.
 */
export type PreviewPermission = {
  screen: boolean
  accessibility: boolean
  platform: string
}

/**
 * One input event from the Preview panel, in absolute screen coordinates.
 * `previewWindowGeometry` turns a point inside the mirrored frame into these.
 */
export type PreviewInputAction =
  | { kind: "click"; x: number; y: number; button?: "left" | "right" | "middle"; double?: boolean }
  | { kind: "scroll"; x: number; y: number; dy: number; dx?: number }
  | { kind: "key"; keys: string[] }
  | { kind: "type"; text: string }
  | { kind: "move"; x: number; y: number }

export type ElectronAPI = {
  killSidecar: () => Promise<void>
  installCli: () => Promise<string>
  awaitInitialization: () => Promise<ServerReadyData>
  wslServers: WslServersAPI
  updater: UpdaterAPI
  tools: ToolsAPI
  consumeInitialDeepLinks: () => Promise<string[]>
  remoteAccess: {
    get: () => Promise<RemoteAccessState>
    set: (patch: {
      enabled?: boolean
      port?: number
      username?: string
      password?: string
      tunnel?: boolean
    }) => Promise<RemoteAccessState>
    reset: () => Promise<RemoteAccessState>
  }
  getDefaultServerUrl: () => Promise<string | null>
  setDefaultServerUrl: (url: string | null) => Promise<void>
  isFirstLaunchOnboardingPending: () => Promise<boolean>
  finishFirstLaunchOnboarding: (createDefaultProject: boolean) => Promise<string | null>
  isOldLayoutEligible: () => Promise<boolean>
  getDisplayBackend: () => Promise<LinuxDisplayBackend | null>
  setDisplayBackend: (backend: LinuxDisplayBackend | null) => Promise<void>
  parseMarkdownCommand: (markdown: string) => Promise<string>
  checkAppExists: (appName: string) => Promise<boolean>
  resolveAppPath: (appName: string) => Promise<string | null>
  storeGet: (name: string, key: string) => Promise<string | null>
  storeSet: (name: string, key: string, value: string) => Promise<void>
  storeDelete: (name: string, key: string) => Promise<void>
  storeClear: (name: string) => Promise<void>
  storeKeys: (name: string) => Promise<string[]>
  storeLength: (name: string) => Promise<number>
  saveEcosystemAuth: (data: { token: string; user: any }) => Promise<boolean>
  getGithubToken: () => Promise<string | null>

  launchZyraxonCode: (args?: string[]) => Promise<{ ok: boolean; error?: string; pid?: number }>
  launchZyraxonCodeWithFolder: (folderPath: string) => Promise<{ ok: boolean; error?: string; pid?: number }>
  openFolderInEditor: (folderPath: string) => Promise<{ ok: boolean; error?: string }>
  openFileInEditor: (filePath: string) => Promise<{ ok: boolean; error?: string }>
  getEditorStatus: () => Promise<{ ok: boolean; error?: string; data?: any }>
  getEditorProviders: () => Promise<{ ok: boolean; error?: string; data?: any }>
  executeEditorCommand: (command: string, args?: any[]) => Promise<{ ok: boolean; error?: string }>
  getEditorPid: () => Promise<number | null>
  isEditorRunning: () => Promise<boolean>
  killEditor: () => Promise<void>

  getWindowCount: () => Promise<number>
  getWindowID: () => Promise<string>
  onMenuCommand: (cb: (id: string) => void) => () => void
  onDeepLink: (cb: (urls: string[]) => void) => () => void

  openDirectoryPicker: (opts?: {
    multiple?: boolean
    title?: string
    defaultPath?: string
  }) => Promise<string | string[] | null>
  openFilePicker: (opts?: {
    multiple?: boolean
    title?: string
    defaultPath?: string
    extensions?: string[]
  }) => Promise<{ token: string; files: { path: string; name: string; size: number }[] } | null>
  readPickedFile: (token: string, path: string) => Promise<ArrayBuffer>
  releasePickedFiles: (token: string) => Promise<void>
  writeFile: (path: string, content: string) => Promise<boolean>
  getPathForFile: (file: File) => string
  saveFilePicker: (opts?: { title?: string; defaultPath?: string }) => Promise<string | null>
  openLink: (url: string) => void
  openYouTubePlayer: (videoUrl: string) => Promise<boolean>
  ttsRestart: () => Promise<boolean>
  openPath: (path: string, app?: string) => Promise<void>
  revealPath: (path: string) => Promise<boolean>
  readClipboardImage: () => Promise<{ buffer: ArrayBuffer; width: number; height: number } | null>
  showNotification: (title: string, body?: string) => void
  getWindowFocused: () => Promise<boolean>
  setWindowFocus: () => Promise<void>
  showWindow: () => Promise<void>
  relaunch: () => void
  getZoomFactor: () => Promise<number>
  setZoomFactor: (factor: number) => Promise<void>
  getPinchZoomEnabled: () => Promise<boolean>
  setPinchZoomEnabled: (enabled: boolean) => Promise<void>
  onPinchZoomEnabledChanged: (cb: (enabled: boolean) => void) => () => void
  getWindowFullscreen: () => Promise<boolean>
  onWindowFullscreenChanged: (cb: (fullscreen: boolean) => void) => () => void
  onZoomFactorChanged: (cb: (factor: number) => void) => () => void
  setTitlebar: (theme: TitlebarTheme) => Promise<void>
  runDesktopMenuAction: (action: DesktopMenuAction) => Promise<void>
  setBackgroundColor: (color: string) => Promise<void>
  exportDebugLogs: () => Promise<string>
  setForceFocus: (enabled: boolean) => Promise<void>
  recordFatalRendererError: (error: FatalRendererError) => Promise<void>
  transcribeAudio: (audioBase64: string, mimeType: string) => Promise<string>

  voiceSetLanguage: (lang: string) => Promise<void>
  voiceTTSSpeak: (text: string) => void
  voiceTTSStop: () => Promise<void>
  setVoiceTTSActive: (active: boolean) => void
  voiceTTSEnabled: (enabled: boolean) => Promise<void>
  onVoiceTTSAudio: (callback: (buffer: ArrayBuffer) => void) => () => void
  onVoiceTTSError: (callback: (error: string) => void) => () => void
  removeVoiceTTSAudioListener: () => void
  voiceSetGender: (gender: string) => Promise<void>
  voiceRealtimeEnabled: (enabled: boolean) => Promise<void>

  youtubeStreamStart: (config: StreamConfig) => Promise<StreamState>
  youtubeStreamStop: () => Promise<StreamState>
  youtubeStreamStatus: () => Promise<StreamState>
  youtubeStreamProbeDevices: () => Promise<{ systemAudioAvailable: boolean; devices: string[] }>
  onYouTubeStreamStatus: (cb: (state: StreamState) => void) => () => void
  onYouTubeStreamViewers: (cb: (count: number) => void) => () => void
  onYouTubeStreamDuration: (cb: (seconds: number) => void) => () => void

  getPreviewState: () => Promise<PreviewState>
  /** Fingerprint of a local page (HTML + its scripts and styles); null when not local or not answering. */
  previewFingerprint: (url: string) => Promise<string | null>
  setPreviewState: (state: PreviewState) => Promise<void>
  /**
   * What the prompt vault currently holds, as one fingerprint of every group/key
   * hash. The header compares it with what it applied last to show an update.
   */
  promptVaultCheck: () => Promise<{ ok: true; version: string; fingerprint: string } | { ok: false; error: string }>
  /** Ask the running server to drop its in-memory prompts and download them again. */
  promptVaultRefresh: () => Promise<{ ok: true } | { ok: false; error: string }>
  listPreviewSources: () => Promise<CaptureSource[]>
  /** Whether this host can capture and drive a window, and on which platform. */
  previewPermission: () => Promise<PreviewPermission>
  /** Asks the host for the missing switch and reports what it now allows. */
  requestPreviewPermission: () => Promise<PreviewPermission>
  /**
   * One frame of a window. The fallback for when a live media stream is refused, so
   * the panel still shows the app instead of an error.
   */
  capturePreviewFrame: (sourceId: string, width?: number) => Promise<string | null>
  openPreviewTarget: (target: string) => Promise<boolean>
  browser: BrowserAPI
  onSitePreviewUpdate: (cb: (state: PreviewState) => void) => () => void
  /**
   * Forward real input into the window the panel is mirroring, so the panel is
   * usable rather than only watchable. Screen coordinates are absolute; the panel
   * converts a click inside the frame using previewWindowGeometry.
   */
  previewInput: (action: PreviewInputAction) => Promise<{ ok: boolean; error?: string }>
  previewWindowGeometry: (title: string) => Promise<{ x: number; y: number; width: number; height: number } | null>

  // Model Download
  downloadModel: (config: { url: string; targetPath: string; modelId: string }) => Promise<{ success: boolean; path?: string; skipped?: boolean; error?: string }>
  onDownloadModelProgress: (cb: (progress: { modelId: string; bytesDownloaded: number; totalBytes: number; percent: number }) => void) => () => void

  // Backend Manager
  backendStatus: () => Promise<{ backends: Array<{ type: string; running: boolean; port: number; pid: number | null }> }>
  backendStart: (config: { type: string; modelPath: string; serverFlags?: string[] }) => Promise<{ success: boolean; port?: number; error?: string }>
  backendStop: (type: string) => Promise<{ success: boolean }>
  generateImage: (config: { modelPath: string; prompt: string; width?: number; height?: number; steps?: number; seed?: number }) => Promise<{ success: boolean; imagePath?: string; imageBase64?: string; error?: string; elapsedMs?: number }>
  generateMusic: (config: { modelPath: string; prompt: string; duration?: number }) => Promise<{ success: boolean; audioPath?: string; audioBase64?: string; error?: string; elapsedMs?: number }>
  generateTTS: (config: { text: string; voice?: string }) => Promise<{ success: boolean; audioPath?: string; audioBase64?: string; error?: string; elapsedMs?: number }>
  generateVideo: (config: { modelPath: string; prompt: string; numFrames?: number }) => Promise<{ success: boolean; videoPath?: string; videoBase64?: string; error?: string; elapsedMs?: number }>

  // Daily Tasks
  dailyTasksGet: () => Promise<any[]>
  dailyTasksSave: (tasks: any[]) => Promise<boolean>
  dailyTasksRun: (task: any) => Promise<boolean>
  onDailyTaskActivate: (cb: (data: { taskId: string; prompt: string; time: string }) => void) => () => void

  // Daily Tasks — background daemon that wakes the app while it is closed
  taskDaemon: {
    install: () => Promise<TaskDaemonState>
    uninstall: () => Promise<TaskDaemonState>
    start: () => Promise<TaskDaemonState>
    stop: () => Promise<TaskDaemonState>
    status: () => Promise<TaskDaemonState>
  }

  // Cloud Agent
  cloudAgentOpen: () => Promise<boolean>

  // Subscription sync (renderer → file → core)
  setSubscriptionState: (stateJson: string) => Promise<void>

  // Jarvis Browser - Real Chrome automation
  jarvisBrowser: {
    init: (config?: any) => Promise<{ success: boolean; error?: string }>
    navigate: (url: string) => Promise<{ success: boolean; error?: string }>
    screenshot: (fullPage?: boolean) => Promise<{ success: boolean; data?: string; error?: string }>
    click: (x: number, y: number) => Promise<{ success: boolean; error?: string }>
    type: (text: string) => Promise<{ success: boolean; error?: string }>
    evaluate: (expression: string) => Promise<{ success: boolean; result?: any; error?: string }>
    detectCaptcha: () => Promise<{ success: boolean; captcha?: any; error?: string }>
    solveCaptcha: () => Promise<{ success: boolean; solved?: boolean; error?: string }>
    listTabs: () => Promise<{ success: boolean; tabs?: any[]; error?: string }>
    createTab: (url?: string) => Promise<{ success: boolean; tabId?: string; error?: string }>
    closeTab: (tabId: string) => Promise<{ success: boolean; error?: string }>
    fillForm: (selector: string, value: string) => Promise<{ success: boolean; error?: string }>
    getElement: (x: number, y: number) => Promise<{ success: boolean; element?: any; error?: string }>
    listProfiles: () => Promise<{ success: boolean; profiles?: any[]; error?: string }>
    switchProfile: (profileDir: string) => Promise<{ success: boolean; error?: string }>
    pinTab: (url: string, title?: string) => Promise<{ success: boolean; error?: string }>
    listOpenTabs: () => Promise<{ success: boolean; tabs?: any[]; error?: string }>
    switchTab: (targetId: string) => Promise<{ success: boolean; error?: string }>
    clickCaptcha: () => Promise<{ success: boolean; error?: string }>
    destroy: () => Promise<{ success: boolean; error?: string }>
  }
}

export type RemoteAccessState = {
  enabled: boolean
  port: number
  username: string
  password: string
  addresses: string[]
  listening: boolean
  error: string
  tunnel: boolean
  tunnelState: { status: "off" | "starting" | "on" | "error"; url: string; message: string }
}
