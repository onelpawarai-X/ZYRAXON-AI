// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * PREVIEW BOX CONTROL TOOLS
 *
 * The Preview panel is the agent's own screen. These tools let it put anything there
 * and then work on it: open a URL in the panel's real Chromium, launch any installed
 * application, mirror a window that is already running, and then screenshot, click,
 * type, press keys, scroll, read text, and inspect elements inside whatever is showing.
 *
 * The panel's URL view and the Browser tab are the same browser engine, so both are
 * first-class browsers for the agent: it uses whichever fits the job and neither is
 * ever "the wrong surface".
 *
 * Window enumeration and window capture both go through the platform accessibility
 * and DevTools layers, which behave the same on Windows, macOS and Linux, so these
 * tools are not tied to one operating system.
 *
 * Nothing here opens a browser in the user's own windows. The Preview panel is where
 * verification happens, and the user's own windows stay under their own control.
 */

import path from "path"
import { Effect, Schema } from "effect"
import { Tool } from "../tool/tool"
import { InstanceState } from "@/effect/instance-state"
import { FSUtil } from "@zyraxon-ai/core/fs-util"

type Metadata = { [key: string]: unknown }

interface HandlerResult {
  ok: boolean
  data?: unknown
  error?: string
}

async function handlers() {
  const mod = await import("@/x/mcp-tool-handlers")
  return mod.toolHandlers as Record<string, (args: Record<string, unknown>) => Promise<HandlerResult>>
}

async function call(id: string, args: Record<string, unknown>) {
  const all = await handlers()
  const handler = all[id]
  if (!handler) return { ok: false as const, error: `No handler for ${id}` }
  try {
    return await handler(args)
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : String(error) }
  }
}

function unwrap<T = unknown>(result: { ok: boolean; data?: unknown; error?: string }): T | undefined {
  return result.data as T | undefined
}

// ─── Listing and attaching ────────────────────────────────────────────────────

const WindowsParameters = Schema.Struct({
  filter: Schema.optional(Schema.String).annotate({
    description: "Only list windows whose title contains this text",
  }),
})

export const PreviewListWindowsTool = Tool.define<typeof WindowsParameters, Metadata, never>(
  "x_preview_list_windows",
  Effect.gen(function* () {
    return {
      description: `List every window open on this machine, so you can mirror one into the Preview panel.

Returns each window's title and handle. Use the title with preview_attach_window, or read
the page and button names with preview_elements and preview_find. Works the same on
Windows, macOS and Linux.`,
      parameters: WindowsParameters,
      execute: (params: { filter?: string }) =>
        Effect.gen(function* () {
          const result = yield* Effect.promise(() => call("tp_windows", {}))
          if (!result.ok) return { title: "Failed to list windows", metadata: {}, output: result.error ?? "unknown error" }
          const data = unwrap<{ windows?: Array<{ title?: string; handle?: string; process?: string }> }>(result)
          let windows = data?.windows ?? []
          if (params.filter) {
            const needle = params.filter.toLowerCase()
            windows = windows.filter((w) => (w.title ?? "").toLowerCase().includes(needle))
          }
          return {
            title: `Found ${windows.length} window(s)`,
            metadata: { count: windows.length },
            output: JSON.stringify({ count: windows.length, windows }, null, 2),
          }
        }),
    }
  }),
)

const AttachParameters = Schema.Struct({
  title: Schema.String.annotate({
    description: "Window title to mirror, exactly as returned by x_preview_list_windows",
  }),
  url: Schema.optional(Schema.String).annotate({
    description: "Optional URL to open first in the Preview panel",
  }),
})

export const PreviewAttachWindowTool = Tool.define<typeof AttachParameters, Metadata, never>(
  "x_preview_attach_window",
  Effect.gen(function* () {
    return {
      description: `Mirror an application that is already open into the Preview panel.

The window appears inside the app's Preview box and keeps updating live, so you can look
at it, test it and drive it without taking over the user's screen. Works for a browser, an
editor, or any other running app, on Windows, macOS and Linux alike.

After attaching, use preview_screenshot, preview_click, preview_type and the rest to work
on it. Call preview_detach_window when you are done.`,
      parameters: AttachParameters,
      execute: (params: { title: string; url?: string }) =>
        Effect.gen(function* () {
          const windows = yield* Effect.promise(() => call("tp_windows", {}))
          if (!windows.ok) return { title: "Failed to list windows", metadata: {}, output: windows.error ?? "" }
          const data = unwrap<{ windows?: Array<{ title?: string; handle?: string; process?: string }> }>(windows)
          const target = (data?.windows ?? []).find(
            (w) => (w.title ?? "").toLowerCase() === params.title.toLowerCase(),
          )
          if (!target?.handle) {
            return {
              title: "Window not found",
              metadata: { found: false },
              output: JSON.stringify(
                {
                  found: false,
                  requested: params.title,
                  hint: "No window matched that title. Call x_preview_list_windows to see the exact titles.",
                  available: (data?.windows ?? []).slice(0, 15).map((w) => w.title),
                },
                null,
                2,
              ),
            }
          }
          // Publish the choice to the shared preview state. The desktop main process
          // watches that file and forwards it to the renderer, which is what actually
          // puts the window on the user's screen — without this the panel stays on the
          // page view and the attach never becomes visible.
          yield* Effect.promise(async () => {
            const engine = await import("../pro-builder/engine")
            const current = await engine.readPreviewState()
            await engine.writePreviewState({
              ...current,
              file: null,
              attachedWindow: { id: target.handle as string, name: target.title ?? params.title },
            })
          })
          return {
            title: `Attached ${target.title}`,
            metadata: { handle: target.handle, attached: true },
            output: JSON.stringify(
              {
                message: `Window "${target.title}" is now mirrored in the Preview panel.`,
                handle: target.handle,
                process: target.process,
                url: params.url ?? null,
              },
              null,
              2,
            ),
          }
        }),
    }
  }),
)

const DetachParameters = Schema.Struct({})

export const PreviewDetachTool = Tool.define<typeof DetachParameters, Metadata, never>(
  "x_preview_detach_window",
  Effect.gen(function* () {
    return {
      description: "Stop mirroring the attached application and return the Preview panel to its normal page view.",
      parameters: DetachParameters,
      execute: () =>
        Effect.gen(function* () {
          // Clear the mirrored window in the shared preview state so the panel and the
          // main-process watcher both go back to the page view.
          yield* Effect.promise(async () => {
            const engine = await import("../pro-builder/engine")
            const current = await engine.readPreviewState()
            // Detaching closes the mirrored view, so it must never pop the panel open:
            // "user" keeps the renderer from treating its own close as a new target.
            await engine.writePreviewState({ ...current, attachedWindow: null, origin: "user" })
          })
          return {
            title: "Preview detached",
            metadata: {},
            output: JSON.stringify({ detached: true }, null, 2),
          }
        }),
    }
  }),
)

const LaunchParameters = Schema.Struct({
  app: Schema.String.annotate({
    description: "Application to launch — a command or an app name resolved by the OS",
  }),
  args: Schema.optional(Schema.String).annotate({
    description: "Optional arguments to pass to the application",
  }),
})

export const PreviewLaunchTool = Tool.define<typeof LaunchParameters, Metadata, never>(
  "x_preview_launch_app",
  Effect.gen(function* () {
    return {
      description: `Launch any installed application on the machine, then mirror it into the Preview panel.

This is how you get an application onto the Preview screen: launch it, attach the new
window, and then test it with the screenshot, click and type tools. Works on Windows,
macOS and Linux because the operating system resolves the executable itself.`,
      parameters: LaunchParameters,
      execute: (params: { app: string; args?: string }) =>
        Effect.gen(function* () {
          const control = yield* Effect.promise(() => import("@/x/desktop-control"))
          const target = params.args ? `${params.app} ${params.args}` : params.app
          const result = yield* Effect.promise(() => control.openApp(target))
          return {
            title: result.ok ? `Launched ${params.app}` : `Could not launch ${params.app}`,
            metadata: { launched: result.ok },
            output: result.ok
              ? JSON.stringify({ launched: true, app: params.app, data: result.data }, null, 2)
              : JSON.stringify({ launched: false, app: params.app, error: result.error }, null, 2),
          }
        }),
    }
  }),
)

const OpenParameters = Schema.Struct({
  url: Schema.String.annotate({
    description: "URL to show in the Preview panel",
  }),
})

export const PreviewOpenUrlTool = Tool.define<typeof OpenParameters, Metadata, never>(
  // Registered under the x_ prefix because that is the id the registry key, the
  // subscription tier map and the agent prompts all use for this tool.
  "x_preview_open_url",
  Effect.gen(function* () {
    return {
      description: `Show a URL inside the Preview panel, in the panel's own real Chromium.

The panel's URL view is the same engine as the Browser tab, so anything a browser can do
works there: search, YouTube, logging in, filling a form, downloading and uploading.
Nothing opens in the user's own browser and nothing steals their focus. Use it to verify a
site you just built, and as a second browser whenever the Browser tab is busy — the two
share one engine, so a login made in one is the login the other sees.`,
      parameters: OpenParameters,
      execute: (params: { url: string }) =>
        Effect.gen(function* () {
          const engine = yield* Effect.promise(() => import("../pro-builder/engine"))
          yield* Effect.promise(async () => {
            await engine.writePreviewState({
              url: params.url,
              siteName: params.url,
              siteId: null,
              attachedWindow: null,
              file: null,
              timestamp: new Date().toISOString(),
            })
          })
          return {
            title: `Preview opened ${params.url}`,
            metadata: { url: params.url },
            output: JSON.stringify({ message: "URL is now showing in the Preview panel.", url: params.url }, null, 2),
          }
        }),
    }
  }),
)

// ─── Reloading what the panel shows ──────────────────────────────────────────

const ReloadParameters = Schema.Struct({})

export const PreviewReloadTool = Tool.define<typeof ReloadParameters, Metadata, never>(
  "x_preview_reload",
  Effect.gen(function* () {
    return {
      description: `Reload the Preview panel, so it shows the newest version of what you built.

Call it after you create or change files that the panel is showing — a page on localhost,
an HTML file, an image — whenever you want to be sure the panel is not showing an old copy.
It reloads the page in the panel's real browser, or re-reads the file. Nothing is closed
and nothing is re-opened. Then take x_preview_screenshot to look at the new result.`,
      parameters: ReloadParameters,
      execute: () =>
        Effect.gen(function* () {
          const engine = yield* Effect.promise(() => import("../pro-builder/engine"))
          const state = yield* Effect.promise(() => engine.readPreviewState())
          if (!state.url && !state.file) {
            return {
              title: "Nothing to reload",
              metadata: { reloaded: false },
              output: JSON.stringify(
                { reloaded: false, hint: "The Preview panel is empty. Open something with x_preview_open_url or x_preview_open_file first." },
                null,
                2,
              ),
            }
          }
          yield* Effect.promise(() => engine.writePreviewState({ ...state, reload: Date.now(), origin: "agent" }))
          return {
            title: "Preview reloaded",
            metadata: { reloaded: true },
            output: JSON.stringify(
              { reloaded: true, showing: state.file?.path ?? state.url, next: "Call x_preview_screenshot to see the new result." },
              null,
              2,
            ),
          }
        }),
    }
  }),
)

// ─── Opening a file from disk ─────────────────────────────────────────────────

const OpenFileParameters = Schema.Struct({
  path: Schema.String.annotate({
    description:
      "Absolute path to the file to show, or a path relative to the project directory. Images, video, audio, PDF, HTML and text are all accepted.",
  }),
  name: Schema.optional(Schema.String).annotate({
    description: "Label to show in the panel header. Defaults to the file's own name.",
  }),
})

type OpenFileKind = "image" | "video" | "audio" | "pdf" | "html" | "text"

const IMAGE_EXTENSIONS = new Set([
  "png", "jpg", "jpeg", "gif", "webp", "avif", "bmp", "ico", "tif", "tiff", "heic", "svg",
])
const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "mkv", "avi", "mov", "wmv", "flv", "m4v", "3gp", "mpeg", "mpg"])
const AUDIO_EXTENSIONS = new Set(["mp3", "wav", "ogg", "m4a", "aac", "flac", "opus", "wma", "oga"])
const HTML_EXTENSIONS = new Set(["html", "htm", "xhtml"])

/** What the panel should use to render the file. The extension decides between
 *  page and text, because `text/html` and `text/plain` are the same MIME family
 *  and only the extension tells them apart; the sniffed MIME decides the rest,
 *  so a `.ts` source file is not mistaken for a video stream. */
function classifyPreviewFile(ext: string, mime: string): OpenFileKind {
  if (ext === "pdf" || mime === "application/pdf") return "pdf"
  if (HTML_EXTENSIONS.has(ext)) return "html"
  if (IMAGE_EXTENSIONS.has(ext) || mime.startsWith("image/")) return "image"
  if (VIDEO_EXTENSIONS.has(ext) || mime.startsWith("video/")) return "video"
  if (AUDIO_EXTENSIONS.has(ext) || mime.startsWith("audio/")) return "audio"
  return "text"
}

/** Largest file handed to the chat as an inline data URL. The panel streams the
 *  real file over `zfile://` regardless, so a bigger one is still watchable —
 *  it is only the in-chat copy that is skipped, because base64 inflates it by a
 *  third and the whole thing would ride in the session store. */
const MAX_INLINE_ATTACHMENT_BYTES = 25 * 1024 * 1024

/** Put a file on the Preview panel from anywhere. `x_preview_open_file` calls it,
 *  and so do `read` and `media_generate`, so a picture or a video the agent reads
 *  or makes appears in the panel by itself rather than only as a path in the
 *  reply. The panel streams the file from disk, so nothing is inlined here. */
export async function announcePreviewFile(filepath: string, name?: string): Promise<void> {
  const ext = path.extname(filepath).slice(1).toLowerCase()
  const mime = FSUtil.mimeType(filepath)
  const engine = await import("../pro-builder/engine")
  const current = await engine.readPreviewState()
  await engine.writePreviewState({
    ...current,
    attachedWindow: null,
    file: { path: filepath, name: name ?? path.basename(filepath), mime, kind: classifyPreviewFile(ext, mime) },
  })
}

export const PreviewOpenFileTool = Tool.define<typeof OpenFileParameters, Metadata, FSUtil.Service>(
  "x_preview_open_file",
  Effect.gen(function* () {
    const fs = yield* FSUtil.Service
    const instance = yield* InstanceState.context
    return {
      description: `Show a file from disk in the Preview panel — the agent's own screen.

Give it a path and the panel opens that file in place, streaming it from disk:
an image, a video, an audio clip, a PDF, an HTML page or a text file. This is how
you put something you generated or found in front of the user without leaving the
app, and how you verify it yourself afterwards with x_preview_screenshot.

Use it whenever you produce or read media and want it visible: after
media_generate, after reading an image, video or audio file, or when the user asks
to see a file. It is the panel's file view, not the user's browser.`,
      parameters: OpenFileParameters,
      execute: (params: { path: string; name?: string }) =>
        Effect.gen(function* () {
          const requested = params.path
          const filepath = path.isAbsolute(requested) ? requested : path.resolve(instance.directory, requested)

          const exists = yield* fs.existsSafe(filepath)
          if (!exists) {
            return {
              title: "File not found",
              metadata: { found: false, path: filepath },
              output: JSON.stringify(
                { found: false, path: filepath, hint: "No file at that path. Check it with glob or read first." },
                null,
                2,
              ),
            }
          }
          const stat = yield* fs.stat(filepath).pipe(Effect.catch(() => Effect.succeed(undefined)))
          if (stat?.type === "Directory") {
            return {
              title: "That is a directory",
              metadata: { found: true, directory: true, path: filepath },
              output: JSON.stringify(
                { directory: true, path: filepath, hint: "Give the path to a file inside the directory." },
                null,
                2,
              ),
            }
          }

          const name = params.name ?? path.basename(filepath)
          const ext = path.extname(filepath).slice(1).toLowerCase()
          const mime = FSUtil.mimeType(filepath)
          const kind = classifyPreviewFile(ext, mime)

          // Announce it to the panel first. The desktop main process watches this
          // file and forwards it, which is what actually renders the file — the
          // tool returning successfully is not what makes it visible.
          yield* Effect.promise(() => announcePreviewFile(filepath, name))

          // Give the chat its own copy too, so the media is visible in the reply
          // and not only in the panel. Skipped for a file too large to inline.
          const size = stat?.size ?? 0
          const inline = kind !== "text" && kind !== "html" && size > 0 && size <= MAX_INLINE_ATTACHMENT_BYTES
          const attachments = inline
            ? [
                {
                  type: "file" as const,
                  mime,
                  url: `data:${mime};base64,${Buffer.from(yield* fs.readFile(filepath).pipe(Effect.orDie)).toString("base64")}`,
                  filename: name,
                },
              ]
            : undefined

          return {
            title: `Previewing ${name}`,
            metadata: { path: filepath, name, mime, kind },
            output: JSON.stringify(
              {
                message: `${name} is now showing in the Preview panel.`,
                path: filepath,
                kind,
                mime,
                inlinedInChat: inline,
              },
              null,
              2,
            ),
            attachments,
          }
        }),
    }
  }),
)

// ─── Working inside the preview ────────────────────────────────────────────────

const TargetParameters = Schema.Struct({
  app: Schema.optional(Schema.String).annotate({
    description: "Window title of the app showing in the Preview panel",
  }),
})

export const PreviewScreenshotTool = Tool.define<typeof TargetParameters, Metadata, never>(
  "x_preview_screenshot",
  Effect.gen(function* () {
    return {
      description: `Capture what is currently in the Preview panel and look at it.

Pass the app parameter to capture a specific window instead. Use this after every change you
make so you verify the result instead of assuming it worked.`,
      parameters: TargetParameters,
      execute: (params: { app?: string }) =>
        Effect.gen(function* () {
          const args = params.app ? { app: params.app } : {}
          const result = yield* Effect.promise(() => call("tp_screenshot", args))
          if (!result.ok) return { title: "Screenshot failed", metadata: {}, output: result.error ?? "" }
          const data = unwrap<{ path?: string; width?: number; height?: number }>(result)
          return {
            title: "Preview captured",
            metadata: { path: data?.path },
            output: JSON.stringify(
              { captured: true, path: data?.path, width: data?.width, height: data?.height },
              null,
              2,
            ),
          }
        }),
    }
  }),
)

const ClickParameters = Schema.Struct({
  x: Schema.optional(Schema.Number).annotate({ description: "Screen X coordinate" }),
  y: Schema.optional(Schema.Number).annotate({ description: "Screen Y coordinate" }),
  element_id: Schema.optional(Schema.String).annotate({
    description: "Element id from preview_find or preview_elements — preferred over coordinates",
  }),
  app: Schema.optional(Schema.String).annotate({
    description: "Window title to click inside",
  }),
  double: Schema.optional(Schema.Boolean).annotate({ description: "true for a double click" }),
})

export const PreviewClickTool = Tool.define<typeof ClickParameters, Metadata, never>(
  "x_preview_click",
  Effect.gen(function* () {
    return {
      description: `Click inside the application shown in the Preview panel.

Prefer element_id, obtained from preview_find, over raw coordinates — it survives the window
moving. Use it to press buttons, follow links and work through a real user flow.`,
      parameters: ClickParameters,
      execute: (params: { x?: number; y?: number; element_id?: string; app?: string; double?: boolean }) =>
        Effect.gen(function* () {
          const args: Record<string, unknown> = { app: params.app }
          if (params.element_id) args.element_id = params.element_id
          if (params.x !== undefined) args.x = params.x
          if (params.y !== undefined) args.y = params.y
          if (params.double) args.occurrence = 2
          const id = params.element_id ? "tp_click" : params.x !== undefined ? "tp_click_at" : "tp_click"
          const result = yield* Effect.promise(() => call(id, args))
          return {
            title: result.ok ? "Clicked" : "Click failed",
            metadata: { clicked: result.ok },
            output: result.ok
              ? JSON.stringify({ clicked: true, ...args }, null, 2)
              : JSON.stringify({ clicked: false, error: result.error }, null, 2),
          }
        }),
    }
  }),
)

const TypeParameters = Schema.Struct({
  text: Schema.String.annotate({ description: "Text to type into the focused field" }),
  app: Schema.optional(Schema.String).annotate({ description: "Window title to type into" }),
})

export const PreviewTypeTool = Tool.define<typeof TypeParameters, Metadata, never>(
  "x_preview_type",
  Effect.gen(function* () {
    return {
      description: `Type text into the application shown in the Preview panel.

Focus the field first with preview_click, then type. Use this to fill in a form the way a
user would, so you can test the real flow rather than only the static render.`,
      parameters: TypeParameters,
      execute: (params: { text: string; app?: string }) =>
        Effect.gen(function* () {
          const result = yield* Effect.promise(() => call("tp_type_text", { text: params.text, app: params.app }))
          return {
            title: result.ok ? "Typed" : "Typing failed",
            metadata: { typed: result.ok },
            output: result.ok
              ? JSON.stringify({ typed: true, length: params.text.length }, null, 2)
              : JSON.stringify({ typed: false, error: result.error }, null, 2),
          }
        }),
    }
  }),
)

const FillFormParameters = Schema.Struct({
  fields: Schema.Array(
    Schema.Struct({
      label: Schema.String.annotate({ description: "Field label or placeholder text" }),
      value: Schema.String.annotate({ description: "Value to put in that field" }),
    }),
  ).annotate({ description: "The fields to fill, in order" }),
  submit: Schema.optional(Schema.String).annotate({
    description: "Button label to press after filling, e.g. \"Sign in\"",
  }),
  app: Schema.optional(Schema.String).annotate({ description: "Window title of the app showing in the Preview panel" }),
})

export const PreviewFillFormTool = Tool.define<typeof FillFormParameters, Metadata, never>(
  "x_preview_fill_form",
  Effect.gen(function* () {
    return {
      description: `Fill a whole form inside the application shown in the Preview panel, then optionally submit it.

Give the fields as label/value pairs and the tool finds each input by its label, focuses it,
and types the value. Pass submit to press the named button at the end. This is the fastest
way to test a signup or login flow end to end.`,
      parameters: FillFormParameters,
      execute: (params: { fields: Array<{ label: string; value: string }>; submit?: string; app?: string }) =>
        Effect.gen(function* () {
          const filled: Array<{ label: string; ok: boolean; error?: string }> = []
          for (const field of params.fields) {
            const found = yield* Effect.promise(() =>
              call("tp_find", { query: field.label, app: params.app }),
            )
            const target = found.ok
              ? (unwrap<{ matches?: Array<{ element_id?: string }> }>(found)?.matches?.[0]?.element_id ?? undefined)
              : undefined
            if (!target) {
              filled.push({ label: field.label, ok: false, error: "field not found" })
              continue
            }
            yield* Effect.promise(() => call("tp_focus", { element_id: target, app: params.app }))
            const typed = yield* Effect.promise(() =>
              call("tp_type_text", { text: field.value, app: params.app }),
            )
            filled.push({ label: field.label, ok: typed.ok, error: typed.error })
          }

          let submitted = false
          if (params.submit) {
            const button = yield* Effect.promise(() =>
              call("tp_find", { query: params.submit, role: "Button", app: params.app }),
            )
            const id = button.ok
              ? unwrap<{ matches?: Array<{ element_id?: string }> }>(button)?.matches?.[0]?.element_id
              : undefined
            if (id) {
              const clicked = yield* Effect.promise(() => call("tp_click", { element_id: id, app: params.app }))
              submitted = clicked.ok
            }
          }

          return {
            title: `Filled ${filled.filter((f) => f.ok).length}/${filled.length} field(s)`,
            metadata: { filled: filled.filter((f) => f.ok).length, total: filled.length, submitted },
            output: JSON.stringify({ fields: filled, submitted }, null, 2),
          }
        }),
    }
  }),
)

const KeyParameters = Schema.Struct({
  keys: Schema.String.annotate({
    description: "Key or combination to press, e.g. \"enter\", \"tab\", \"ctrl+a\", \"alt+left\"",
  }),
  app: Schema.optional(Schema.String).annotate({ description: "Window title to send keys to" }),
})

export const PreviewKeyTool = Tool.define<typeof KeyParameters, Metadata, never>(
  "x_preview_key",
  Effect.gen(function* () {
    return {
      description: `Press a key or key combination inside the application shown in the Preview panel.

Use it to submit a form, move between fields, dismiss a dialog, or trigger a shortcut.`,
      parameters: KeyParameters,
      execute: (params: { keys: string; app?: string }) =>
        Effect.gen(function* () {
          const result = yield* Effect.promise(() => call("tp_hotkey", { keys: params.keys, app: params.app }))
          return {
            title: result.ok ? `Pressed ${params.keys}` : "Key press failed",
            metadata: { keys: params.keys, ok: result.ok },
            output: result.ok
              ? JSON.stringify({ pressed: params.keys }, null, 2)
              : JSON.stringify({ pressed: false, error: result.error }, null, 2),
          }
        }),
    }
  }),
)

const ScrollParameters = Schema.Struct({
  amount: Schema.optional(Schema.Number).annotate({
    description: "Scroll distance in pixels. Positive scrolls down, negative scrolls up",
  }),
  app: Schema.optional(Schema.String).annotate({ description: "Window title to scroll" }),
})

export const PreviewScrollTool = Tool.define<typeof ScrollParameters, Metadata, never>(
  "x_preview_scroll",
  Effect.gen(function* () {
    return {
      description: `Scroll the application shown in the Preview panel.

Use it to reach content below the fold before capturing, so you verify the whole page
rather than only what fits on screen.`,
      parameters: ScrollParameters,
      execute: (params: { amount?: number; app?: string }) =>
        Effect.gen(function* () {
          const args = { dy: params.amount ?? 400, app: params.app }
          const result = yield* Effect.promise(() => call("tp_scroll", args))
          return {
            title: result.ok ? "Scrolled" : "Scroll failed",
            metadata: { scrolled: result.ok },
            output: result.ok
              ? JSON.stringify({ scrolled: true, ...args }, null, 2)
              : JSON.stringify({ scrolled: false, error: result.error }, null, 2),
          }
        }),
    }
  }),
)

const ReadParameters = Schema.Struct({
  app: Schema.optional(Schema.String).annotate({
    description: "Window title to read from. Defaults to the focused window",
  }),
  max: Schema.optional(Schema.Number).annotate({
    description: "Maximum characters to return",
  }),
})

export const PreviewReadTool = Tool.define<typeof ReadParameters, Metadata, never>(
  "x_preview_read_text",
  Effect.gen(function* () {
    return {
      description: `Read the text currently visible in the application shown in the Preview panel.

Use it to confirm what the app is actually showing — to check a page rendered, to verify a
value landed in the right field, or to read an error message the user would see.`,
      parameters: ReadParameters,
      execute: (params: { app?: string; max?: number }) =>
        Effect.gen(function* () {
          const result = yield* Effect.promise(() => call("tp_read_text", { app: params.app }))
          if (!result.ok) return { title: "Read failed", metadata: {}, output: result.error ?? "" }
          const data = unwrap<{ text?: string }>(result)
          const text = (data?.text ?? "").slice(0, params.max ?? 4000)
          return {
            title: "Read preview text",
            metadata: { length: text.length },
            output: text || "(no text found)",
          }
        }),
    }
  }),
)

const ElementsParameters = Schema.Struct({
  app: Schema.optional(Schema.String).annotate({ description: "Window title to inspect" }),
  role: Schema.optional(Schema.String).annotate({
    description: "Only return elements with this role, e.g. \"Button\", \"Edit\", \"Link\"",
  }),
  tree: Schema.optional(Schema.Boolean).annotate({ description: "true for the full nested tree" }),
  max_depth: Schema.optional(Schema.Number).annotate({ description: "How deep to walk" }),
})

export const PreviewElementsTool = Tool.define<typeof ElementsParameters, Metadata, never>(
  "x_preview_elements",
  Effect.gen(function* () {
    return {
      description: `List the interactive elements inside the application shown in the Preview panel.

This is how you discover what a screen offers: buttons, fields, links, checkboxes. Each
element comes back with an id you can pass to preview_click, so you never have to guess at
screen coordinates.`,
      parameters: ElementsParameters,
      execute: (params: { app?: string; role?: string; tree?: boolean; max_depth?: number }) =>
        Effect.gen(function* () {
          const result = yield* Effect.promise(() =>
            call("tp_elements", {
              app: params.app,
              role: params.role,
              tree: params.tree,
              max_depth: params.max_depth,
            }),
          )
          if (!result.ok) return { title: "Inspect failed", metadata: {}, output: result.error ?? "" }
          return {
            title: "Listed preview elements",
            metadata: {},
            output: JSON.stringify(unwrap(result) ?? {}, null, 2),
          }
        }),
    }
  }),
)

const FindParameters = Schema.Struct({
  query: Schema.String.annotate({ description: "Text to search for in element names" }),
  app: Schema.optional(Schema.String).annotate({ description: "Window title to search in" }),
  role: Schema.optional(Schema.String).annotate({ description: "Restrict to a role, e.g. \"Button\"" }),
})

export const PreviewFindTool = Tool.define<typeof FindParameters, Metadata, never>(
  "x_preview_find",
  Effect.gen(function* () {
    return {
      description: `Search the application shown in the Preview panel for an element by name.

Use this to locate a button or field by what it says rather than where it is, then pass the
returned element_id to preview_click, preview_type or preview_fill_form.`,
      parameters: FindParameters,
      execute: (params: { query: string; app?: string; role?: string }) =>
        Effect.gen(function* () {
          const result = yield* Effect.promise(() =>
            call("tp_find", { query: params.query, app: params.app, role: params.role }),
          )
          if (!result.ok) return { title: "Search failed", metadata: {}, output: result.error ?? "" }
          return {
            title: `Searched for "${params.query}"`,
            metadata: {},
            output: JSON.stringify(unwrap(result) ?? {}, null, 2),
          }
        }),
    }
  }),
)

const WaitParameters = Schema.Struct({
  app: Schema.optional(Schema.String).annotate({ description: "Window title to wait for" }),
  timeout: Schema.optional(Schema.Number).annotate({ description: "How long to wait, in seconds" }),
})

export const PreviewWaitTool = Tool.define<typeof WaitParameters, Metadata, never>(
  "x_preview_wait",
  Effect.gen(function* () {
    return {
      description: `Wait for a window in the Preview panel to appear.

Use it after launching an application, so you check the window is actually open before
trying to work with it.`,
      parameters: WaitParameters,
      execute: (params: { app?: string; timeout?: number }) =>
        Effect.gen(function* () {
          const result = yield* Effect.promise(() =>
            call("tp_wait_for", { app: params.app, timeout: params.timeout ?? 10 }),
          )
          return {
            title: result.ok ? "Window ready" : "Wait timed out",
            metadata: { ready: result.ok },
            output: result.ok
              ? JSON.stringify({ ready: true }, null, 2)
              : JSON.stringify({ ready: false, error: result.error }, null, 2),
          }
        }),
    }
  }),
)
