// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import { createRenderer, detectTerminal, TextRenderable } from '@zyraxon-ai/own-opentui-core'
import {
  batch,
  Box,
  createEffect,
  createMemo,
  createRoot,
  createSignal,
  createStore,
  createText,
  For,
  h,
  mount,
  onCleanup,
  Show,
  StyledText,
  Switch,
  Match,
  untrack,
} from '../src/index.ts'

function renderer(width = 10, height = 3) {
  return createRenderer({ width, height, terminal: detectTerminal({ env: {}, columns: width, rows: height }) })
}

describe('reactivity', () => {
  test('signals notify effects', () => {
    const [count, setCount] = createSignal(0)
    const seen: number[] = []
    createRoot(() => {
      createEffect(() => seen.push(count()))
    })
    setCount(1)
    setCount(2)
    expect(seen).toEqual([0, 1, 2])
  })

  test('setters accept updater functions', () => {
    const [count, setCount] = createSignal(1)
    setCount((previous) => previous + 1)
    expect(count()).toBe(2)
  })

  test('equal writes do not notify', () => {
    const [value, setValue] = createSignal('a')
    let runs = 0
    createRoot(() => createEffect(() => {
      value()
      runs++
    }))
    setValue('a')
    expect(runs).toBe(1)
  })

  test('custom equality suppresses notifications', () => {
    const [value, setValue] = createSignal({ id: 1 }, { equals: (a, b) => a.id === b.id })
    let runs = 0
    createRoot(() => createEffect(() => {
      value()
      runs++
    }))
    setValue({ id: 1 })
    expect(runs).toBe(1)
    setValue({ id: 2 })
    expect(runs).toBe(2)
  })

  test('memos cache derived values', () => {
    const [count, setCount] = createSignal(1)
    let computations = 0
    const doubled = createMemo(() => {
      computations++
      return count() * 2
    })
    expect(doubled()).toBe(2)
    expect(doubled()).toBe(2)
    expect(computations).toBe(1)
    setCount(5)
    expect(doubled()).toBe(10)
  })

  test('batch collapses effect runs', () => {
    const [a, setA] = createSignal(0)
    const [b, setB] = createSignal(0)
    let runs = 0
    createRoot(() => createEffect(() => {
      a()
      b()
      runs++
    }))
    batch(() => {
      setA(1)
      setB(2)
    })
    expect(runs).toBe(2)
  })

  test('untrack does not subscribe', () => {
    const [a, setA] = createSignal(0)
    const [b, setB] = createSignal(0)
    let runs = 0
    createRoot(() => createEffect(() => {
      a()
      untrack(() => b())
      runs++
    }))
    setB(5)
    expect(runs).toBe(1)
    setA(5)
    expect(runs).toBe(2)
  })

  test('onCleanup runs on disposal and re-run', () => {
    const [value, setValue] = createSignal(0)
    const log: string[] = []
    let dispose: () => void = () => {}
    createRoot((disposeRoot) => {
      dispose = disposeRoot
      createEffect(() => {
        const current = value()
        onCleanup(() => log.push(`cleanup-${current}`))
      })
    })
    setValue(1)
    dispose()
    expect(log).toEqual(['cleanup-0', 'cleanup-1'])
  })

  test('stores patch immutably', () => {
    const [state, store] = createStore({ count: 0, label: 'x' })
    store.set({ count: 1 })
    expect(state()).toEqual({ count: 1, label: 'x' })
    store.update('label', 'y')
    expect(state().label).toBe('y')
    expect(store.value.count).toBe(1)
  })
})

describe('h and mount', () => {
  test('h creates renderable nodes for constructors', () => {
    const node = h(TextRenderable, { text: 'hi' })
    expect(node.renderable).toBeInstanceOf(TextRenderable)
    expect((node.renderable as TextRenderable).text).toBe('hi')
    node.dispose()
  })

  test('h renders component functions', () => {
    const Greeting = () => h(TextRenderable, { text: 'hello' })
    const node = h(Greeting)
    expect((node.renderable as TextRenderable).text).toBe('hello')
    node.dispose()
  })

  test('mount paints the tree and stays reactive', () => {
    const target = renderer()
    const [label, setLabel] = createSignal('one')
    const App = () => h(TextRenderable, { text: label(), layout: { width: 10, height: 1 } })
    const mounted = mount(App, { renderer: target })
    expect(target.toLines()[0]).toBe('one')
    setLabel('two')
    target.renderOnce()
    expect(target.toLines()[0]).toBe('two')
    mounted.unmount()
  })

  test('mount update rebuilds and clears', () => {
    const target = renderer()
    let version = 1
    const App = () => h(TextRenderable, { text: `v${version}`, layout: { width: 10, height: 1 } })
    const mounted = mount(App, { renderer: target })
    version = 2
    mounted.update()
    expect(target.toLines()[0]).toBe('v2')
    expect(target.root.children).toHaveLength(1)
  })

  test('createText reacts to accessor changes', () => {
    const [text, setText] = createSignal('a')
    const node = createText(text)
    expect((node.renderable as TextRenderable).text).toBe('a')
    setText('b')
    expect((node.renderable as TextRenderable).text).toBe('b')
  })

  test('children are appended in order', () => {
    const node = h(TextRenderable, { text: 'ignored' }, 'a', 'b')
    expect((node.renderable as TextRenderable).text).toBe('ab')
  })

  test('nested component trees attach children', () => {
    const target = renderer(10, 2)
    const Item = (props: { text: string }) => h(TextRenderable, { text: props.text, layout: { width: 10, height: 1 } })
    const App = () => h(BoxRenderableStub, { layout: { direction: 'column', width: 10, height: 2 } }, h(Item, { text: 'one' }), h(Item, { text: 'two' }))
    mount(App, { renderer: target })
    expect(target.toLines()).toEqual(['one', 'two'])
  })

  test('Show switches between branches', () => {
    const [visible, setVisible] = createSignal(true)
    expect(Show({ when: visible(), children: 'yes', fallback: 'no' })).toBe('yes')
    setVisible(false)
    expect(Show({ when: visible(), children: 'yes', fallback: 'no' })).toBe('no')
  })

  test('For maps items', () => {
    const rendered = For({ each: ['a', 'b'], children: (item: string) => h(TextRenderable, { text: item }) })
    expect(Array.isArray(rendered)).toBe(true)
    expect(For({ each: [], fallback: 'empty' })).toBe('empty')
  })

  test('Switch picks the first truthy Match', () => {
    const result = Switch({
      children: [Match({ when: false, children: 'a' }), Match({ when: true, children: 'b' })],
    })
    expect(result).toBe('b')
    expect(Switch({ children: [Match({ when: false, children: 'a' })], fallback: 'none' })).toBe('none')
  })

  test('StyledText and Box helpers produce renderables', () => {
    const styled = StyledText({ text: 'x' })
    expect(styled.renderable).toBeInstanceOf(TextRenderable)
    const box = Box({ layout: { width: 2, height: 1 } })
    expect(box.renderable).toBeInstanceOf(BoxRenderableStub)
  })
})

import { BoxRenderable as BoxRenderableStub } from '@zyraxon-ai/own-opentui-core'
