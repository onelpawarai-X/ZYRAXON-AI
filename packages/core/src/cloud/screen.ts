// Copyright (c) 2026 onelpawarai. All rights reserved.

export * as CloudScreen from "./screen"

import { execFile } from "node:child_process"
import { promises as fs } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { promisify } from "node:util"
import * as Contract from "./contract.js"
import * as Ui from "./ui.js"

const run = promisify(execFile)

/**
 * What the person is looking at, as text.
 *
 * The cloud model cannot receive images, so the desktop reads the screen and
 * sends the text instead. Capture uses the platform's own tool and recognition
 * uses whichever OCR engine the machine actually has; when none is installed
 * the window title alone is sent rather than a made-up description.
 */
export async function context(): Promise<string> {
  const window = await activeWindow()
  // The accessibility tree first: its labels come from the app itself, so they
  // are exact, already in the person's language, and each one carries the point
  // that presses it. OCR is layered on top only for words inside a picture,
  // which the tree cannot see, and it is marked apart because those words have
  // no press point behind them.
  const found = await Ui.elements()
  const tree = Ui.format(found)
  const file = await capture()
  const ocr = file ? await recognize(file) : ""
  if (file) await fs.unlink(file).catch(() => undefined)
  const body = [tree, ocr ? `text inside pictures (OCR, no press point):\n${ocr}` : ""].filter(Boolean).join("\n")
  return Contract.screenContext({ app: window.app, window: window.title || found.window, text: body })
}

async function activeWindow(): Promise<{ app?: string; title?: string }> {
  try {
    if (process.platform === "darwin") {
      const { stdout } = await run("osascript", [
        "-e",
        'tell application "System Events" to set frontApp to name of first application process whose frontmost is true\nset frontTitle to ""\ntell application "System Events" to tell process frontApp to try\nset frontTitle to name of front window\nend try\nreturn frontApp & "" & frontTitle',
      ])
      const [app, title] = stdout.trim().split("")
      return { app, title }
    }
    if (process.platform === "win32") {
      const script = `Add-Type @"
using System;
using System.Runtime.InteropServices;
public class Fg {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, System.Text.StringBuilder s, int n);
}
"@
$h = [Fg]::GetForegroundWindow()
$sb = New-Object System.Text.StringBuilder 512
[void][Fg]::GetWindowText($h, $sb, 512)
$sb.ToString()`
      const { stdout } = await run("powershell", ["-NoProfile", "-Command", script])
      return { title: stdout.trim() }
    }
    const { stdout } = await run("xdotool", ["getactivewindow", "getwindowname"])
    return { title: stdout.trim() }
  } catch {
    return {}
  }
}

async function capture(): Promise<string | undefined> {
  const file = join(tmpdir(), `zyraxon-screen-${Date.now()}.png`)
  try {
    if (process.platform === "darwin") await run("screencapture", ["-x", file])
    else if (process.platform === "win32")
      await run("powershell", [
        "-NoProfile",
        "-Command",
        `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $bmp=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $bmp.Save('${file.replace(/\\/g, "\\\\")}'); $g.Dispose(); $bmp.Dispose()`,
      ])
    else {
      const tool = await run("sh", ["-c", "command -v grim || command -v scrot || command -v import || true"])
      const name = tool.stdout.trim()
      if (!name) return undefined
      if (name.endsWith("grim")) await run(name, [file])
      else if (name.endsWith("scrot")) await run(name, ["-o", file])
      else await run(name, ["-window", "root", file])
    }
    await fs.access(file)
    return file
  } catch {
    return undefined
  }
}

/**
 * Read the screenshot into lines that carry their own coordinates.
 *
 * Tesseract's TSV mode gives each word a box, so a line can be reassembled with
 * the centre point that belongs to it. That centre is what makes the digest
 * usable: the same numbers that name a button also press it, which is the trick
 * the phone agent uses with its accessibility tree. Words read out of a picture
 * arrive as lines with no box behind them, and are marked apart.
 */
async function recognize(file: string): Promise<string> {
  try {
    const engine = process.platform === "win32" ? "tesseract.exe" : "tesseract"
    const { stdout } = await run(engine, [file, "stdout", "-l", "eng", "--psm", "6", "tsv"], {
      maxBuffer: 16 * 1024 * 1024,
      timeout: 30_000,
    })
    return digest(stdout)
  } catch {
    return ""
  }
}

const MAX_LINES = 60
const MAX_CHARS = 1800

/** Group tesseract's word boxes into lines, each with the centre of its own box. */
function digest(tsv: string): string {
  const boxed = new Map<string, { words: string[]; left: number; top: number; right: number; bottom: number }>()
  for (const row of tsv.split("\n").slice(1)) {
    const cols = row.split("\t")
    if (cols.length < 12 || cols[0] !== "5") continue
    const word = cols.slice(11).join("\t").trim()
    if (!word) continue
    const key = `${cols[1]}:${cols[2]}:${cols[3]}:${cols[4]}`
    const left = Number(cols[6])
    const top = Number(cols[7])
    const right = left + Number(cols[8])
    const bottom = top + Number(cols[9])
    if (![left, top, right, bottom].every(Number.isFinite)) continue
    const line = boxed.get(key)
    if (!line) {
      boxed.set(key, { words: [word], left, top, right, bottom })
      continue
    }
    line.words.push(word)
    line.left = Math.min(line.left, left)
    line.top = Math.min(line.top, top)
    line.right = Math.max(line.right, right)
    line.bottom = Math.max(line.bottom, bottom)
  }

  const seen = new Set<string>()
  const out: string[] = []
  for (const line of boxed.values()) {
    if (out.length >= MAX_LINES) break
    const text = line.words.join(" ").trim()
    // A label repeats all over a list; one entry per distinct label keeps the
    // digest readable and stops a long list eating the whole budget.
    if (!text || !seen.add(text.toLowerCase())) continue
    out.push(`- "${text}" @(${Math.round((line.left + line.right) / 2)},${Math.round((line.top + line.bottom) / 2)})`)
  }
  if (out.length >= MAX_LINES) out.push("- … (more is on the screen)")

  const text = out.join("\n")
  return text.length > MAX_CHARS ? `${text.slice(0, MAX_CHARS).split("\n").slice(0, -1).join("\n")}\n…` : text
}
