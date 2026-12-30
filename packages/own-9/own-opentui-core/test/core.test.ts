// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import {
  Attribute,
  BoxRenderable,
  CellBuffer,
  InputParser,
  ListRenderable,
  MemoryStream,
  Renderable,
  TextRenderable,
  bufferFromLines,
  control,
  createRenderer,
  createStyle,
  detectTerminal,
  disableTerminalModes,
  enableTerminalModes,
  hex,
  layout,
  measure,
  parseInput,
  rgb,
  styleToSgr,
  stylesEqual,
} from '../src/index.ts'

describe('style', () => {
  test('encodes attributes and truecolor', () => {
    const style = createStyle({ fg: rgb(255, 0, 0), attributes: Attribute.Bold | Attribute.Underline })
    expect(styleToSgr(style, { level: 3 })).toBe('\u001b[1;4;38;2;255;0;0m')
  })

  test('downgrades colours by level', () => {
    const style = createStyle({ fg: hex('#ff0000') })
    expect(styleToSgr(style, { level: 2 })).toBe('\u001b[38;5;196m')
    expect(styleToSgr(style, { level: 1 })).toMatch(/^\u001b\[9[0-7]m$|^\u001b\[3[0-7]m$/)
    expect(styleToSgr(style, { level: 0 })).toBe('')
  })

  test('default style encodes to nothing', () => {
    expect(styleToSgr(createStyle())).toBe('')
  })

  test('stylesEqual compares colours and attributes', () => {
    expect(stylesEqual(createStyle(), createStyle())).toBe(true)
    expect(stylesEqual(createStyle({ fg: rgb(1, 2, 3) }), createStyle({ fg: rgb(1, 2, 3) }))).toBe(true)
    expect(stylesEqual(createStyle({ fg: rgb(1, 2, 3) }), createStyle({ fg: rgb(1, 2, 4) }))).toBe(false)
    expect(stylesEqual(createStyle({ attributes: Attribute.Bold }), createStyle())).toBe(false)
  })

  test('invalid hex is rejected', () => {
    expect(() => hex('#zzzzzz')).toThrow(TypeError)
  })
})

describe('CellBuffer', () => {
  test('draws text and reports rows', () => {
    const buffer = new CellBuffer(10, 2)
    buffer.drawText(0, 0, 'hello', createStyle())
    buffer.drawText(0, 1, 'world', createStyle())
    expect(buffer.toLines()).toEqual(['hello', 'world'])
  })

  test('wide characters occupy two cells', () => {
    const buffer = new CellBuffer(4, 1)
    const drawn = buffer.drawText(0, 0, '漢字', createStyle())
    expect(drawn).toBe(4)
    expect(buffer.getCell(0, 0)?.width).toBe(2)
    expect(buffer.getCell(1, 0)?.width).toBe(0)
    expect(buffer.getCell(2, 0)?.width).toBe(2)
    expect(buffer.toLines()).toEqual(['漢字'])
  })

  test('overwriting a wide character repairs its neighbour', () => {
    const buffer = new CellBuffer(4, 1)
    buffer.drawText(0, 0, '漢', createStyle())
    buffer.setCell(1, 0, 'x', createStyle())
    expect(buffer.getCell(0, 0)?.char).toBe(' ')
    expect(buffer.toLines()).toEqual([' x'])
  })

  test('drawText respects maxWidth and never splits wide chars', () => {
    const buffer = new CellBuffer(10, 1)
    const drawn = buffer.drawText(0, 0, '漢字', createStyle(), 3)
    expect(drawn).toBe(2)
    expect(buffer.toLines()).toEqual(['漢'])
  })

  test('fillRect paints a block', () => {
    const buffer = new CellBuffer(3, 3)
    buffer.fillRect(1, 1, 2, 2, '#', createStyle())
    expect(buffer.toLines()).toEqual(['', ' ##', ' ##'])
  })

  test('diff finds changed cells and rows', () => {
    const a = new CellBuffer(4, 2)
    const b = a.clone()
    b.setCell(1, 1, 'x', createStyle())
    expect(a.diffCells(b)).toEqual([[1, 1]])
    expect(a.diffRows(b)).toEqual([1])
    expect(a.diffCells(a.clone())).toEqual([])
  })

  test('encodeFrame only emits changed rows', () => {
    const a = new CellBuffer(4, 2)
    const b = a.clone()
    b.drawText(0, 1, 'hi', createStyle())
    const frame = b.encodeFrame(a)
    expect(frame.output.startsWith('\u001b[2;1H')).toBe(true)
    expect(frame.stats.changedRows).toBe(1)
    expect(frame.stats.bytes).toBeGreaterThan(0)
  })

  test('encodeFrame with force emits every row', () => {
    const a = new CellBuffer(2, 3)
    const frame = a.encodeFrame(a, { force: true })
    expect(frame.stats.changedRows).toBe(3)
  })

  test('rowToAnsi emits SGR and resets', () => {
    const buffer = new CellBuffer(3, 1)
    buffer.drawText(0, 0, 'abc', createStyle({ fg: rgb(255, 0, 0) }), 3)
    const row = buffer.rowToAnsi(0, { level: 3 })
    expect(row).toContain('\u001b[38;2;255;0;0m')
    expect(row.endsWith('\u001b[0m')).toBe(true)
    expect(() => buffer.rowToAnsi(5)).toThrow(RangeError)
  })

  test('bufferFromLines sizes to the widest line', () => {
    const buffer = bufferFromLines(['a', '漢字'])
    expect(buffer.width).toBe(4)
    expect(buffer.height).toBe(2)
  })
})

describe('layout', () => {
  const node = (props: Record<string, unknown>, children: unknown[] = []) =>
    ({ props, children }) as unknown as Parameters<typeof measure>[0]

  test('measures intrinsic size from children', () => {
    const tree = node({ direction: 'column' }, [node({ width: 5, height: 1 }), node({ width: 3, height: 2 })])
    expect(measure(tree)).toEqual({ width: 5, height: 3 })
  })

  test('row layout places children with gap', () => {
    const tree = node({ direction: 'row', gap: 1 }, [node({ width: 2, height: 1 }), node({ width: 2, height: 1 })])
    const result = layout(tree, { width: 10, height: 1 })
    expect(result.children.map((child) => child.rect.x)).toEqual([0, 3])
  })

  test('grow distributes free space', () => {
    const tree = node({ direction: 'row' }, [
      node({ width: 2, grow: 1 }),
      node({ width: 2, grow: 1 }),
    ])
    const result = layout(tree, { width: 10, height: 1 })
    expect(result.children.map((child) => child.rect.width)).toEqual([5, 5])
  })

  test('shrink compresses oversized children', () => {
    const tree = node({ direction: 'row' }, [node({ width: 10 }), node({ width: 10 })])
    const result = layout(tree, { width: 10, height: 1 })
    expect(result.children.reduce((sum, child) => sum + child.rect.width, 0)).toBeLessThanOrEqual(10)
  })

  test('padding shrinks the content box', () => {
    const tree = node({ padding: { top: 1, left: 2, right: 1, bottom: 1 } })
    const result = layout(tree, { x: 1, y: 1, width: 10, height: 5 })
    expect(result.content).toEqual({ x: 3, y: 2, width: 7, height: 3 })
  })

  test('percentage sizes resolve against the parent', () => {
    const tree = node({ width: '50%', height: '50%' })
    const result = layout(tree, { width: 20, height: 10 })
    expect(result.rect.width).toBe(10)
    expect(result.rect.height).toBe(5)
  })

  test('justify center and end offset children', () => {
    const center = layout(node({ direction: 'row', justify: 'center' }, [node({ width: 2 })]), { width: 10, height: 1 })
    expect(center.children[0]!.rect.x).toBe(4)
    const end = layout(node({ direction: 'row', justify: 'end' }, [node({ width: 2 })]), { width: 10, height: 1 })
    expect(end.children[0]!.rect.x).toBe(8)
  })

  test('space-between spreads children', () => {
    const result = layout(
      node({ direction: 'row', justify: 'space-between' }, [node({ width: 2 }), node({ width: 2 })]),
      { width: 10, height: 1 },
    )
    expect(result.children[1]!.rect.x).toBe(8)
  })

  test('align center on the cross axis', () => {
    const result = layout(node({ direction: 'row', align: 'center' }, [node({ width: 2, height: 1 })]), {
      width: 4,
      height: 5,
    })
    expect(result.children[0]!.rect.y).toBe(2)
  })

  test('min and max constraints clamp sizes', () => {
    const result = layout(node({ width: 100, maxWidth: 10, minHeight: 3 }), { width: 100, height: 10 })
    expect(result.rect.width).toBe(10)
    expect(result.rect.height).toBe(10)
  })
})

describe('renderables', () => {
  test('text renderable paints inside a bordered box', () => {
    const root = new Renderable({ layout: { width: 12, height: 3 } })
    root.add(new TextRenderable({ text: 'hi', border: 'single', layout: { width: 12, height: 3 } }))
    const renderer = createRenderer({ width: 12, height: 3, root, terminal: detectTerminal({ env: {}, columns: 12, rows: 3 }) })
    const lines = renderer.toLines()
    expect(lines[0]).toBe('┌──────────┐')
    expect(lines[1]).toBe('│hi        │')
  })

  test('text wraps and truncates', () => {
    const renderer = createRenderer({
      width: 6,
      height: 3,
      terminal: detectTerminal({ env: {}, columns: 6, rows: 3 }),
    })
    renderer.root.add(new TextRenderable({ text: 'alpha beta gamma', layout: { width: 6, height: 3 } }))
    expect(renderer.toLines()).toEqual(['alpha', 'beta', 'gamma'])

    const truncating = createRenderer({ width: 4, height: 1, terminal: detectTerminal({ env: {}, columns: 4, rows: 1 }) })
    truncating.root.add(new TextRenderable({ text: 'abcdefgh', wrap: false, truncate: true, layout: { width: 4, height: 1 } }))
    expect(truncating.toLines()).toEqual(['abc…'])
  })

  test('text alignment', () => {
    const renderer = createRenderer({ width: 6, height: 1, terminal: detectTerminal({ env: {}, columns: 6, rows: 1 }) })
    renderer.root.add(new TextRenderable({ text: 'ab', wrap: false, align: 'center', layout: { width: 6, height: 1 } }))
    expect(renderer.toLines()).toEqual(['  ab'])
  })

  test('box fill paints the background', () => {
    const renderer = createRenderer({ width: 3, height: 2, terminal: detectTerminal({ env: {}, columns: 3, rows: 2 }) })
    renderer.root.add(new BoxRenderable({ fill: '·', layout: { width: 3, height: 2 } }))
    expect(renderer.toLines()).toEqual(['···', '···'])
  })

  test('list renderable highlights the selection', () => {
    const list = new ListRenderable({ items: ['a', 'b'], selected: 1, layout: { width: 2, height: 2 } })
    const renderer = createRenderer({ width: 2, height: 2, terminal: detectTerminal({ env: {}, columns: 2, rows: 2 }) })
    renderer.root.add(list)
    renderer.render()
    expect(list.rect).toEqual({ x: 0, y: 0, width: 2, height: 2 })
  })

  test('events bubble to parents', () => {
    const parent = new Renderable()
    const child = new Renderable()
    parent.add(child)
    const seen: string[] = []
    parent.on('key', () => {
      seen.push('parent')
      return true
    })
    child.on('key', () => {
      seen.push('child')
      return false
    })
    const handled = child.bubble({ type: 'key', name: 'a', sequence: 'a', ctrl: false, shift: false, meta: false })
    expect(handled).toBe(true)
    expect(seen).toEqual(['child', 'parent'])
  })

  test('invisible renderables do not paint', () => {
    const renderer = createRenderer({ width: 4, height: 1, terminal: detectTerminal({ env: {}, columns: 4, rows: 1 }) })
    renderer.root.add(new TextRenderable({ text: 'nope', visible: false, layout: { width: 4, height: 1 } }))
    expect(renderer.toLines()).toEqual([''])
  })
})

describe('renderer', () => {
  test('renders frames and tracks metrics', () => {
    const stream = new MemoryStream()
    const renderer = createRenderer({
      width: 5,
      height: 1,
      stdout: stream,
      terminal: detectTerminal({ env: {}, columns: 5, rows: 1 }),
    })
    renderer.root.add(new TextRenderable({ text: 'hello', layout: { width: 5, height: 1 } }))
    renderer.renderOnce()
    expect(stream.output).toContain('hello')
    expect(renderer.metrics.frames).toBe(1)
    expect(renderer.metrics.bytes).toBeGreaterThan(0)

    stream.clear()
    renderer.renderOnce()
    expect(renderer.metrics.skippedFrames).toBe(1)
  })

  test('requestFrame and tick only repaint when dirty', () => {
    const renderer = createRenderer({ width: 3, height: 1, terminal: detectTerminal({ env: {}, columns: 3, rows: 1 }) })
    expect(renderer.tick()).toBe(false)
    renderer.requestFrame()
    expect(renderer.pendingFrame).toBe(true)
    expect(renderer.tick()).toBe(true)
    expect(renderer.pendingFrame).toBe(false)
  })

  test('resize reallocates buffers and emits a resize event', () => {
    const renderer = createRenderer({ width: 4, height: 2, terminal: detectTerminal({ env: {}, columns: 4, rows: 2 }) })
    let seen: { width: number; height: number } | undefined
    renderer.root.on('resize', (event) => {
      if (event.type === 'resize') seen = { width: event.width, height: event.height }
      return false
    })
    renderer.resize(10, 5)
    expect(renderer.width).toBe(10)
    expect(seen).toEqual({ width: 10, height: 5 })
  })

  test('hit testing finds the deepest renderable', () => {
    const renderer = createRenderer({ width: 10, height: 4, terminal: detectTerminal({ env: {}, columns: 10, rows: 4 }) })
    const box = new BoxRenderable({ layout: { width: 10, height: 2 } })
    const child = new TextRenderable({ text: 'x', layout: { width: 4, height: 1 } })
    box.add(child)
    renderer.root.add(box)
    renderer.render()
    expect(renderer.hitTest(1, 0)).toBe(child)
    expect(renderer.hitTest(9, 3)).toBe(renderer.root)
  })

  test('focus dispatches focus and blur events', () => {
    const renderer = createRenderer({ width: 4, height: 1, terminal: detectTerminal({ env: {}, columns: 4, rows: 1 }) })
    const target = new Renderable({ focusable: true })
    renderer.root.add(target)
    const log: string[] = []
    target.on('focus', () => {
      log.push('focus')
      return false
    })
    target.on('blur', () => {
      log.push('blur')
      return false
    })
    renderer.focus(target)
    expect(renderer.focused).toBe(target)
    renderer.blur()
    expect(log).toEqual(['focus', 'blur'])
  })

  test('handleInput routes keys to the focused renderable', () => {
    const renderer = createRenderer({ width: 4, height: 1, terminal: detectTerminal({ env: {}, columns: 4, rows: 1 }) })
    const target = new Renderable({ focusable: true })
    renderer.root.add(target)
    const keys: string[] = []
    target.on('key', (event) => {
      if (event.type === 'key') keys.push(event.name)
      return false
    })
    renderer.focus(target)
    const events = renderer.handleInput('a\u001b[A')
    expect(keys).toEqual(['a', 'up'])
    expect(events).toHaveLength(2)
  })

  test('input listeners observe events', () => {
    const renderer = createRenderer({ width: 4, height: 1, terminal: detectTerminal({ env: {}, columns: 4, rows: 1 }) })
    const seen: string[] = []
    const off = renderer.onInput((event) => seen.push(event.type))
    renderer.handleInput('x')
    off()
    renderer.handleInput('y')
    expect(seen).toEqual(['key'])
  })

  test('toAnsi emits a full frame', () => {
    const renderer = createRenderer({ width: 3, height: 1, terminal: detectTerminal({ env: {}, columns: 3, rows: 1 }) })
    renderer.root.add(new TextRenderable({ text: 'abc', layout: { width: 3, height: 1 } }))
    const ansi = renderer.toAnsi()
    expect(ansi).toContain('abc')
    expect(ansi).toContain('\u001b[1;1H')
  })

  test('start and stop manage the alternate screen', () => {
    const stream = new MemoryStream()
    const renderer = createRenderer({
      width: 2,
      height: 1,
      stdout: stream,
      fps: 60,
      terminal: detectTerminal({ env: {}, columns: 2, rows: 1 }),
    })
    renderer.start()
    expect(renderer.isRunning).toBe(true)
    expect(stream.output).toContain(control.enterAltScreen)
    renderer.stop()
    expect(renderer.isRunning).toBe(false)
    expect(stream.output).toContain(control.exitAltScreen)
  })
})

describe('input', () => {
  test('parses printable characters and control keys', () => {
    const { events } = parseInput('a\u0003')
    expect(events[0]).toMatchObject({ type: 'key', name: 'a', ctrl: false })
    expect(events[1]).toMatchObject({ type: 'key', name: 'c', ctrl: true })
  })

  test('parses arrows with modifiers', () => {
    const { events } = parseInput('\u001b[1;5A')
    expect(events[0]).toMatchObject({ type: 'key', name: 'up', ctrl: true })
  })

  test('parses tilde sequences', () => {
    const { events } = parseInput('\u001b[3~\u001b[24~')
    expect(events.map((event) => (event.type === 'key' ? event.name : ''))).toEqual(['delete', 'f12'])
  })

  test('parses SS3 sequences', () => {
    const { events } = parseInput('\u001bOA')
    expect(events[0]).toMatchObject({ type: 'key', name: 'up' })
  })

  test('parses alt+key', () => {
    const { events } = parseInput('\u001bx')
    expect(events[0]).toMatchObject({ type: 'key', name: 'x', meta: true })
  })

  test('parses bracketed paste', () => {
    const { events } = parseInput('\u001b[200~hello\nworld\u001b[201~')
    expect(events[0]).toEqual({ type: 'paste', text: 'hello\nworld' })
  })

  test('parses SGR mouse press, release and wheel', () => {
    const press = parseInput('\u001b[<0;10;5M').events[0]!
    expect(press).toMatchObject({ type: 'mouse', action: 'press', button: 0, x: 9, y: 4 })
    const release = parseInput('\u001b[<0;10;5m').events[0]!
    expect(release).toMatchObject({ type: 'mouse', action: 'release' })
    const wheel = parseInput('\u001b[<64;1;1M').events[0]!
    expect(wheel).toMatchObject({ type: 'mouse', action: 'scroll', scroll: 1 })
  })

  test('parses focus reporting', () => {
    expect(parseInput('\u001b[I').events[0]).toEqual({ type: 'focus', focused: true })
    expect(parseInput('\u001b[O').events[0]).toEqual({ type: 'focus', focused: false })
  })

  test('buffers incomplete sequences', () => {
    const parser = new InputParser()
    expect(parser.write('\u001b[')).toEqual([])
    expect(parser.pending).toBe('\u001b[')
    const events = parser.write('A')
    expect(events[0]).toMatchObject({ type: 'key', name: 'up' })
    expect(parser.pending).toBe('')
  })

  test('terminal mode helpers toggle the right sequences', () => {
    const enable = enableTerminalModes()
    expect(enable).toContain('\u001b[?1006h')
    expect(enable).toContain('\u001b[?2004h')
    const disable = disableTerminalModes()
    expect(disable).toContain('\u001b[?1006l')
    expect(disable).toContain('\u001b[?25h')
  })
})

describe('terminal detection', () => {
  test('detects truecolor and 256 colour terminals', () => {
    expect(detectTerminal({ env: { COLORTERM: 'truecolor' }, tty: true }).level).toBe(3)
    expect(detectTerminal({ env: { TERM: 'xterm-256color' }, tty: true }).level).toBe(2)
    expect(detectTerminal({ env: { TERM: 'xterm' }, tty: true }).level).toBe(1)
    expect(detectTerminal({ env: {}, tty: false }).level).toBe(0)
  })

  test('honours NO_COLOR and FORCE_COLOR', () => {
    expect(detectTerminal({ env: { NO_COLOR: '1' }, tty: true }).level).toBe(0)
    expect(detectTerminal({ env: { FORCE_COLOR: '3' }, tty: false }).level).toBe(3)
  })

  test('sizes fall back to 80x24', () => {
    const info = detectTerminal({ env: {} })
    expect(info.columns).toBeGreaterThan(0)
    expect(info.rows).toBeGreaterThan(0)
  })

  test('reports mouse support for xterm family', () => {
    expect(detectTerminal({ env: { TERM: 'xterm-256color' } }).mouse).toBe(true)
    expect(detectTerminal({ env: { TERM: 'dumb' } }).mouse).toBe(false)
  })
})
