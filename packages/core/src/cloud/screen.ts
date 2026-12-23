// Copyright (c) 2026 onelpawarai. All rights reserved.

export * as CloudScreen from "./screen"

import { execFile } from "node:child_process"
import { promises as fs } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { promisify } from "node:util"
import * as Contract from "./contract.js"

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
  const file = await capture()
  if (!file) return Contract.screenContext({ app: window.app, window: window.title })
  const text = await recognize(file)
  await fs.unlink(file).catch(() => undefined)
  return Contract.screenContext({ app: window.app, window: window.title, text })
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

async function recognize(file: string): Promise<string> {
  try {
    const engine = process.platform === "win32" ? "tesseract.exe" : "tesseract"
    const { stdout } = await run(engine, [file, "stdout", "-l", "eng", "--psm", "6"], {
      maxBuffer: 8 * 1024 * 1024,
    })
    return stdout.trim()
  } catch {
    return ""
  }
}
