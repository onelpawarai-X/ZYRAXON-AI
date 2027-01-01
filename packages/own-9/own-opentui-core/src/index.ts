// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * `@zyraxon-ai/own-opentui-core` — a self-owned terminal UI core.
 *
 * Layers:
 * - `style`      colours, attributes and SGR encoding
 * - `buffer`     cell grid with wide chars, damage tracking and ANSI frames
 * - `layout`     flexbox-inspired layout for terminal cells
 * - `renderable` retained renderable tree (`Renderable`, `TextRenderable`, …)
 * - `input`      key / mouse / paste parsing
 * - `renderer`   frame loop, focus management, hit testing, metrics
 * - `terminal`   capability detection and control sequences
 */
export {
  Attribute,
  ansi,
  ansi256,
  colorToSgr,
  colorsEqual,
  createStyle,
  DEFAULT_COLOR,
  DEFAULT_STYLE,
  hex,
  mergeStyle,
  rgb,
  rgbToAnsi16,
  rgbToAnsi256,
  styleToSgr,
  stylesEqual,
  withAttributes,
} from './style.ts'
export type { Attributes, ColorInput, SgrOptions, Style } from './style.ts'

export { bufferFromLines, CellBuffer } from './buffer.ts'
export type { Cell, DiffOptions, FrameStats } from './buffer.ts'

export { edges, flatten, hitTest, layout, measure } from './layout.ts'
export type { Align, Direction, Edges, EdgeInput, Justify, LayoutNode, LayoutOptions, LayoutProps, LayoutResult, Rect, Size } from './layout.ts'

export { BoxRenderable, ListRenderable, Renderable, TextRenderable } from './renderable.ts'
export type { BoxOptions, EventHandler, RenderableEvent, RenderableOptions, TextOptions } from './renderable.ts'

export { disableTerminalModes, enableTerminalModes, InputParser, parseInput } from './input.ts'
export type { FocusEvent, InputEvent, KeyEvent, MouseEvent, ParseOptions, PasteEvent } from './input.ts'

export { createRenderer, MemoryStream, Renderer } from './renderer.ts'
export type { OutputStream, RendererOptions, RenderMetrics } from './renderer.ts'

export { control, detectTerminal } from './terminal.ts'
export type { ColorLevel, DetectOptions, TerminalInfo } from './terminal.ts'
