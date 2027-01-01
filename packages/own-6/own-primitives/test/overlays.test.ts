// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import { createRoot } from '@zyraxon-ai/own-reactive'
import {
  computePlacement,
  createDialog,
  createFocusTrap,
  createMenu,
  createPopover,
  createTooltip,
  type FocusEnvironment,
} from '../src/index.ts'

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const key = (value: string, extra: Record<string, unknown> = {}) => ({
  key: value,
  preventDefault: () => {},
  ...extra,
})

function fakeEnvironment(elements: any[]): FocusEnvironment & { active: any; focused: any[] } {
  const env = {
    active: null as any,
    focused: [] as any[],
    getActive() {
      return env.active
    },
    focus(element: any) {
      env.active = element
      env.focused.push(element)
    },
    getFocusable() {
      return elements
    },
  }
  return env
}

describe('focus trap', () => {
  test('focuses the first element, cycles and restores', () => {
    const a = { id: 'a' }
    const b = { id: 'b' }
    const env = fakeEnvironment([a, b])
    const trap = createRoot(() => createFocusTrap({ container: () => ({ id: 'c' }), environment: env }))
    env.active = { id: 'trigger' }
    trap.activate()
    expect(env.active).toBe(a)
    trap.handleKeyDown(key('Tab'))
    expect(env.active).toBe(b)
    trap.handleKeyDown(key('Tab'))
    expect(env.active).toBe(a)
    trap.handleKeyDown(key('Tab', { shiftKey: true }))
    expect(env.active).toBe(b)
    trap.deactivate()
    expect(env.active).toEqual({ id: 'trigger' })
  })

  test('honours initial focus and escape', () => {
    const a = { id: 'a' }
    const b = { id: 'b' }
    const env = fakeEnvironment([a, b])
    let escaped = 0
    const trap = createRoot(() =>
      createFocusTrap({
        container: () => ({}),
        environment: env,
        initialFocus: () => b,
        onEscape: () => escaped++,
      }),
    )
    trap.activate()
    expect(env.active).toBe(b)
    expect(trap.handleKeyDown(key('Escape'))).toBe(true)
    expect(escaped).toBe(1)
  })
})

describe('dialog', () => {
  test('opens, traps focus and closes on escape', () => {
    const button = { id: 'button' }
    const env = fakeEnvironment([button])
    const events: boolean[] = []
    const dialog = createRoot(() =>
      createDialog({ environment: env, onOpenChange: (open) => events.push(open) }),
    )
    dialog.setContentRef({ id: 'content' })
    expect(dialog.isOpen()).toBe(false)
    dialog.triggerProps().onClick()
    expect(dialog.isOpen()).toBe(true)
    expect(dialog.contentProps()['aria-modal']).toBe(true)
    expect(env.active).toBe(button)
    dialog.contentProps().onKeyDown(key('Escape'))
    expect(dialog.isOpen()).toBe(false)
    expect(events).toEqual([true, false])
    expect(dialog.overlayProps()['data-state']).toBe('closed')
  })

  test('non-modal dialogs skip the trap and support outside clicks', () => {
    const env = fakeEnvironment([])
    const dialog = createRoot(() => createDialog({ modal: false, environment: env, closeOnOutside: true }))
    dialog.open()
    expect(dialog.contentProps()['aria-modal']).toBe(false)
    expect(env.active).toBeNull()
    dialog.overlayProps().onClick()
    expect(dialog.isOpen()).toBe(false)
  })

  test('closeOnEscape false keeps the dialog open', () => {
    const env = fakeEnvironment([])
    const dialog = createRoot(() => createDialog({ environment: env, closeOnEscape: false }))
    dialog.open()
    dialog.contentProps().onKeyDown(key('Escape'))
    expect(dialog.isOpen()).toBe(true)
    expect(dialog.closeButtonProps()['aria-label']).toBe('Close dialog')
    dialog.closeButtonProps().onClick()
    expect(dialog.isOpen()).toBe(false)
  })
})

describe('popover', () => {
  test('computes placement and repositions', () => {
    const popover = createRoot(() => createPopover({ placement: 'bottom' }))
    popover.setTriggerRef({ getBoundingClientRect: () => ({ x: 100, y: 50, width: 40, height: 20 }) })
    popover.setContentRef({ getBoundingClientRect: () => ({ width: 100, height: 60 }) })
    popover.open()
    expect(popover.isOpen()).toBe(true)
    expect(popover.coordinates()).toEqual({ placement: 'bottom', x: 70, y: 78 })
    expect(popover.contentProps()['data-placement']).toBe('bottom')
    popover.close()
    expect(popover.isOpen()).toBe(false)
  })

  test('placement flips when there is no room', () => {
    const result = computePlacement(
      { x: 0, y: 700, width: 10, height: 10 },
      { width: 100, height: 100 },
      { placement: 'bottom', viewport: { width: 1000, height: 800 } },
    )
    expect(result.placement).toBe('top')
    expect(result.y).toBe(592)
  })

  test('reposition returns null without refs', () => {
    const popover = createRoot(() => createPopover())
    expect(popover.reposition()).toBeNull()
  })
})

describe('tooltip', () => {
  test('opens after the delay and closes on escape', async () => {
    const tooltip = createRoot(() => createTooltip({ delay: 10, closeDelay: 5 }))
    tooltip.triggerProps().onPointerEnter()
    expect(tooltip.isOpen()).toBe(false)
    await wait(20)
    expect(tooltip.isOpen()).toBe(true)
    expect(tooltip.contentProps().role).toBe('tooltip')
    tooltip.triggerProps().onKeyDown(key('Escape'))
    expect(tooltip.isOpen()).toBe(false)
  })

  test('focus opens immediately', () => {
    const tooltip = createRoot(() => createTooltip({ delay: 1000 }))
    tooltip.triggerProps().onFocus()
    expect(tooltip.isOpen()).toBe(true)
    expect(tooltip.triggerProps()['aria-describedby']).toBe(tooltip.contentProps().id)
  })
})

describe('menu', () => {
  const items = [
    { id: 'copy', label: 'Copy' },
    { id: 'paste', label: 'Paste' },
    { id: 'delete', label: 'Delete', disabled: true },
  ]

  test('opens, navigates and selects', () => {
    const selected: string[][] = []
    const menu = createRoot(() => createMenu({ items: () => items, onSelect: (ids) => selected.push(ids) }))
    menu.triggerProps().onKeyDown(key('ArrowDown'))
    expect(menu.isOpen()).toBe(true)
    expect(menu.activeId()).toBe('copy')
    menu.menuProps().onKeyDown(key('ArrowDown'))
    expect(menu.activeId()).toBe('paste')
    menu.menuProps().onKeyDown(key('ArrowDown'))
    expect(menu.activeId()).toBe('copy')
    menu.itemProps('paste').onClick()
    expect(selected).toEqual([['paste']])
    expect(menu.isOpen()).toBe(false)
  })

  test('escape closes and typeahead jumps', () => {
    const menu = createRoot(() => createMenu({ items: () => items }))
    menu.open()
    menu.menuProps().onKeyDown(key('p'))
    expect(menu.activeId()).toBe('paste')
    menu.menuProps().onKeyDown(key('Escape'))
    expect(menu.isOpen()).toBe(false)
    expect(menu.itemProps('copy').role).toBe('menuitem')
  })

  test('multiple selection keeps the menu open', () => {
    const menu = createRoot(() => createMenu({ items: () => items, selectionMode: 'multiple' }))
    menu.open()
    menu.itemProps('copy').onClick()
    expect(menu.selectedIds()).toEqual(['copy'])
    expect(menu.isOpen()).toBe(true)
    expect(menu.itemProps('copy').role).toBe('menuitemcheckbox')
    expect(menu.separatorProps().role).toBe('separator')
  })
})
