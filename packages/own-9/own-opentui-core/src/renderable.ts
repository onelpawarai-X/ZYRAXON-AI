// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Renderables: the retained-mode tree drawn into a `CellBuffer`.
 *
 * Every renderable knows how to measure itself (layout props), paint itself and
 * dispatch pointer/focus events. The tree is intentionally tiny but complete
 * enough to build real TUIs.
 */
import type { CellBuffer } from './buffer.ts'
import { layout, type LayoutNode, type LayoutProps, type LayoutResult } from './layout.ts'
import { createStyle, DEFAULT_STYLE, type Style } from './style.ts'
import { stringWidth, wrapByWidth } from '@zyraxon-ai/own-string-width'

export interface RenderableOptions {
  id?: string
  layout?: LayoutProps
  style?: Partial<Style>
  /** Draw a border around the renderable. */
  border?: 'none' | 'single' | 'double' | 'rounded' | 'heavy'
  /** Clip children to this renderable's rect (default `true`). */
  clip?: boolean
  focusable?: boolean
  visible?: boolean
  opacity?: number
}

const BORDERS: Record<string, { tl: string; tr: string; bl: string; br: string; h: string; v: string }> = {
  none: { tl: ' ', tr: ' ', bl: ' ', br: ' ', h: ' ', v: ' ' },
  single: { tl: '┌', tr: '┐', bl: '└', br: '┘', h: '─', v: '│' },
  double: { tl: '╔', tr: '╗', bl: '╚', br: '╝', h: '═', v: '║' },
  rounded: { tl: '╭', tr: '╮', bl: '╰', br: '╯', h: '─', v: '│' },
  heavy: { tl: '┏', tr: '┓', bl: '┗', br: '┛', h: '━', v: '┃' },
}

export type RenderableEvent =
  | { type: 'key'; name: string; sequence: string; ctrl: boolean; shift: boolean; meta: boolean }
  | { type: 'mouse'; action: 'press' | 'release' | 'move' | 'scroll'; x: number; y: number; button: number; scroll?: number }
  | { type: 'focus' }
  | { type: 'blur' }
  | { type: 'resize'; width: number; height: number }

export type EventHandler = (event: RenderableEvent) => void | boolean

let nextId = 1

export class Renderable {
  readonly id: string
  layoutProps: LayoutProps
  style: Style
  border: NonNullable<RenderableOptions['border']>
  clip: boolean
  focusable: boolean
  visible: boolean
  opacity: number
  parent: Renderable | undefined
  children: Renderable[] = []
  /** Absolute rect from the last layout pass. */
  rect = { x: 0, y: 0, width: 0, height: 0 }
  private handlers = new Map<string, EventHandler[]>()

  constructor(options: RenderableOptions = {}) {
    this.id = options.id ?? `renderable-${nextId++}`
    this.layoutProps = options.layout ?? {}
    this.style = createStyle(options.style)
    this.border = options.border ?? 'none'
    this.clip = options.clip ?? true
    this.focusable = options.focusable ?? false
    this.visible = options.visible ?? true
    this.opacity = options.opacity ?? 1
  }

  add(child: Renderable): this {
    child.parent = this
    this.children.push(child)
    return this
  }

  remove(child: Renderable): this {
    const index = this.children.indexOf(child)
    if (index >= 0) {
      this.children.splice(index, 1)
      child.parent = undefined
    }
    return this
  }

  on(type: RenderableEvent['type'], handler: EventHandler): () => void {
    const list = this.handlers.get(type) ?? []
    list.push(handler)
    this.handlers.set(type, list)
    return () => {
      const current = this.handlers.get(type) ?? []
      const index = current.indexOf(handler)
      if (index >= 0) current.splice(index, 1)
    }
  }

  emit(event: RenderableEvent): boolean {
    const handlers = this.handlers.get(event.type) ?? []
    let handled = false
    for (const handler of handlers) {
      if (handler(event) === true) handled = true
    }
    return handled
  }

  /** Bubble an event up the tree until a handler returns `true`. */
  bubble(event: RenderableEvent): boolean {
    let node: Renderable | undefined = this
    while (node) {
      if (node.emit(event)) return true
      node = node.parent
    }
    return false
  }

  toLayoutNode(): LayoutNode {
    return { props: this.layoutProps, children: this.children.map((child) => child.toLayoutNode()) }
  }

  /** Apply the layout result produced for this renderable. */
  applyLayout(result: LayoutResult): void {
    this.rect = result.rect
    this.children.forEach((child, index) => {
      const childResult = result.children[index]
      if (childResult) child.applyLayout(childResult)
    })
  }

  contentRect(): { x: number; y: number; width: number; height: number } {
    const inset = this.border === 'none' ? 0 : 1
    return {
      x: this.rect.x + inset,
      y: this.rect.y + inset,
      width: Math.max(0, this.rect.width - inset * 2),
      height: Math.max(0, this.rect.height - inset * 2),
    }
  }

  render(buffer: CellBuffer): void {
    if (!this.visible) return
    const { x, y, width, height } = this.rect
    if (width <= 0 || height <= 0) return
    if (this.style.bg.type !== 'default' || this.style.fg.type !== 'default' || this.style.attributes !== 0) {
      buffer.fillRect(x, y, width, height, ' ', this.style)
    }
    this.drawBorder(buffer)
    this.paint(buffer)
    for (const child of this.children) child.render(buffer)
  }

  protected drawBorder(buffer: CellBuffer): void {
    if (this.border === 'none') return
    const chars = BORDERS[this.border] ?? BORDERS.single!
    const { x, y, width, height } = this.rect
    if (width < 2 || height < 2) return
    for (let column = 1; column < width - 1; column++) {
      buffer.setCell(x + column, y, chars.h, this.style)
      buffer.setCell(x + column, y + height - 1, chars.h, this.style)
    }
    for (let row = 1; row < height - 1; row++) {
      buffer.setCell(x, y + row, chars.v, this.style)
      buffer.setCell(x + width - 1, y + row, chars.v, this.style)
    }
    buffer.setCell(x, y, chars.tl, this.style)
    buffer.setCell(x + width - 1, y, chars.tr, this.style)
    buffer.setCell(x, y + height - 1, chars.bl, this.style)
    buffer.setCell(x + width - 1, y + height - 1, chars.br, this.style)
  }

  /** Override to paint content. Runs after the background and border. */
  protected paint(_buffer: CellBuffer): void {}
}

export interface TextOptions extends RenderableOptions {
  text?: string
  wrap?: boolean
  align?: 'left' | 'center' | 'right'
  /** Truncate with an ellipsis when the text does not fit. */
  truncate?: boolean
}

export class TextRenderable extends Renderable {
  text: string
  wrap: boolean
  align: 'left' | 'center' | 'right'
  truncateText: boolean

  constructor(options: TextOptions = {}) {
    super(options)
    this.text = options.text ?? ''
    this.wrap = options.wrap ?? true
    this.align = options.align ?? 'left'
    this.truncateText = options.truncate ?? false
  }

  setText(text: string): this {
    this.text = text
    return this
  }

  protected override paint(buffer: CellBuffer): void {
    const content = this.contentRect()
    if (content.width <= 0 || content.height <= 0) return
    const lines = this.wrap ? wrapByWidth(this.text, content.width) : this.text.split('\n')
    const maxLines = Math.min(lines.length, content.height)
    for (let index = 0; index < maxLines; index++) {
      let line = lines[index]!
      const lineWidth = stringWidth(line)
      if (lineWidth > content.width) {
        line = this.truncateText ? `${slice(line, content.width - 1)}…` : slice(line, content.width)
      }
      const width = stringWidth(line)
      const offset =
        this.align === 'center'
          ? Math.max(0, Math.floor((content.width - width) / 2))
          : this.align === 'right'
            ? Math.max(0, content.width - width)
            : 0
      buffer.drawText(content.x + offset, content.y + index, line, this.style, content.width - offset)
    }
  }
}

function slice(text: string, width: number): string {
  let output = ''
  let used = 0
  for (const char of Array.from(text)) {
    const charWidth = stringWidth(char)
    if (used + charWidth > width) break
    output += char
    used += charWidth
  }
  return output
}

export interface BoxOptions extends RenderableOptions {
  fill?: string
}

export class BoxRenderable extends Renderable {
  fill: string

  constructor(options: BoxOptions = {}) {
    super(options)
    this.fill = options.fill ?? ' '
  }

  protected override paint(buffer: CellBuffer): void {
    if (this.fill === ' ') return
    const content = this.contentRect()
    buffer.fillRect(content.x, content.y, content.width, content.height, this.fill, this.style)
  }
}

/** A vertical stack of lines, useful for logs and lists. */
export class ListRenderable extends Renderable {
  items: string[]
  selected: number

  constructor(options: RenderableOptions & { items?: string[]; selected?: number } = {}) {
    super(options)
    this.items = options.items ?? []
    this.selected = options.selected ?? -1
  }

  protected override paint(buffer: CellBuffer): void {
    const content = this.contentRect()
    this.items.slice(0, content.height).forEach((item, index) => {
      const style = index === this.selected ? { ...this.style, attributes: this.style.attributes | 1 } : this.style
      buffer.drawText(content.x, content.y + index, item, style, content.width)
    })
  }
}

export { layout, DEFAULT_STYLE }
export type { LayoutProps, LayoutResult }
