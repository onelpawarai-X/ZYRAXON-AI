// Copyright (c) 2026 onelpawarai. All rights reserved.

import "@/index.css"
import * as Sentry from "@sentry/solid"
import { I18nProvider } from "@zyraxon-ai/ui/context"
import { DialogProvider } from "@zyraxon-ai/ui/context/dialog"
import { FileComponentProvider } from "@zyraxon-ai/ui/context/file"
import { MarkedProvider } from "@zyraxon-ai/ui/context/marked"
import { File } from "@zyraxon-ai/session-ui/file"
import { Font } from "@zyraxon-ai/ui/font"
import { Splash } from "@zyraxon-ai/ui/logo"
import { ThemeProvider } from "@zyraxon-ai/ui/theme/context"
import { MetaProvider } from "@solidjs/meta"
import {
  type BaseRouterProps,
  Navigate,
  Route,
  Router,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "@solidjs/router"
import { QueryClient, QueryClientProvider } from "@tanstack/solid-query"
import { Effect } from "effect"
import { base64Encode } from "@zyraxon-ai/core/util/encode"
import {
  type Component,
  createEffect,
  createMemo,
  createRenderEffect,
  createResource,
  createSignal,
  ErrorBoundary,
  For,
  type JSX,
  lazy,
  onCleanup,
  type ParentProps,
  Show,
  untrack,
} from "solid-js"
import { Dynamic } from "solid-js/web"
import { makeEventListener } from "@solid-primitives/event-listener"
import { CommandProvider, useCommand, type CommandOption } from "@/context/command"
import { CommentsProvider } from "@/context/comments"
import { InAppBrowserOverlay } from "@/components/in-app-browser"
import { ToolsIntro } from "@/components/tools-intro"
import { CloudConversationsProvider } from "@/context/cloud-conversations"
import CloudSessionPage from "@/pages/cloud-session"
import { FileProvider } from "@/context/file"
import { ServerSDKProvider } from "@/context/server-sdk"
import { ServerSyncProvider, useServerSync } from "@/context/server-sync"
import { GlobalProvider, useGlobal } from "@/context/global"
import { HighlightsProvider } from "@/context/highlights"
import { SubscriptionProvider } from "@/context/subscription"
import { LanguageProvider, type Locale, useLanguage } from "@/context/language"
import { LayoutProvider, useLayout } from "@/context/layout"
import { TerminalProvider } from "@/context/terminal"
import { ModelsProvider } from "@/context/models"
import { CollabProvider } from "@/context/collab"
import { NotificationProvider } from "@/context/notification"
import { PermissionProvider } from "@/context/permission"
import { usePlatform } from "@/context/platform"
import { PromptProvider } from "@/context/prompt"
import { ServerConnection, ServerProvider, serverName, useServer } from "@/context/server"
import { SettingsProvider, useSettings } from "@/context/settings"
import { TabsProvider, useTabs, type DraftTab } from "@/context/tabs"
import { SDKProvider, useSDK } from "@/context/sdk"
import { WslServersProvider } from "@/wsl/context"
import DirectoryLayout, { DirectoryDataProvider } from "@/pages/directory-layout"
import LegacyLayout from "@/pages/layout"
import NewLayout from "@/pages/layout-new"
import { ErrorPage } from "./pages/error"
import { useCheckServerHealth } from "./utils/server-health"
import { markDailyTaskAutoSubmit } from "@/utils/daily-task"
import { legacySessionHref, legacySessionServer, requireServerKey, sessionHref } from "./utils/session-route"
import { createSessionLineage } from "@/pages/session/session-lineage"

import { SessionPage, SessionRouteErrorBoundary, TargetSessionRouteContent } from "@/pages/session"
import { NewHome, LegacyHome } from "@/pages/home"
import StreamPage from "@/pages/stream"
import { initStreamListeners } from "@/hooks/stream-state"
import { useSettingsCommand } from "@/components/settings-dialog"

const NewSession = lazy(() => import("@/pages/new-session"))

const SessionRoute = () => {
  const settings = useSettings()
  const params = useParams()
  const [search] = useSearchParams<{ draftId?: string; prompt?: string }>()
  const sdk = useSDK()
  const server = useServer()
  const tabs = useTabs()

  if (params.id && settings.general.newLayoutDesigns()) {
    const sessionID = params.id
    return (
      <Show when={tabs.ready()}>
        {(_) => {
          const persisted = tabs.store.filter((item) => item.type === "session")
          return <Navigate href={sessionHref(legacySessionServer(persisted, sessionID, server.key), sessionID)} />
        }}
      </Show>
    )
  }

  // When the new layout is enabled, the legacy new-session route (/:dir/session with no id)
  // is replaced by a draft at /new-session?draftId=ΓÇª
  createEffect(() => {
    if (!settings.general.newLayoutDesigns()) return
    if (params.id || search.draftId) return
    if (!tabs.ready() || !sdk().directory) return
    tabs.newDraft({ server: server.key, directory: sdk().directory }, search.prompt)
  })

  return (
    <SessionRouteErrorBoundary sessionID={params.id}>
      <SessionPage />
    </SessionRouteErrorBoundary>
  )
}

function TargetServerRoute(props: ParentProps) {
  const params = useParams<{ serverKey: string; id: string }>()
  const global = useGlobal()
  const conn = createMemo(() => {
    const key = requireServerKey(params.serverKey)
    return global.servers.list().find((item) => ServerConnection.key(item) === key)
  })

  return (
    // Owns the server-identity remount. Session changes must NOT remount this
    // subtree (SessionRouteErrorBoundary resets and createSessionLineage
    // re-resolves reactively instead); both rely on this key for server changes.
    <Show when={requireServerKey(params.serverKey)} keyed>
      <ServerSDKProvider server={conn}>
        <ServerSyncProvider server={conn}>{props.children}</ServerSyncProvider>
      </ServerSDKProvider>
    </Show>
  )
}

const TargetSessionRoute = () => (
  <TargetServerRoute>
    <TargetSessionRouteContent />
  </TargetServerRoute>
)

function LegacyTargetSessionRoute() {
  const params = useParams<{ serverKey: string; id: string }>()
  return (
    <TargetServerRoute>
      <SessionRouteErrorBoundary sessionID={params.id} serverKey={requireServerKey(params.serverKey)}>
        <LegacyTargetSessionRedirect />
      </SessionRouteErrorBoundary>
    </TargetServerRoute>
  )
}

function LegacyTargetSessionRedirect() {
  const params = useParams<{ id: string }>()
  const navigate = useNavigate()
  const sync = useServerSync()
  const current = createSessionLineage(
    () => params.id,
    () => sync().session.lineage,
  )

  createEffect(() => {
    const directory = current()?.session.directory
    if (!directory) return
    navigate(legacySessionHref(directory, params.id), { replace: true })
  })

  return null
}

// Wraps the non-draft routes. They are gated on (and keyed to) the globally selected
// server via ServerKey, then provide the server-scoped shell for that server.
function SelectedServerProviders(props: ParentProps) {
  return (
    <ServerKey>
      <ServerSDKProvider>
        <ServerSyncProvider>{props.children}</ServerSyncProvider>
      </ServerSDKProvider>
    </ServerKey>
  )
}

function LegacyServerLayout(props: ParentProps<{ serverScoped?: JSX.Element }>) {
  return (
    <SelectedServerProviders>
      <LegacyServerScopedShell serverScoped={props.serverScoped}>{props.children}</LegacyServerScopedShell>
    </SelectedServerProviders>
  )
}

function DraftRoute() {
  const [search] = useSearchParams<{ draftId?: string }>()
  const settings = useSettings()
  const tabs = useTabs()
  return (
    <Show when={tabs.ready()}>
      <Show
        when={tabs.store.find((tab): tab is DraftTab => tab.type === "draft" && tab.draftID === search.draftId)}
        keyed
        fallback={<Navigate href="/" />}
      >
        {(draft) => (
          <Show
            when={settings.general.newLayoutDesigns()}
            fallback={<Navigate href={`/${base64Encode(draft.directory)}/session`} />}
          >
            <ResolvedDraftRoute draft={draft} />
          </Show>
        )}
      </Show>
    </Show>
  )
}

function ResolvedDraftRoute(props: { draft: DraftTab }) {
  const global = useGlobal()
  const conn = createMemo(() => global.servers.list().find((item) => ServerConnection.key(item) === props.draft.server))
  const directory = () => props.draft.directory
  const serverKey = () => props.draft.server

  return (
    <Show when={`${props.draft.server}\0${props.draft.directory}`} keyed>
      <ServerSDKProvider server={conn}>
        <ServerSyncProvider server={conn}>
          <ModelsProvider directory={directory}>
            <SDKProvider directory={directory}>
              <DirectoryDataProvider directory={directory} server={serverKey}>
                <DraftProviders>
                  <NewSession />
                </DraftProviders>
              </DirectoryDataProvider>
            </SDKProvider>
          </ModelsProvider>
        </ServerSyncProvider>
      </ServerSDKProvider>
    </Show>
  )
}

function UiI18nBridge(props: ParentProps) {
  const language = useLanguage()
  return <I18nProvider value={{ locale: language.intl, t: language.t }}>{props.children}</I18nProvider>
}

declare global {
  interface Window {
    __ZYRAXON__?: {
      deepLinks?: string[]
    }
    api?: {
      getPreviewState?: () => Promise<{ url: string | null; siteName: string | null; siteId: string | null; attachedWindow?: { id: string; name: string } | null; file?: { path: string; name: string; mime: string; kind: "image" | "video" | "audio" | "pdf" | "html" | "text" } | null; timestamp: string }>
      listPreviewSources?: () => Promise<
        Array<{ id: string; name: string; appIcon: string | null; thumbnail: string | null }>
      >
      openPreviewTarget?: (target: string) => Promise<boolean>
      /** What this host allows for capturing and driving a window (macOS gates both). */
      previewPermission?: () => Promise<{ screen: boolean; accessibility: boolean; platform: string }>
      /** Asks the host for the missing switch and reports what it now allows. */
      requestPreviewPermission?: () => Promise<{ screen: boolean; accessibility: boolean; platform: string }>
      /** One frame of a window, used when a live media stream is refused. */
      capturePreviewFrame?: (sourceId: string, width?: number) => Promise<string | null>
      openPath?: (path: string, app?: string) => Promise<void>
      /** Forward a click, key or scroll into the mirrored window (absolute screen coords). */
      previewInput?: (action: {
        kind: "click" | "scroll" | "key" | "type" | "move"
        x?: number
        y?: number
        button?: "left" | "right" | "middle"
        double?: boolean
        dy?: number
        dx?: number
        keys?: string[]
        text?: string
      }) => Promise<{ ok: boolean; error?: string }>
      previewWindowGeometry?: (title: string) => Promise<{ x: number; y: number; width: number; height: number } | null>
      onSitePreviewUpdate?: (cb: (state: { url: string | null; siteName: string | null; siteId: string | null; attachedWindow?: { id: string; name: string } | null; file?: { path: string; name: string; mime: string; kind: "image" | "video" | "audio" | "pdf" | "html" | "text" } | null; timestamp: string }) => void) => () => void
      setPreviewState?: (state: { url: string | null; siteName: string | null; siteId: string | null; attachedWindow?: { id: string; name: string } | null; file?: { path: string; name: string; mime: string; kind: "image" | "video" | "audio" | "pdf" | "html" | "text" } | null; timestamp: string }) => Promise<void>
      openLink?: (url: string) => void
      setTitlebar?: (theme: { mode: "light" | "dark"; scheme?: "system" | "light" | "dark" }) => Promise<void>
      exportDebugLogs?: () => Promise<string>
      setEditorMode?: (active: boolean, directory?: string) => Promise<void>
      setEditorBounds?: (bounds: { x: number; y: number; width: number; height: number }) => Promise<void>
      installEditorExtension?: (sourceDir: string) => Promise<{ ok: boolean; error?: string }>
      installVsix?: (vsixUrl: string, extensionId: string, meta?: { displayName?: string; version?: string; publisher?: string; description?: string; icon?: string }) => Promise<{ ok: boolean; error?: string }>
      getEditorState?: () => Promise<{ active: boolean }>
      setSubscriptionState?: (stateJson: string) => Promise<void>
      writeFile?: (path: string, content: string) => Promise<boolean>
      browser?: {
        create: (url?: string) => Promise<boolean>
        openWindow: (url: string) => Promise<boolean>
        navigate: (url: string) => Promise<boolean>
        back: () => Promise<boolean>
        forward: () => Promise<boolean>
        reload: () => Promise<boolean>
        stop: () => Promise<boolean>
        zoom: (direction: "in" | "out" | "reset") => Promise<boolean>
        setBounds: (bounds: { x: number; y: number; width: number; height: number; visible: boolean }) => Promise<boolean>
        getState: () => Promise<{ url: string; title: string; loading: boolean; canGoBack: boolean; canGoForward: boolean; secure: boolean; zoom: number; error?: string }>
        openExternal: () => Promise<boolean>
        respondPermission: (response: { id: string; allowed: boolean }) => Promise<boolean>
        setReviewMode: (enabled: boolean) => Promise<boolean>
        getReviewMode: () => Promise<boolean>
        onState: (cb: (state: { url: string; title: string; loading: boolean; canGoBack: boolean; canGoForward: boolean; secure: boolean; zoom: number; error?: string }) => void) => () => void
        onPermissionRequest: (cb: (request: { id: string; permission: string; requestingUrl?: string; origin?: string; isMainFrame?: boolean }) => void) => () => void
        onReviewSelection: (cb: (selection: { url: string; title: string; selector: string; text: string; rect: { x: number; y: number; width: number; height: number }; html: string }) => void) => () => void
        onReviewModeChanged: (cb: (enabled: boolean) => void) => () => void
      }
    }
  }
}

function QueryProvider(props: ParentProps) {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        refetchOnReconnect: false,
        refetchOnMount: false,
        refetchOnWindowFocus: false,
      },
    },
  })
  return <QueryClientProvider client={client}>{props.children}</QueryClientProvider>
}

function BodyDesignClass() {
  const settings = useSettings()

  createRenderEffect(() => {
    if (typeof document === "undefined") return

    const enabled = settings.general.newLayoutDesigns()
    document.body.toggleAttribute("data-new-layout", enabled)
    document.body.classList.toggle("text-12-regular", !enabled)
    document.body.classList.toggle("font-(family-name:--font-family-text)", enabled)
    document.body.classList.toggle("text-[13px]", enabled)
    document.body.classList.toggle("font-[440]", enabled)
  })

  return null
}

// Server-agnostic providers shared across every route. These live in the shared
// shell (router root) so they stay mounted regardless of the active server/route.
function SharedProviders(props: ParentProps) {
  initStreamListeners()

  return (
    <>
      <BodyDesignClass />
      <CommandProvider>
        <DesktopCommands />
        <HighlightsProvider>
          <SubscriptionProvider>
            <DailyTaskActivation />
            {props.children}
          </SubscriptionProvider>
        </HighlightsProvider>
      </CommandProvider>
    </>
  )
}

// Daily task activation from the desktop main process. Routing the prompt straight
// through a window event only worked while the legacy session page was mounted;
// the new layout renders the composer on NewHome and /new-session, neither of which
// listened, so scheduled prompts were dropped. This handler lives in the router root
// (always mounted) and opens a session with the prompt pre-filled, working across the
// legacy session page, /new-session drafts, and the new-layout home composer.
function DailyTaskActivation() {
  const global = useGlobal()
  const server = useServer()
  const tabs = useTabs()
  const settings = useSettings()

  const openWithPrompt = (prompt: string) => {
    const conn = server.current
    const directory = (() => {
      if (!conn) return undefined
      const ctx = global.ensureServerCtx(conn)
      if (!ctx) return undefined
      const projects = ctx.projects.list()
      return (
        projects.find((project) => project.worktree === ctx.projects.last())?.worktree ??
        projects[0]?.worktree ??
        ctx.sync.data.path?.home ??
        undefined
      )
    })()
    if (!conn || !directory) return false

    const ctx = global.ensureServerCtx(conn)
    ctx?.projects.open(directory)
    ctx?.projects.touch(directory)

    if (settings.general.newLayoutDesigns()) {
      markDailyTaskAutoSubmit()
      void tabs.newDraft({ server: ServerConnection.key(conn), directory }, prompt)
      return true
    }

    return false
  }

  if (typeof window !== "undefined" && (window as any).api?.onDailyTaskActivate) {
    ;(window as any).api.onDailyTaskActivate((data: { taskId: string; prompt: string; time: string }) => {
      console.log("[DailyTask] Activating AI for task:", data.prompt)
      if (!data?.prompt) return
      untrack(() => {
        const handled = openWithPrompt(data.prompt)
        if (handled) return
        // Fallback: keep the legacy window event for any other mounted listener.
        window.dispatchEvent(new CustomEvent("daily-task-run", { detail: data }))
      })
    })
  }

  return null
}

function DesktopCommands() {
  const command = useCommand()
  const language = useLanguage()
  const platform = usePlatform()

  command.register("desktop", () => {
    const commands: CommandOption[] = []
    if (platform.platform === "desktop" && platform.exportDebugLogs) {
      commands.push({
        id: "logs.export",
        title: "Export logs",
        category: language.t("command.category.settings"),
        onSelect: () => {
          void platform.exportDebugLogs?.()
        },
      })
    }
    return commands
  })

  return null
}

// Server-scoped providers shared by the legacy shell and the top-level new shell.
type ServerScopedShellProps = ParentProps<{
  directory?: () => string | undefined
  serverScoped?: JSX.Element
}>

function ServerScopedProviders(props: ServerScopedShellProps) {
  return (
    <LayoutProvider>
      <CollabProvider>
        {props.serverScoped}
        <ModelsProvider directory={props.directory}>{props.children}</ModelsProvider>
      </CollabProvider>
    </LayoutProvider>
  )
}

function LegacyServerScopedShell(props: ServerScopedShellProps) {
  return (
    <ServerScopedProviders directory={props.directory} serverScoped={props.serverScoped}>
      <LegacyLayout>{props.children}</LegacyLayout>
    </ServerScopedProviders>
  )
}

function NewAppLayout(props: ParentProps<{ serverScoped?: JSX.Element }>) {
  return (
    <SelectedServerProviders>
      <ServerScopedProviders serverScoped={props.serverScoped}>
        <NewLayout>{props.children}</NewLayout>
      </ServerScopedProviders>
    </SelectedServerProviders>
  )
}

// The draft page only renders the prompt composer, so it drops TerminalProvider.
// FileProvider and CommentsProvider stay because PromptInput uses file search and comment context.
function DraftProviders(props: ParentProps) {
  return (
    <FileProvider>
      <PromptProvider>
        <CommentsProvider>{props.children}</CommentsProvider>
      </PromptProvider>
    </FileProvider>
  )
}

export function AppBaseProviders(props: ParentProps<{ locale?: Locale }>) {
  return (
    <MetaProvider>
      <Font />
      <ThemeProvider
        onThemeApplied={(_, mode, scheme) => {
          void window.api?.setTitlebar?.({ mode, scheme })
        }}
      >
        <LanguageProvider locale={props.locale}>
          <UiI18nBridge>
            <ErrorBoundary
              fallback={(error) => {
                Sentry.captureException(error)
                return <ErrorPage error={error} />
              }}
            >
              <QueryProvider>
                <WslServersProvider>
                  <DialogProvider>
                    <MarkedProvider>
                      <FileComponentProvider component={File}>
                        {props.children}
                        <ToolsIntro />
                        <InAppBrowserOverlay />
                      </FileComponentProvider>
                    </MarkedProvider>
                  </DialogProvider>
                </WslServersProvider>
              </QueryProvider>
            </ErrorBoundary>
          </UiI18nBridge>
        </LanguageProvider>
      </ThemeProvider>
    </MetaProvider>
  )
}

function ConnectionGate(props: ParentProps<{ disableHealthCheck?: boolean; startup?: Promise<void> }>) {
  const server = useServer()
  const checkServerHealth = useCheckServerHealth()

  const [checkMode, setCheckMode] = createSignal<"blocking" | "background">("blocking")

  // SAFETY: Maximum splash duration. No matter what happens, splash goes away after 15s.
  const [maxSplashExpired, setMaxSplashExpired] = createSignal(false)
  createEffect(() => {
    const timer = setTimeout(() => setMaxSplashExpired(true), 15_000)
    onCleanup(() => clearTimeout(timer))
  })

  // performs repeated health check with a grace period for
  // non-http connections, otherwise fails instantly
  const [startupHealthCheck, healthCheckActions] = createResource(() =>
    props.disableHealthCheck
      ? true
      : Effect.gen(function* () {
          const { http, type } = server.current ?? {}
          if (!http) {
            // No server yet — wait briefly then consider it passed (sidecar may still be loading)
            yield* Effect.promise(() => new Promise((r) => setTimeout(r, 2000)))
            return true
          }

          while (true) {
            const res = yield* Effect.promise(() => checkServerHealth(http))
            if (res.healthy) return true
            if (checkMode() === "background" || type === "http") return false
          }
        }).pipe(
          Effect.timeoutOrElse({ duration: "10 seconds", orElse: () => Effect.succeed(false) }),
          Effect.ensuring(Effect.sync(() => setCheckMode("background"))),
          Effect.runPromise,
        ),
  )
  const checking = createMemo(
    () => !maxSplashExpired() && checkMode() === "blocking" && ["unresolved", "pending"].includes(startupHealthCheck.state),
  )
  const [startup] = createResource(async () => {
    if (!props.startup) return true
    await Promise.race([
      props.startup.catch((error) => {
        console.error("[startup] startup gate failed", error)
      }),
      new Promise<void>((r) => setTimeout(r, 12_000)),
    ])
    return true
  })
  const startupChecking = createMemo(
    () => !maxSplashExpired() && startupHealthCheck.latest === true && ["unresolved", "pending"].includes(startup.state),
  )
  const loading = createMemo(() => checking() || startupChecking())

  return (
    <>
      <Show when={!checking()}>
        <Show
          when={startupHealthCheck.latest}
          fallback={
            <ConnectionError
              onRetry={() => {
                if (checkMode() === "background") void healthCheckActions.refetch()
              }}
              onServerSelected={(key) => {
                setCheckMode("blocking")
                server.setActive(key)
                void healthCheckActions.refetch()
              }}
            />
          }
        >
          {props.children}
        </Show>
      </Show>
      <Show when={loading()}>
        <div class="fixed inset-0 z-[9999] flex flex-col items-center justify-center bg-background-base">
          <Splash class="w-16 h-20 opacity-50 animate-pulse" />
        </div>
      </Show>
    </>
  )
}

function ConnectionError(props: { onRetry?: () => void; onServerSelected?: (key: ServerConnection.Key) => void }) {
  const language = useLanguage()
  const server = useServer()
  const others = () => server.list.filter((s) => ServerConnection.key(s) !== server.key)
  const name = createMemo(() => server.name || server.key)
  const serverToken = "\u0000server\u0000"
  const unreachable = createMemo(() => language.t("app.server.unreachable", { server: serverToken }).split(serverToken))

  const timer = setInterval(() => props.onRetry?.(), 1000)
  onCleanup(() => clearInterval(timer))

  return (
    <div class="h-dvh w-screen flex flex-col items-center justify-center bg-background-base gap-6 p-6">
      <div class="flex flex-col items-center max-w-md text-center">
        <Splash class="w-12 h-15 mb-4" />
        <p class="text-14-regular text-text-base">
          {unreachable()[0]}
          <span class="text-text-strong font-medium">{name()}</span>
          {unreachable()[1]}
        </p>
        <p class="mt-1 text-12-regular text-text-weak">{language.t("app.server.retrying")}</p>
      </div>
      <Show when={others().length > 0}>
        <div class="flex flex-col gap-2 w-full max-w-sm">
          <span class="text-12-regular text-text-base text-center">{language.t("app.server.otherServers")}</span>
          <div class="flex flex-col gap-1 bg-surface-base rounded-lg p-2">
            <For each={others()}>
              {(conn) => {
                const key = ServerConnection.key(conn)
                return (
                  <button
                    type="button"
                    class="flex items-center gap-3 w-full px-3 py-2 rounded-md hover:bg-surface-raised-base-hover transition-colors text-left"
                    onClick={() => props.onServerSelected?.(key)}
                  >
                    <span class="text-14-regular text-text-strong truncate">{serverName(conn)}</span>
                  </button>
                )
              }}
            </For>
          </div>
        </div>
      </Show>
    </div>
  )
}

function ServerKey(props: ParentProps) {
  const server = useServer()
  return (
    <Show when={server.key} keyed>
      {props.children}
    </Show>
  )
}

export function AppInterface(props: {
  children?: JSX.Element
  defaultServer: ServerConnection.Key
  canonicalLocalServer?: ServerConnection.Key
  servers?: Array<ServerConnection.Any>
  router?: Component<BaseRouterProps>
  disableHealthCheck?: boolean
  startup?: Promise<void>
  serverScoped?: JSX.Element
}) {
  // The visual new layout lives in the router root so it remains mounted across
  // route changes. Draft and session routes override only their server-bound data
  // providers beneath it.
  const ServerShell = (shellProps: ParentProps) => (
    <QueryProvider>
      <SharedProviders>
        {props.children}
        {shellProps.children}
      </SharedProviders>
    </QueryProvider>
  )

  return (
    <ServerProvider
      defaultServer={props.defaultServer}
      canonicalLocalServer={props.canonicalLocalServer}
      servers={props.servers}
    >
      <GlobalProvider>
        <SettingsProvider>
          <ConnectionGate disableHealthCheck={props.disableHealthCheck} startup={props.startup}>
            <Show when={useSettings().general.newLayoutDesigns().toString()} keyed>
              <Dynamic
                component={props.router ?? Router}
                root={(routerProps) => (
                  <TabsProvider>
                    <CloudConversationsProvider>
                    <PermissionProvider>
                      <NotificationProvider>
                        <ServerShell>
                          <Show when={useSettings().general.newLayoutDesigns()} fallback={routerProps.children}>
                            <NewAppLayout serverScoped={props.serverScoped}>{routerProps.children}</NewAppLayout>
                          </Show>
                        </ServerShell>
                      </NotificationProvider>
                    </PermissionProvider>
                    </CloudConversationsProvider>
                  </TabsProvider>
                )}
              >
                <Routes serverScoped={props.serverScoped} />
              </Dynamic>
            </Show>
          </ConnectionGate>
        </SettingsProvider>
      </GlobalProvider>
    </ServerProvider>
  )
}

function Routes(props: { serverScoped?: JSX.Element }) {
  const settings = useSettings()

  return (
    <>
      <Route
        component={(routeProps) => (
          <LegacyServerLayout serverScoped={props.serverScoped}>{routeProps.children}</LegacyServerLayout>
        )}
      >
        <Show when={!settings.general.newLayoutDesigns()}>
          {
            <>
              <Route path="/" component={LegacyHome} />
              <Route path="/server/:serverKey/session/:id" component={LegacyTargetSessionRoute} />
              <Route path="/:dir" component={DirectoryLayout}>
                <Route path="/" component={() => <Navigate href="session" />} />
                <Route path="/session/:id?" component={SessionRoute} />
              </Route>
            </>
          }
        </Show>
      </Route>
      <Show when={settings.general.newLayoutDesigns()}>
        <Route path="/" component={NewHome} />
        <Route path="/cloud/:id?" component={CloudRoute} />
        <Route path="/:dir/session/:id" component={NewLayoutLegacySessionRedirect} />
        <Route path="/server/:serverKey/session/:id" component={TargetSessionRoute} />
      </Show>
      <Route path="/new-session" component={DraftRoute} />
      <Route path="/stream" component={StreamPage} />
    </>
  )
}

/**
 * A conversation lives in a workspace like any session: terminals open in a real
 * folder, so the page runs inside the same providers a session does. The folder is
 * the project the person last picked, or their home folder.
 */
function CloudRoute() {
  const layout = useLayout()
  const serverSync = useServerSync()
  const directory = createMemo(
    () => layout.home.selection().directory ?? layout.projects.list()[0]?.worktree ?? serverSync().data.path.home,
  )
  return (
    <Show when={directory()} keyed>
      {(dir) => (
        <SDKProvider directory={() => dir}>
          <FileProvider>
            <TerminalProvider>
              <CloudSessionPage />
            </TerminalProvider>
          </FileProvider>
        </SDKProvider>
      )}
    </Show>
  )
}

function NewLayoutLegacySessionRedirect() {
  const server = useServer()
  const tabs = useTabs()
  const params = useParams<{ id: string }>()

  return (
    <Show when={tabs.ready()}>
      <Navigate
        href={sessionHref(
          legacySessionServer(
            tabs.store.filter((item) => item.type === "session"),
            params.id,
            server.key,
          ),
          params.id,
        )}
      />
    </Show>
  )
}
