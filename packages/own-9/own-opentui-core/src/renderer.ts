// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Renderer: owns the renderable tree, the back/front buffers and the frame loop.
 *
 * Rendering is diff based — only rows that changed since the previous frame are
 * written — and instrumented with frame metrics so callers can watch throughput.
 */
import { CellBuffer, type FrameStats } from './buffer.ts'
import { layout } from './layout.ts'
import { InputParser, type InputEvent, type ParseOptions } from './input.ts'
import { Renderable, type RenderableEvent } from './renderable.ts'
import { control, detectTerminal, type TerminalInfo } from './terminal.ts'
import type { ColorLevel } from './terminal.ts'

export interface OutputStream {
  write(chunk: string): unknown
}

export interface RendererOptions {
  width?: number
  height?: number
  /** Target frames per second for the automatic loop (default `30`). */
  fps?: number
  altScreen?: boolean
  mouse?: boolean
  focus?: boolean
  /** Colour level used when encoding frames; defaults to the detected level. */
  level?: ColorLevel
  stdout?: OutputStream
  terminal?: TerminalInfo
  root?: Renderable
}

export interface RenderMetrics {
  frames: number
  bytes: number
  /** Duration of the most recent frame in milliseconds. */
  lastFrameMs: number
  /** Rolling average frame duration. */
  averageFrameMs: number
  /** Total cells repainted across all frames. */
  changedCells: number
  /** Frames that produced no output because nothing changed. */
  skippedFrames: number
}

export class Renderer {
  readonly terminal: TerminalInfo
  root: Renderable
  width: number
  height: number
  focused: Renderable | undefined
  private readonly options: RendererOptions
  private readonly stdout: OutputStream | undefined
  private front: CellBuffer
  private back: CellBuffer
  private parser: InputParser
  private timer: ReturnType<typeof setInterval> | undefined
  private started = false
  private frameRequested = false
  private listeners: Array<(event: InputEvent) => void> = []
  readonly metrics: RenderMetrics = {
    frames: 0,
    bytes: 0,
    lastFrameMs: 0,
    averageFrameMs: 0,
    changedCells: 0,
    skippedFrames: 0,
  }

  constructor(options: RendererOptions = {}) {
    this.options = options
    this.terminal = options.terminal ?? detectTerminal({ columns: options.width, rows: options.height })
    this.width = options.width ?? this.terminal.columns
    this.height = options.height ?? this.terminal.rows
    this.stdout = options.stdout
    this.root = options.root ?? new Renderable({ layout: { width: '100%', height: '100%' } })
    this.front = new CellBuffer(this.width, this.height)
    this.back = new CellBuffer(this.width, this.height)
    this.parser = new InputParser({ mouse: options.mouse ?? true } satisfies ParseOptions)
  }

  get level(): ColorLevel {
    return this.options.level ?? this.terminal.level
  }

  get isRunning(): boolean {
    return this.started
  }

  /** Compute the layout, paint into the back buffer and return the ANSI diff. */
  render(): { output: string; stats: FrameStats } {
    const start = performance.now()
    this.root.applyLayout(layout(this.root.toLayoutNode(), { width: this.width, height: this.height }))
    this.back.clear()
    this.root.render(this.back)
    const { output, stats } = this.back.encodeFrame(this.front, { level: this.level })
    const elapsed = performance.now() - start

    this.metrics.frames++
    this.metrics.lastFrameMs = elapsed
    this.metrics.averageFrameMs =
      this.metrics.frames === 1 ? elapsed : (this.metrics.averageFrameMs * (this.metrics.frames - 1) + elapsed) / this.metrics.frames
    this.metrics.bytes += stats.bytes
    this.metrics.changedCells += stats.changedCells
    if (output === '') this.metrics.skippedFrames++

    const swap = this.front
    this.front = this.back
    this.back = swap
    this.frameRequested = false
    return { output, stats }
  }

  /** Render and write the frame to the output stream. */
  renderOnce(): FrameStats {
    const { output, stats } = this.render()
    if (output !== '') this.stdout?.write(output)
    return stats
  }

  /** Mark the tree dirty so the next tick repaints. */
  requestFrame(): void {
    this.frameRequested = true
  }

  get pendingFrame(): boolean {
    return this.frameRequested
  }

  /** Render only when a frame was requested. */
  tick(): boolean {
    if (!this.frameRequested) return false
    this.renderOnce()
    return true
  }

  start(): void {
    if (this.started) return
    this.started = true
    if (this.options.altScreen ?? true) this.stdout?.write(control.enterAltScreen + control.hideCursor)
    const interval = Math.max(1, Math.round(1000 / (this.options.fps ?? 30)))
    this.timer = setInterval(() => {
      this.renderOnce()
    }, interval)
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = undefined
    if (!this.started) return
    this.started = false
    if (this.options.altScreen ?? true) this.stdout?.write(control.showCursor + control.exitAltScreen)
  }

  resize(width: number, height: number): void {
    this.width = Math.max(1, width)
    this.height = Math.max(1, height)
    this.front = new CellBuffer(this.width, this.height)
    this.back = new CellBuffer(this.width, this.height)
    this.root.bubble({ type: 'resize', width: this.width, height: this.height })
    this.requestFrame()
  }

  /** Feed raw terminal input; returns the parsed events after dispatch. */
  handleInput(chunk: string): InputEvent[] {
    const events = this.parser.write(chunk)
    for (const event of events) {
      this.dispatch(event)
      for (const listener of this.listeners) listener(event)
    }
    return events
  }

  onInput(listener: (event: InputEvent) => void): () => void {
    this.listeners.push(listener)
    return () => {
      const index = this.listeners.indexOf(listener)
      if (index >= 0) this.listeners.splice(index, 1)
    }
  }

  private dispatch(event: InputEvent): void {
    if (event.type === 'mouse') {
      const target = this.hitTest(event.x, event.y)
      const payload: RenderableEvent = {
        type: 'mouse',
        action: event.action,
        x: event.x,
        y: event.y,
        button: event.button,
        scroll: event.scroll,
      }
      if (target) target.bubble(payload)
      return
    }
    if (event.type === 'key') {
      const payload: RenderableEvent = {
        type: 'key',
        name: event.name,
        sequence: event.sequence,
        ctrl: event.ctrl,
        shift: event.shift,
        meta: event.meta,
      }
      const target = this.focused ?? this.root
      if (!target.bubble(payload) && target !== this.root) this.root.bubble(payload)
      return
    }
    if (event.type === 'focus') {
      if (!event.focused) this.blur()
      return
    }
  }

  hitTest(x: number, y: number): Renderable | undefined {
    const walk = (node: Renderable): Renderable | undefined => {
      if (!node.visible) return undefined
      const { x: nodeX, y: nodeY, width, height } = node.rect
      if (x < nodeX || y < nodeY || x >= nodeX + width || y >= nodeY + height) return undefined
      for (const child of node.children) {
        const hit = walk(child)
        if (hit) return hit
      }
      return node
    }
    return walk(this.root)
  }

  focus(node: Renderable | undefined): void {
    if (this.focused === node) return
    this.focused?.bubble({ type: 'blur' })
    this.focused = node
    node?.bubble({ type: 'focus' })
    this.requestFrame()
  }

  blur(): void {
    this.focused?.bubble({ type: 'blur' })
    this.focused = undefined
    this.requestFrame()
  }

  /** Snapshot of the current frame as plain text rows. */
  toLines(): string[] {
    this.render()
    return this.front.toLines()
  }

  /** Full ANSI snapshot of the current frame (all rows). */
  toAnsi(): string {
    this.render()
    return this.front.encodeFrame(undefined, { level: this.level }).output
  }
}

export function createRenderer(options: RendererOptions = {}): Renderer {
  return new Renderer(options)
}

/** Collects writes in memory; handy for tests and for embedding the renderer. */
export class MemoryStream implements OutputStream {
  chunks: string[] = []

  write(chunk: string): void {
    this.chunks.push(chunk)
  }

  get output(): string {
    return this.chunks.join('')
  }

  clear(): void {
    this.chunks = []
  }
}
