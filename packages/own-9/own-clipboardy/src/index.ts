// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Clipboard access.
 *
 * Backends are tried in order for the current platform; every command is invoked
 * through an injectable `Exec` so the logic is testable without a clipboard.
 * When no native tool is available, `write` falls back to the OSC 52 terminal
 * escape sequence, which works over SSH and inside containers.
 */

export type Exec = (
  command: string,
  args: string[],
  options?: { input?: string; encoding?: 'utf8' },
) => Promise<string>

export interface ClipboardOptions {
  exec?: Exec
  /** Write to stdout with OSC 52 when no native tool works (default `true`). */
  oscFallback?: boolean
  stdout?: { write(chunk: string): unknown }
  platform?: NodeJS.Platform
  /** Environment used to detect Wayland/X11 sessions. */
  env?: Record<string, string | undefined>
}

export interface Backend {
  name: string
  read: [string, string[]]
  write: [string, string[]]
}

const MAC_BACKENDS: Backend[] = [{ name: 'pbcopy', read: ['pbpaste', []], write: ['pbcopy', []] }]

const LINUX_BACKENDS: Backend[] = [
  { name: 'wl', read: ['wl-paste', ['--no-newline']], write: ['wl-copy', []] },
  { name: 'xclip', read: ['xclip', ['-selection', 'clipboard', '-o']], write: ['xclip', ['-selection', 'clipboard']] },
  { name: 'xsel', read: ['xsel', ['--clipboard', '--output']], write: ['xsel', ['--clipboard', '--input']] },
]

const WINDOWS_BACKENDS: Backend[] = [
  {
    name: 'powershell',
    read: ['powershell', ['-NoProfile', '-Command', 'Get-Clipboard']],
    write: ['powershell', ['-NoProfile', '-Command', '$input | Set-Clipboard']],
  },
  { name: 'clip', read: ['powershell', ['-NoProfile', '-Command', 'Get-Clipboard']], write: ['clip', []] },
]

/** Base64 payload for OSC 52 (terminals cap it around 100k). */
export function osc52(text: string, target = 'c'): string {
  const encoded = Buffer.from(text, 'utf8').toString('base64')
  return `\u001b]52;${target};${encoded}\u0007`
}

export function backendsFor(
  platform: NodeJS.Platform = process.platform,
  env: Record<string, string | undefined> = process.env,
): Backend[] {
  if (platform === 'darwin') return MAC_BACKENDS
  if (platform === 'win32') return WINDOWS_BACKENDS
  const wayland = Boolean(env.WAYLAND_DISPLAY) || env.XDG_SESSION_TYPE === 'wayland'
  const ordered = wayland ? LINUX_BACKENDS : [LINUX_BACKENDS[1]!, LINUX_BACKENDS[2]!, LINUX_BACKENDS[0]!]
  return ordered
}

const defaultExec: Exec = async (command, args, options) => {
  const child = Bun.spawn([command, ...args], {
    stdin: options?.input === undefined ? 'ignore' : new Response(options.input),
    stdout: 'pipe',
    stderr: 'ignore',
  })
  const output = await new Response(child.stdout).text()
  const code = await child.exited
  if (code !== 0) throw new Error(`${command} exited with ${code}`)
  return output
}

export class Clipboard {
  private readonly exec: Exec
  private readonly options: ClipboardOptions
  private detected: Backend | undefined
  private detectAttempted = false
  readonly metrics = { reads: 0, writes: 0, fallbacks: 0, failures: 0 }

  constructor(options: ClipboardOptions = {}) {
    this.options = options
    this.exec = options.exec ?? defaultExec
  }

  get platform(): NodeJS.Platform {
    return this.options.platform ?? process.platform
  }

  private candidates(): Backend[] {
    return backendsFor(this.platform, this.options.env ?? process.env)
  }

  /** Whether a native clipboard backend responds. */
  async isSupported(): Promise<boolean> {
    return (await this.detect()) !== undefined
  }

  private async detect(): Promise<Backend | undefined> {
    if (this.detectAttempted) return this.detected
    this.detectAttempted = true
    for (const backend of this.candidates()) {
      try {
        await this.exec(backend.read[0], backend.read[1])
        this.detected = backend
        return backend
      } catch {
        this.metrics.failures++
      }
    }
    return undefined
  }

  async read(): Promise<string> {
    const backend = await this.detect()
    if (!backend) throw new Error('clipboard: no backend available')
    const output = await this.exec(backend.read[0], backend.read[1])
    this.metrics.reads++
    return output
  }

  async write(text: string): Promise<void> {
    const backend = await this.detect()
    if (backend) {
      await this.exec(backend.write[0], backend.write[1], { input: text })
      this.metrics.writes++
      return
    }
    if (this.options.oscFallback ?? true) {
      const stdout = this.options.stdout ?? process.stdout
      stdout.write(osc52(text))
      this.metrics.fallbacks++
      return
    }
    throw new Error('clipboard: no backend available')
  }

  /** Write via OSC 52 regardless of backend availability. */
  writeOsc52(text: string, stdout: { write(chunk: string): unknown } = process.stdout): void {
    stdout.write(osc52(text))
  }
}

export function createClipboard(options: ClipboardOptions = {}): Clipboard {
  return new Clipboard(options)
}

/** Convenience helpers mirroring the `clipboardy` API. */
const shared = new Clipboard()

export async function read(): Promise<string> {
  return shared.read()
}

export async function write(text: string): Promise<void> {
  return shared.write(text)
}

export const clipboard = shared
