// Copyright (c) 2026 onelpawarai. All rights reserved.

export * as CloudUi from "./ui"

import { execFile } from "node:child_process"
import { promisify } from "node:util"

const run = promisify(execFile)

/**
 * The computer's own controls, read and pressed.
 *
 * Every platform publishes an accessibility tree: the window, its controls, the
 * label the OS itself gave each one, and where it sits. That is better than a
 * picture for driving a machine — the label is exact, it arrives in whatever
 * language the app uses, and the same coordinates that name a button press it.
 * Windows uses UI Automation, macOS the AX tree through System Events, Linux
 * AT-SPI. OCR is the fallback when a platform has no tree to offer.
 */

export interface Element {
  readonly label: string
  readonly type?: string
  readonly x: number
  readonly y: number
  readonly editable?: boolean
  readonly offscreen?: boolean
}

const script = (body: string) => Buffer.from(body, "utf16le").toString("base64")

const WIN_TREE = `
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
$focus = [System.Windows.Automation.AutomationElement]::FocusedElement
$root = $focus
while ($root -ne $null -and $root.Current.ControlType.ProgrammaticName -ne "ControlType.Window") {
  $parent = $walker.GetParent($root)
  if ($parent -eq $null) { break }
  $root = $parent
}
if ($root -eq $null) { $root = [System.Windows.Automation.AutomationElement]::RootElement }
$script:out = New-Object System.Collections.ArrayList
function Walk($e, $d) {
  if ($d -gt 7) { return }
  $c = $e.Current
  $r = $c.BoundingRectangle
  if ($c.Name -and ($r.Width -gt 0) -and ($r.Height -gt 0)) {
    [void]$script:out.Add([pscustomobject]@{
      label = $c.Name
      type = ($c.ControlType.ProgrammaticName -replace "ControlType\\.", "")
      x = [int]($r.X + $r.Width / 2)
      y = [int]($r.Y + $r.Height / 2)
      editable = $c.IsKeyboardFocusable
      offscreen = $c.IsOffscreen
    })
  }
  $child = $walker.GetFirstChild($e)
  while ($child -ne $null) {
    Walk $child ($d + 1)
    $child = $walker.GetNextSibling($child)
  }
}
Walk $root 0
$name = $root.Current.Name
[pscustomobject]@{ window = $name; elements = @($script:out) } | ConvertTo-Json -Depth 4 -Compress
`

const MAC_TREE = `
const se = Application("System Events")
const procs = se.applicationProcesses.whose({ frontmost: true })
const p = procs.length ? procs[0] : null
if (!p) JSON.stringify({ window: "", elements: [] })
else {
  const wins = p.windows
  const w = wins.length ? wins[0] : null
  const out = []
  const push = (el, depth) => {
    if (depth > 7) return
    let role = ""
    let name = ""
    try { role = el.role() } catch (e) { role = "" }
    try { name = el.name() } catch (e) { name = "" }
    let pos = null
    let size = null
    try { pos = el.position() } catch (e) { pos = null }
    try { size = el.size() } catch (e) { size = null }
    if (name && pos && size) {
      out.push({
        label: name,
        type: role,
        x: Math.round(pos[0] + size[0] / 2),
        y: Math.round(pos[1] + size[1] / 2),
        editable: role === "AXTextField" || role === "AXTextArea" || role === "AXComboBox",
      })
    }
    let kids = []
    try { kids = el.uiElements() } catch (e) { kids = [] }
    for (let i = 0; i < kids.length; i++) push(kids[i], depth + 1)
  }
  if (w) push(w, 0)
  JSON.stringify({ window: w ? (() => { try { return w.name() } catch (e) { return "" } })() : "", elements: out })
}
`

const LINUX_TREE = `
import json, sys
try:
    import gi
    gi.require_version("Atspi", "2.0")
    from gi.repository import Atspi
except Exception:
    print(json.dumps({"window": "", "elements": []}))
    sys.exit(0)

out = []
window = ""

def label_of(node):
    try:
        return node.get_name() or ""
    except Exception:
        return ""

def walk(node, depth):
    global window
    if depth > 7 or len(out) > 400:
        return
    try:
        role = node.get_role_name() or ""
    except Exception:
        role = ""
    name = label_of(node)
    try:
        ext = node.get_extents(Atspi.CoordType.SCREEN)
    except Exception:
        ext = None
    if name and ext and ext.width > 0 and ext.height > 0:
        if role in ("frame", "window") and not window:
            window = name
        out.append({
            "label": name,
            "type": role,
            "x": int(ext.x + ext.width / 2),
            "y": int(ext.y + ext.height / 2),
            "editable": role in ("text", "entry", "password text"),
        })
    try:
        count = node.get_child_count()
    except Exception:
        return
    for i in range(count):
        try:
            child = node.get_child_at_index(i)
        except Exception:
            continue
        if child:
            walk(child, depth + 1)

desktop = Atspi.get_desktop(0)
for i in range(desktop.get_child_count()):
    app = desktop.get_child_at_index(i)
    if not app:
        continue
    for j in range(app.get_child_count()):
        frame = app.get_child_at_index(j)
        if frame and label_of(frame):
            walk(frame, 0)
            if window and out:
                break
    if window and out:
        break

print(json.dumps({"window": window, "elements": out}))
`

const MAX_ELEMENTS = 60

/** The frontmost window's controls as lines that carry their own press point. */
export async function tree(): Promise<string> {
  return format(await elements())
}

/** The same lines, from a tree already read — one platform call, not two. */
export function format(found: { window: string; elements: Element[] }): string {
  if (!found.elements.length) return ""
  const seen = new Set<string>()
  const lines: string[] = []
  let listed = 0
  let cut = false
  for (const element of found.elements) {
    if (listed >= MAX_ELEMENTS) {
      cut = true
      break
    }
    const label = element.label.trim()
    // A list repeats the same label down the screen; one entry each keeps the
    // digest readable and stops a long list eating the whole budget.
    if (!label || !seen.add(label.toLowerCase())) continue
    const flags = [element.type, element.editable ? "editable" : "", element.offscreen ? "offscreen" : ""]
      .filter(Boolean)
      .join(" ")
    lines.push(`- "${label}"${flags ? ` [${flags}]` : ""} @(${element.x},${element.y})`)
    listed++
  }
  if (cut) lines.push("- … (more is on the screen)")
  return lines.join("\n")
}

export async function elements(): Promise<{ window: string; elements: Element[] }> {
  try {
    const raw =
      process.platform === "win32"
        ? (await run("powershell", ["-NoProfile", "-NonInteractive", "-EncodedCommand", script(WIN_TREE)], {
            maxBuffer: 16 * 1024 * 1024,
            timeout: 20_000,
          })).stdout
        : process.platform === "darwin"
          ? (await run("osascript", ["-l", "JavaScript", "-e", MAC_TREE], { timeout: 25_000 })).stdout
          : (await run("python3", ["-c", LINUX_TREE], { timeout: 25_000 })).stdout
    const parsed = JSON.parse(raw.trim() || "{}") as { window?: unknown; elements?: unknown }
    const list = Array.isArray(parsed.elements) ? (parsed.elements as Element[]) : []
    return { window: typeof parsed.window === "string" ? parsed.window : "", elements: list }
  } catch {
    return { window: "", elements: [] }
  }
}

/** The open windows, so an agent can tell what is already running before it opens another. */
export async function windows(): Promise<string> {
  try {
    if (process.platform === "win32") {
      const body = `
Get-Process | Where-Object { $_.MainWindowTitle } | Select-Object -First 40 |
  ForEach-Object { "- " + $_.ProcessName + " · " + $_.MainWindowTitle } | Out-String
`
      return (await run("powershell", ["-NoProfile", "-EncodedCommand", script(body)], { timeout: 20_000 })).stdout.trim()
    }
    if (process.platform === "darwin") {
      const body = `
const se = Application("System Events")
const rows = []
const procs = se.applicationProcesses.whose({ backgroundOnly: false })()
for (let i = 0; i < procs.length && rows.length < 40; i++) {
  let title = ""
  try { title = procs[i].windows.length ? procs[i].windows[0].name() : "" } catch (e) { title = "" }
  if (title) rows.push("- " + procs[i].name() + " · " + title)
}
rows.join("\\n")
`
      return (await run("osascript", ["-l", "JavaScript", "-e", body], { timeout: 25_000 })).stdout.trim()
    }
    return (await run("sh", ["-c", "command -v wmctrl >/dev/null && wmctrl -l | head -40 || true"], { timeout: 10_000 })).stdout.trim()
  } catch {
    return ""
  }
}

/** Start an application, or open a file or URL in the one that owns it. */
export async function openApp(target: string): Promise<string> {
  const value = target.trim()
  if (!value) return "Nothing to open."
  try {
    if (process.platform === "win32") {
      const body = `
$ErrorActionPreference = "Stop"
$target = ${JSON.stringify(value)}
if (Test-Path $target) { Start-Process -FilePath $target }
else { Start-Process $target }
"started: $target"
`
      return (await run("powershell", ["-NoProfile", "-EncodedCommand", script(body)], { timeout: 30_000 })).stdout.trim()
    }
    if (process.platform === "darwin") {
      const exists = await run("sh", ["-c", `test -e ${JSON.stringify(value)} && echo file || echo app`]).catch(() => ({
        stdout: "app",
      }))
      const args = exists.stdout.trim() === "file" ? [value] : ["-a", value]
      await run("open", args, { timeout: 30_000 })
      return `started: ${value}`
    }
    const tool = await run("sh", ["-c", "command -v gtk-launch || command -v gtk4-launch || command -v xdg-open || true"])
    const name = tool.stdout.trim()
    if (!name) return "No launcher on this machine (gtk-launch, gtk4-launch and xdg-open are all missing)."
    await run(name, [value], { timeout: 30_000 })
    return `started: ${value}`
  } catch (cause) {
    return `The app could not be started: ${cause instanceof Error ? cause.message : String(cause)}`
  }
}

/** Press a point on the screen, or press the control whose label matches. */
export async function click(input: { x?: number; y?: number; label?: string }): Promise<string> {
  const point = input.label ? await pointOf(input.label) : { x: input.x, y: input.y }
  if (point.x === undefined || point.y === undefined)
    return `No control labelled "${input.label}" is on the screen right now.`
  const x = Math.round(point.x)
  const y = Math.round(point.y)
  try {
    if (process.platform === "win32") {
      const body = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class M {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint d, int e);
}
"@
[void][M]::SetCursorPos(${x}, ${y})
Start-Sleep -Milliseconds 120
[M]::mouse_event(0x0002, 0, 0, 0, 0)
Start-Sleep -Milliseconds 60
[M]::mouse_event(0x0004, 0, 0, 0, 0)
"clicked ${x},${y}"
`
      return (await run("powershell", ["-NoProfile", "-EncodedCommand", script(body)], { timeout: 20_000 })).stdout.trim()
    }
    if (process.platform === "darwin") {
      const body = `tell application "System Events" to click at {${x}, ${y}}`
      await run("osascript", ["-e", body], { timeout: 20_000 })
      return `clicked ${x},${y}`
    }
    await run("xdotool", ["mousemove", "--sync", String(x), String(y), "click", "1"], { timeout: 20_000 })
    return `clicked ${x},${y}`
  } catch (cause) {
    return `The click did not happen: ${cause instanceof Error ? cause.message : String(cause)}`
  }
}

/** Type into whatever holds the keyboard focus. */
export async function typeText(text: string): Promise<string> {
  if (!text) return "Nothing to type."
  try {
    if (process.platform === "win32") {
      const body = `
Add-Type -AssemblyName System.Windows.Forms
$text = ${JSON.stringify(text)}
[System.Windows.Forms.SendKeys]::SendWait($text.Replace("+", "{+}").Replace("^", "{^}").Replace("%", "{%}").Replace("~", "{~}").Replace("(", "{(}").Replace(")", "{)}").Replace("{", "{{}").Replace("}", "{}}"))
"typed"
`
      await run("powershell", ["-NoProfile", "-EncodedCommand", script(body)], { timeout: 30_000 })
      return "typed"
    }
    if (process.platform === "darwin") {
      const body = `
const se = Application("System Events")
se.keystroke(${JSON.stringify(text)})
"typed"
`
      await run("osascript", ["-l", "JavaScript", "-e", body], { timeout: 30_000 })
      return "typed"
    }
    await run("xdotool", ["type", "--clearmodifiers", "--delay", "20", text], { timeout: 60_000 })
    return "typed"
  } catch (cause) {
    return `The text was not typed: ${cause instanceof Error ? cause.message : String(cause)}`
  }
}

/** Press a key or chord, written the way a person writes it: `ctrl+s`, `cmd+tab`, `enter`. */
export async function pressKey(keys: string): Promise<string> {
  const chord = keys.trim().toLowerCase()
  if (!chord) return "No key given."
  try {
    if (process.platform === "win32") {
      const map: Record<string, string> = { ctrl: "^", control: "^", alt: "^%", shift: "+", win: "^+", enter: "{ENTER}", tab: "{TAB}", esc: "{ESC}", escape: "{ESC}", up: "{UP}", down: "{DOWN}", left: "{LEFT}", right: "{RIGHT}", space: " ", backspace: "{BACKSPACE}", delete: "{DELETE}" }
      const parts = chord.split("+")
      const modifier = parts.slice(0, -1).map((key) => map[key] ?? "").join("")
      const last = parts.at(-1) ?? ""
      const key = map[last] ?? last.replace(/^f(\d+)$/, (_, n) => `{F${n}}`).toUpperCase()
      const body = `
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.SendKeys]::SendWait(${JSON.stringify(modifier + key)})
"pressed ${chord}"
`
      return (await run("powershell", ["-NoProfile", "-EncodedCommand", script(body)], { timeout: 20_000 })).stdout.trim()
    }
    if (process.platform === "darwin") {
      const parts = chord.split("+")
      const map: Record<string, string> = { cmd: "command down", command: "command down", ctrl: "control down", control: "control down", alt: "option down", opt: "option down", shift: "shift down" }
      const modifiers = parts.slice(0, -1).map((key) => map[key]).filter(Boolean)
      const key = parts.at(-1) ?? ""
      const named: Record<string, string> = { enter: "return", return: "return", tab: "tab", esc: "escape", escape: "escape", space: "space", backspace: "delete", delete: "delete", up: "arrow up", down: "arrow down", left: "arrow left", right: "arrow right" }
      const body = `
const se = Application("System Events")
se.keystroke(${JSON.stringify(named[key] ?? key)}${modifiers.length ? `, { using: ${JSON.stringify(modifiers)} }` : ""})
"pressed ${chord}"
`
      return (await run("osascript", ["-l", "JavaScript", "-e", body], { timeout: 20_000 })).stdout.trim()
    }
    const named: Record<string, string> = { enter: "Return", return: "Return", esc: "Escape", escape: "Escape", space: "space", tab: "Tab", backspace: "BackSpace", delete: "Delete", up: "Up", down: "Down", left: "Left", right: "Right" }
    const parts = chord.split("+")
    const key = named[parts.at(-1) ?? ""] ?? (parts.at(-1) ?? "")
    await run("xdotool", ["key", [...parts.slice(0, -1), key].join("+")], { timeout: 20_000 })
    return `pressed ${chord}`
  } catch (cause) {
    return `The key was not pressed: ${cause instanceof Error ? cause.message : String(cause)}`
  }
}

/** The centre of the first control whose label matches, case-insensitively. */
async function pointOf(label: string): Promise<{ x?: number; y?: number }> {
  const wanted = label.trim().toLowerCase()
  const found = await elements()
  const exact = found.elements.find((element) => element.label.trim().toLowerCase() === wanted)
  if (exact) return { x: exact.x, y: exact.y }
  const partial = found.elements.find((element) => element.label.toLowerCase().includes(wanted))
  return partial ? { x: partial.x, y: partial.y } : {}
}
