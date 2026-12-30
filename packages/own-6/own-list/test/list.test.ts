// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import { createRoot, createSignal } from '@zyraxon-ai/own-reactive'
import { createList, type KeyLikeEvent } from '../src/index.ts'

type Item = { id: string; label: string; disabled?: boolean }

const items: Item[] = [
  { id: 'a', label: 'Apple' },
  { id: 'b', label: 'Banana' },
  { id: 'c', label: 'Cherry', disabled: true },
  { id: 'd', label: 'Date' },
]

function setup(options: Partial<Parameters<typeof createList<Item>>[0]> = {}) {
  const [list, setList] = createSignal<Item[]>(items)
  const controller = createRoot(() =>
    createList<Item>({
      items: list,
      getKey: (item) => item.id,
      getLabel: (item) => item.label,
      isDisabled: (item) => Boolean(item.disabled),
      ...options,
    }),
  )
  return { controller, setList }
}

const key = (value: string, extra: Partial<KeyLikeEvent> = {}): KeyLikeEvent => ({ key: value, ...extra })

describe('navigation', () => {
  test('moves through enabled items and wraps', () => {
    const { controller } = setup()
    controller.next()
    expect(controller.activeKey()).toBe('a')
    controller.next()
    expect(controller.activeKey()).toBe('b')
    controller.next()
    expect(controller.activeKey()).toBe('d')
    controller.next()
    expect(controller.activeKey()).toBe('a')
    controller.previous()
    expect(controller.activeKey()).toBe('d')
    expect(controller.activeIndex()).toBe(3)
    expect(controller.activeItem()).toEqual(items[3]!)
  })

  test('respects loop:false at the edges', () => {
    const { controller } = setup({ loop: false })
    controller.previous()
    expect(controller.activeKey()).toBeNull()
    controller.last()
    expect(controller.activeKey()).toBe('d')
    controller.next()
    expect(controller.activeKey()).toBe('d')
  })

  test('Home and End jump to the first/last enabled item', () => {
    const { controller } = setup()
    controller.handleKeyDown(key('End'))
    expect(controller.activeKey()).toBe('d')
    controller.handleKeyDown(key('Home'))
    expect(controller.activeKey()).toBe('a')
  })

  test('PageDown/PageUp step by page size', () => {
    const { controller } = setup({ pageSize: 2 })
    controller.first()
    controller.handleKeyDown(key('PageDown'))
    expect(controller.activeKey()).toBe('d')
    controller.handleKeyDown(key('PageUp'))
    expect(controller.activeKey()).toBe('a')
  })

  test('arrow keys respect orientation', () => {
    const vertical = setup().controller
    expect(vertical.handleKeyDown(key('ArrowRight'))).toBe(false)
    expect(vertical.handleKeyDown(key('ArrowDown'))).toBe(true)
    const horizontal = setup({ orientation: 'horizontal' }).controller
    expect(horizontal.handleKeyDown(key('ArrowRight'))).toBe(true)
    expect(horizontal.handleKeyDown(key('ArrowDown'))).toBe(false)
  })

  test('items can change reactively', () => {
    const { controller, setList } = setup()
    controller.last()
    expect(controller.activeKey()).toBe('d')
    setList([{ id: 'x', label: 'X' }])
    expect(controller.activeIndex()).toBe(-1)
    controller.first()
    expect(controller.activeKey()).toBe('x')
  })
})

describe('selection', () => {
  test('single selection replaces the previous value', () => {
    const seen: string[][] = []
    const { controller } = setup({ onSelect: (keys) => seen.push(keys) })
    controller.select('a')
    controller.select('b')
    expect(controller.selectedKeys()).toEqual(['b'])
    expect(seen).toEqual([['a'], ['b']])
    expect(controller.isSelected('b')).toBe(true)
  })

  test('multiple selection supports toggle, additive and select-all', () => {
    const { controller } = setup({ selectionMode: 'multiple' })
    controller.select('a', { additive: true })
    controller.select('b', { additive: true })
    expect(controller.selectedKeys()).toEqual(['a', 'b'])
    controller.toggleSelected('a')
    expect(controller.selectedKeys()).toEqual(['b'])
    controller.selectAll()
    expect(controller.selectedKeys()).toEqual(['a', 'b', 'd'])
    expect(controller.selectedItems().map((item) => item.id)).toEqual(['a', 'b', 'd'])
    controller.clearSelection()
    expect(controller.selectedKeys()).toEqual([])
  })

  test('disabled items cannot be selected', () => {
    const { controller } = setup({ selectionMode: 'multiple' })
    controller.select('c')
    expect(controller.selectedKeys()).toEqual([])
  })

  test('Enter activates and selects the active item', () => {
    const activated: string[] = []
    const { controller } = setup({ onActivate: (key) => activated.push(key) })
    controller.first()
    let prevented = false
    controller.handleKeyDown({ key: 'Enter', preventDefault: () => (prevented = true) })
    expect(prevented).toBe(true)
    expect(controller.selectedKeys()).toEqual(['a'])
    expect(activated).toEqual(['a'])
  })

  test('Escape clears selection', () => {
    const { controller } = setup({ selectionMode: 'multiple', defaultSelected: ['a'] })
    controller.handleKeyDown(key('Escape'))
    expect(controller.selectedKeys()).toEqual([])
  })

  test('selectionMode none ignores selection', () => {
    const { controller } = setup({ selectionMode: 'none' })
    controller.select('a')
    expect(controller.selectedKeys()).toEqual([])
  })
})

describe('typeahead', () => {
  test('jumps to the first matching label', () => {
    const { controller } = setup()
    controller.first()
    expect(controller.handleKeyDown(key('d'))).toBe(true)
    expect(controller.activeKey()).toBe('d')
    expect(controller.typeaheadBuffer()).toBe('d')
  })

  test('accumulates characters within the timeout', async () => {
    const { controller } = setup({ typeaheadTimeout: 20 })
    controller.first()
    controller.handleKeyDown(key('b'))
    expect(controller.activeKey()).toBe('b')
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(controller.typeaheadBuffer()).toBe('')
  })

  test('can be disabled', () => {
    const { controller } = setup({ typeahead: false })
    controller.first()
    expect(controller.handleKeyDown(key('d'))).toBe(false)
    expect(controller.activeKey()).toBe('a')
  })
})

describe('aria props', () => {
  test('item props expose roving tabindex and selection state', () => {
    const { controller } = setup({ selectionMode: 'multiple', defaultSelected: ['a'] })
    controller.first()
    const active = controller.getItemProps('a')
    const inactive = controller.getItemProps('b')
    expect(active.tabIndex).toBe(0)
    expect(inactive.tabIndex).toBe(-1)
    expect(active['aria-selected']).toBe(true)
    expect(inactive['aria-selected']).toBe(false)
    expect(controller.getItemProps('c')['aria-disabled']).toBe(true)
    expect(active.id).toBe('list-item-a')
  })

  test('list props describe the listbox', () => {
    const { controller } = setup({ selectionMode: 'multiple' })
    controller.first()
    const props = controller.getListProps()
    expect(props.role).toBe('listbox')
    expect(props['aria-activedescendant']).toBe('list-item-a')
    expect(props['aria-multiselectable']).toBe(true)
    expect(props['aria-orientation']).toBe('vertical')
  })

  test('item click handlers select', () => {
    const { controller } = setup({ selectionMode: 'multiple' })
    controller.getItemProps('a').onClick()
    controller.getItemProps('b').onClick({ ctrlKey: true })
    expect(controller.selectedKeys()).toEqual(['a', 'b'])
    controller.getItemProps('a').onClick({ ctrlKey: true })
    expect(controller.selectedKeys()).toEqual(['b'])
  })
})

describe('virtual windowing', () => {
  test('computes the visible slice', () => {
    const many = Array.from({ length: 100 }, (_, index) => ({ id: `i${index}`, label: `Item ${index}` }))
    const [list] = createSignal<Item[]>(many)
    const controller = createRoot(() =>
      createList<Item>({ items: list, getKey: (item) => item.id }),
    )
    const window = controller.virtualWindow({ itemHeight: 20, viewportHeight: 100, scrollOffset: 200, overscan: 1 })
    expect(window.start).toBe(9)
    expect(window.end).toBe(16)
    expect(window.offsetY).toBe(180)
    expect(window.totalHeight).toBe(2000)
    expect(window.items.length).toBe(7)
  })

  test('accepts reactive viewport and offset', () => {
    const many = Array.from({ length: 50 }, (_, index) => ({ id: `i${index}`, label: `Item ${index}` }))
    const [list] = createSignal<Item[]>(many)
    const [offset, setOffset] = createSignal(0)
    const controller = createRoot(() => createList<Item>({ items: list, getKey: (item) => item.id }))
    const first = controller.virtualWindow({ itemHeight: 10, viewportHeight: 50, scrollOffset: offset, overscan: 0 })
    expect(first.start).toBe(0)
    setOffset(100)
    const later = controller.virtualWindow({ itemHeight: 10, viewportHeight: 50, scrollOffset: offset, overscan: 0 })
    expect(later.start).toBe(10)
  })
})
