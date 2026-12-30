// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * A small flexbox-inspired layout engine for terminal cells.
 *
 * Supported: row/column direction, gap, padding, margin, explicit and percentage
 * sizes, `grow`/`shrink` distribution, min/max constraints, alignment and
 * justify-content. No external dependencies and fully deterministic.
 */

export type Direction = 'row' | 'column'
export type Align = 'start' | 'center' | 'end' | 'stretch'
export type Justify = 'start' | 'center' | 'end' | 'space-between' | 'space-around'

export interface Edges {
  top: number
  right: number
  bottom: number
  left: number
}

export type EdgeInput = number | Partial<Edges>

export interface Size {
  width: number
  height: number
}

export interface LayoutProps {
  direction?: Direction
  width?: number | `${number}%` | 'auto'
  height?: number | `${number}%` | 'auto'
  minWidth?: number
  maxWidth?: number
  minHeight?: number
  maxHeight?: number
  padding?: EdgeInput
  margin?: EdgeInput
  gap?: number
  grow?: number
  shrink?: number
  align?: Align
  justify?: Justify
}

export interface LayoutNode {
  props: LayoutProps
  children: LayoutNode[]
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface LayoutResult {
  node: LayoutNode
  rect: Rect
  /** Inner content box (after padding). */
  content: Rect
  children: LayoutResult[]
}

export function edges(input: EdgeInput | undefined): Edges {
  if (input === undefined) return { top: 0, right: 0, bottom: 0, left: 0 }
  if (typeof input === 'number') return { top: input, right: input, bottom: input, left: input }
  return {
    top: input.top ?? 0,
    right: input.right ?? 0,
    bottom: input.bottom ?? 0,
    left: input.left ?? 0,
  }
}

function resolveSize(value: LayoutProps['width'], basis: number, auto: number): number {
  if (value === undefined || value === 'auto') return auto
  if (typeof value === 'number') return value
  const percent = Number.parseFloat(value)
  if (Number.isNaN(percent)) return auto
  return Math.floor((basis * percent) / 100)
}

function clampSize(value: number, min?: number, max?: number): number {
  let result = Math.max(0, Math.floor(value))
  if (min !== undefined) result = Math.max(min, result)
  if (max !== undefined) result = Math.min(max, result)
  return result
}

/** Intrinsic size of a node when nothing constrains it. */
export function measure(node: LayoutNode, available?: Size): Size {
  const props = node.props
  const padding = edges(props.padding)
  const horizontalPadding = padding.left + padding.right
  const verticalPadding = padding.top + padding.bottom
  const direction = props.direction ?? 'column'
  const gap = props.gap ?? 0

  const children = node.children.map((child) => measure(child, available))
  const contentWidth =
    direction === 'row'
      ? children.reduce((sum, size) => sum + size.width, 0) + gap * Math.max(0, children.length - 1)
      : Math.max(0, ...children.map((size) => size.width))
  const contentHeight =
    direction === 'row'
      ? Math.max(0, ...children.map((size) => size.height))
      : children.reduce((sum, size) => sum + size.height, 0) + gap * Math.max(0, children.length - 1)

  const basisWidth = available?.width ?? contentWidth + horizontalPadding
  const basisHeight = available?.height ?? contentHeight + verticalPadding

  return {
    width: clampSize(
      resolveSize(props.width, basisWidth, contentWidth + horizontalPadding),
      props.minWidth,
      props.maxWidth,
    ),
    height: clampSize(
      resolveSize(props.height, basisHeight, contentHeight + verticalPadding),
      props.minHeight,
      props.maxHeight,
    ),
  }
}

export interface LayoutOptions {
  x?: number
  y?: number
  width: number
  height: number
  /** Treat `width`/`height` as authoritative instead of re-resolving node props. */
  exact?: boolean
}

/**
 * Resolve a layout tree into absolute rectangles. Children are placed inside the
 * parent's content box honouring direction, gap, alignment and justify.
 */
export function layout(node: LayoutNode, options: LayoutOptions): LayoutResult {
  const x = options.x ?? 0
  const y = options.y ?? 0
  const width = options.exact
    ? clampSize(options.width, node.props.minWidth, node.props.maxWidth)
    : clampSize(resolveSize(node.props.width, options.width, options.width), node.props.minWidth, node.props.maxWidth)
  const height = options.exact
    ? clampSize(options.height, node.props.minHeight, node.props.maxHeight)
    : clampSize(
        resolveSize(node.props.height, options.height, options.height),
        node.props.minHeight,
        node.props.maxHeight,
      )
  const padding = edges(node.props.padding)
  const content: Rect = {
    x: x + padding.left,
    y: y + padding.top,
    width: Math.max(0, width - padding.left - padding.right),
    height: Math.max(0, height - padding.top - padding.bottom),
  }

  const direction = node.props.direction ?? 'column'
  const gap = node.props.gap ?? 0
  const children: LayoutResult[] = []
  if (node.children.length > 0) {
    const mainBasis = direction === 'row' ? content.width : content.height
    const crossBasis = direction === 'row' ? content.height : content.width
    const sizes = node.children.map((child) => {
      const childPadding = edges(child.props.padding)
      const margin = edges(child.props.margin)
      const intrinsic = measure(child, { width: content.width, height: content.height })
      const explicitMain =
        direction === 'row'
          ? resolveSize(child.props.width, content.width, intrinsic.width)
          : resolveSize(child.props.height, content.height, intrinsic.height)
      return {
        main: explicitMain + (direction === 'row' ? margin.left + margin.right : margin.top + margin.bottom),
        cross:
          (direction === 'row'
            ? resolveSize(child.props.height, content.height, intrinsic.height)
            : resolveSize(child.props.width, content.width, intrinsic.width)) +
          (direction === 'row' ? margin.top + margin.bottom : margin.left + margin.right),
        child,
        margin,
        childPadding,
      }
    })

    const totalGap = gap * Math.max(0, sizes.length - 1)
    const used = sizes.reduce((sum, size) => sum + size.main, 0) + totalGap
    let free = mainBasis - used

    if (free > 0) {
      const growTotal = sizes.reduce((sum, size) => sum + (size.child.props.grow ?? 0), 0)
      if (growTotal > 0) {
        for (const size of sizes) {
          const grow = size.child.props.grow ?? 0
          if (grow > 0) size.main += Math.floor((free * grow) / growTotal)
        }
        free = 0
      }
    } else if (free < 0) {
      const shrinkTotal = sizes.reduce((sum, size) => sum + (size.child.props.shrink ?? 1), 0)
      if (shrinkTotal > 0) {
        for (const size of sizes) {
          const shrink = size.child.props.shrink ?? 1
          size.main = Math.max(0, size.main - Math.floor((-free * shrink) / shrinkTotal))
        }
        free = mainBasis - (sizes.reduce((sum, size) => sum + size.main, 0) + totalGap)
      }
    }

    const justify = node.props.justify ?? 'start'
    let offset = 0
    let extraGap = 0
    if (free > 0) {
      if (justify === 'center') offset = Math.floor(free / 2)
      else if (justify === 'end') offset = free
      else if (justify === 'space-between' && sizes.length > 1) extraGap = Math.floor(free / (sizes.length - 1))
      else if (justify === 'space-around') {
        const unit = Math.floor(free / sizes.length)
        offset = Math.floor(unit / 2)
        extraGap = unit
      }
    }

    let cursor = 0
    for (const size of sizes) {
      const align = size.child.props.align ?? node.props.align ?? 'stretch'
      let crossOffset = 0
      let crossSize = size.cross - (direction === 'row' ? size.margin.top + size.margin.bottom : size.margin.left + size.margin.right)
      if (align === 'center') crossOffset = Math.floor((crossBasis - size.cross) / 2)
      else if (align === 'end') crossOffset = crossBasis - size.cross
      if (align !== 'stretch') crossSize = Math.min(crossSize, crossBasis)

      const mainOffset = cursor + offset
      const childX =
        direction === 'row'
          ? content.x + mainOffset + size.margin.left
          : content.x + crossOffset + size.margin.left
      const childY =
        direction === 'row'
          ? content.y + crossOffset + size.margin.top
          : content.y + mainOffset + size.margin.top
      const childWidth =
        direction === 'row' ? Math.max(0, size.main - size.margin.left - size.margin.right) : Math.max(0, crossSize)
      const childHeight =
        direction === 'row' ? Math.max(0, crossSize) : Math.max(0, size.main - size.margin.top - size.margin.bottom)

      children.push(layout(size.child, { x: childX, y: childY, width: childWidth, height: childHeight, exact: true }))
      cursor += size.main + gap + extraGap
    }
  }

  return { node, rect: { x, y, width, height }, content, children }
}

/** Look up the deepest result whose rect contains the point. */
export function hitTest(result: LayoutResult, x: number, y: number): LayoutResult | undefined {
  if (x < result.rect.x || y < result.rect.y || x >= result.rect.x + result.rect.width || y >= result.rect.y + result.rect.height) {
    return undefined
  }
  for (const child of result.children) {
    const hit = hitTest(child, x, y)
    if (hit) return hit
  }
  return result
}

export function flatten(result: LayoutResult): LayoutResult[] {
  return [result, ...result.children.flatMap((child) => flatten(child))]
}
