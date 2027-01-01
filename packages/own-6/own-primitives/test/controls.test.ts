// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import { createRoot } from '@zyraxon-ai/own-reactive'
import {
  createAccordion,
  createCheckbox,
  createCombobox,
  createDisclosure,
  createListbox,
  createProgress,
  createRadioGroup,
  createRovingIndex,
  createSlider,
  createSwitch,
  createTabs,
  createToaster,
  cx,
  type ItemDef,
} from '../src/index.ts'

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const key = (value: string, extra: Record<string, unknown> = {}) => ({
  key: value,
  preventDefault: () => {},
  ...extra,
})

describe('tabs', () => {
  const tabs = [
    { id: 'a', label: 'A' },
    { id: 'b', label: 'B' },
    { id: 'c', label: 'C', disabled: true },
  ]

  test('automatic activation follows the arrow keys', () => {
    const controller = createRoot(() => createTabs({ tabs: () => tabs }))
    expect(controller.selected()).toBe('a')
    controller.listProps().onKeyDown(key('ArrowRight'))
    expect(controller.selected()).toBe('b')
    controller.listProps().onKeyDown(key('ArrowRight'))
    expect(controller.selected()).toBe('a')
    expect(controller.tabProps('b')['aria-selected']).toBe(false)
    expect(controller.panelProps('a').hidden).toBe(false)
    expect(controller.panelProps('b').hidden).toBe(true)
  })

  test('manual activation requires enter', () => {
    const controller = createRoot(() => createTabs({ tabs: () => tabs, activationMode: 'manual' }))
    controller.listProps().onKeyDown(key('ArrowRight'))
    expect(controller.selected()).toBe('a')
    controller.tabProps('b').onKeyDown(key('Enter'))
    expect(controller.selected()).toBe('b')
  })

  test('disabled tabs cannot be selected', () => {
    const controller = createRoot(() => createTabs({ tabs: () => tabs }))
    controller.select('c')
    expect(controller.selected()).toBe('a')
    expect(controller.tabProps('c')['aria-disabled']).toBe(true)
  })
})

describe('accordion', () => {
  const items = [
    { id: 'one', label: 'One' },
    { id: 'two', label: 'Two' },
  ]

  test('single type keeps one panel open', () => {
    const accordion = createRoot(() => createAccordion({ items: () => items }))
    accordion.triggerProps('one').onClick()
    expect(accordion.expanded()).toEqual(['one'])
    accordion.triggerProps('two').onClick()
    expect(accordion.expanded()).toEqual(['two'])
    expect(accordion.triggerProps('two')['aria-expanded']).toBe(true)
    expect(accordion.panelProps('one').hidden).toBe(true)
    accordion.triggerProps('two').onClick()
    expect(accordion.expanded()).toEqual([])
  })

  test('multiple type allows several panels', () => {
    const accordion = createRoot(() => createAccordion({ items: () => items, type: 'multiple' }))
    accordion.triggerProps('one').onClick()
    accordion.triggerProps('two').onClick()
    expect(accordion.expanded()).toEqual(['one', 'two'])
  })

  test('non-collapsible single accordion stays open', () => {
    const accordion = createRoot(() =>
      createAccordion({ items: () => items, collapsible: false, defaultValue: ['one'] }),
    )
    accordion.toggle('one')
    expect(accordion.expanded()).toEqual(['one'])
  })
})

describe('switch and checkbox', () => {
  test('switch toggles with keyboard', () => {
    const changes: boolean[] = []
    const controller = createRoot(() => createSwitch({ onCheckedChange: (value) => changes.push(value) }))
    controller.switchProps().onClick()
    expect(controller.checked()).toBe(true)
    expect(controller.switchProps()['aria-checked']).toBe(true)
    controller.switchProps().onKeyDown(key(' '))
    expect(controller.checked()).toBe(false)
    expect(changes).toEqual([true, false])
    expect(controller.switchProps().role).toBe('switch')
  })

  test('disabled switch ignores input', () => {
    const controller = createRoot(() => createSwitch({ disabled: () => true }))
    controller.toggle()
    expect(controller.checked()).toBe(false)
    expect(controller.switchProps().tabIndex).toBe(-1)
  })

  test('checkbox supports indeterminate state', () => {
    const controller = createRoot(() => createCheckbox({ indeterminate: () => true }))
    expect(controller.checkboxProps()['aria-checked']).toBe('mixed')
    expect(controller.checkboxProps()['data-state']).toBe('indeterminate')
    controller.checkboxProps().onClick()
    expect(controller.checked()).toBe(true)
  })
})

describe('radio group', () => {
  const items: ItemDef[] = [
    { id: 'sm', label: 'Small' },
    { id: 'md', label: 'Medium' },
    { id: 'lg', label: 'Large', disabled: true },
  ]

  test('arrow keys move selection', () => {
    const controller = createRoot(() => createRadioGroup({ items: () => items, defaultValue: 'sm' }))
    expect(controller.radioProps('sm')['aria-checked']).toBe(true)
    controller.groupProps().onKeyDown(key('ArrowDown'))
    expect(controller.value()).toBe('md')
    controller.groupProps().onKeyDown(key('ArrowDown'))
    expect(controller.value()).toBe('sm')
    expect(controller.radioProps('lg')['aria-disabled']).toBe(true)
  })

  test('clicking selects a radio', () => {
    const controller = createRoot(() => createRadioGroup({ items: () => items }))
    controller.radioProps('md').onClick()
    expect(controller.value()).toBe('md')
    expect(controller.groupProps().role).toBe('radiogroup')
  })
})

describe('slider', () => {
  test('clamps, snaps and reports percent', () => {
    const controller = createRoot(() => createSlider({ min: 0, max: 100, step: 10, defaultValue: 50 }))
    expect(controller.value()).toBe(50)
    expect(controller.percent()).toBe(50)
    controller.thumbProps().onKeyDown(key('ArrowRight'))
    expect(controller.value()).toBe(60)
    controller.thumbProps().onKeyDown(key('ArrowRight', { shiftKey: true }))
    expect(controller.value()).toBe(100)
    controller.setValue(1000)
    expect(controller.value()).toBe(100)
    controller.setValue(-50)
    expect(controller.value()).toBe(0)
    controller.setValue(37)
    expect(controller.value()).toBe(40)
  })

  test('home/end and page keys', () => {
    const controller = createRoot(() => createSlider({ min: 0, max: 100, step: 5, defaultValue: 50 }))
    controller.thumbProps().onKeyDown(key('End'))
    expect(controller.value()).toBe(100)
    controller.thumbProps().onKeyDown(key('PageDown'))
    expect(controller.value()).toBe(50)
    controller.thumbProps().onKeyDown(key('Home'))
    expect(controller.value()).toBe(0)
    expect(controller.thumbProps()['aria-valuenow']).toBe(0)
  })

  test('custom value text and disabled state', () => {
    const controller = createRoot(() => createSlider({ defaultValue: 30, formatValue: (value) => `${value}%` }))
    expect(controller.thumbProps()['aria-valuetext']).toBe('30%')
    const disabled = createRoot(() => createSlider({ disabled: () => true }))
    disabled.setValue(50)
    expect(disabled.value()).toBe(0)
  })
})

describe('disclosure and progress', () => {
  test('disclosure toggles aria state', () => {
    const disclosure = createRoot(() => createDisclosure())
    disclosure.triggerProps().onClick()
    expect(disclosure.isOpen()).toBe(true)
    expect(disclosure.triggerProps()['aria-expanded']).toBe(true)
    expect(disclosure.contentProps().hidden).toBe(false)
    disclosure.close()
    expect(disclosure.contentProps().hidden).toBe(true)
  })

  test('progress reports determinate and indeterminate states', () => {
    const progress = createRoot(() => createProgress({ defaultValue: 25 }))
    expect(progress.rootProps()['aria-valuenow']).toBe(25)
    expect(progress.percent()).toBe(25)
    progress.setValue(100)
    expect(progress.rootProps()['data-state']).toBe('complete')
    progress.setValue(null)
    expect(progress.indeterminate()).toBe(true)
    expect(progress.rootProps()['aria-valuenow']).toBeUndefined()
  })
})

describe('combobox', () => {
  const options = ['Apple', 'Apricot', 'Banana', 'Blueberry']

  test('filters and selects with the keyboard', () => {
    const changes: string[] = []
    const combobox = createRoot(() =>
      createCombobox({ options: () => options, onValueChange: (value) => changes.push(value) }),
    )
    combobox.inputProps().onFocus()
    expect(combobox.isOpen()).toBe(true)
    combobox.setInputValue('ap')
    expect(combobox.filtered()).toEqual(['Apple', 'Apricot'])
    combobox.inputProps().onKeyDown(key('ArrowDown'))
    expect(combobox.activeOption()).toBe('Apple')
    combobox.inputProps().onKeyDown(key('ArrowDown'))
    expect(combobox.activeOption()).toBe('Apricot')
    expect(combobox.inputProps()['aria-activedescendant']).toBe(combobox.optionProps(1).id)
    combobox.inputProps().onKeyDown(key('Enter'))
    expect(combobox.value()).toBe('Apricot')
    expect(combobox.inputValue()).toBe('Apricot')
    expect(combobox.isOpen()).toBe(false)
    expect(changes).toEqual(['Apricot'])
  })

  test('escape closes and arrow keys wrap', () => {
    const combobox = createRoot(() => createCombobox({ options: () => options }))
    combobox.open()
    combobox.inputProps().onKeyDown(key('ArrowUp'))
    expect(combobox.activeOption()).toBe('Blueberry')
    combobox.inputProps().onKeyDown(key('Escape'))
    expect(combobox.isOpen()).toBe(false)
    expect(combobox.activeIndex()).toBe(-1)
  })

  test('allowCustom accepts free text', () => {
    const combobox = createRoot(() => createCombobox({ options: () => options, allowCustom: true }))
    combobox.setInputValue('Cherry')
    expect(combobox.value()).toBe('Cherry')
    expect(combobox.select()).toBeNull()
  })
})

describe('toaster', () => {
  test('adds toasts, auto-dismisses and pauses on hover', async () => {
    const toaster = createRoot(() => createToaster({ duration: 20, max: 2 }))
    const first = toaster.add({ title: 'Saved' })
    expect(toaster.toasts().length).toBe(1)
    expect(toaster.toastProps(first).role).toBe('status')
    expect(toaster.regionProps()['aria-live']).toBe('polite')
    await wait(40)
    expect(toaster.toasts().length).toBe(0)

    const second = toaster.add({ title: 'Slow', duration: 30 })
    toaster.toastProps(second).onPointerEnter()
    await wait(50)
    expect(toaster.toasts().length).toBe(1)
    toaster.toastProps(second).onPointerLeave()
    await wait(60)
    expect(toaster.toasts().length).toBe(0)
  })

  test('enforces the maximum and supports update/clear', () => {
    const toaster = createRoot(() => createToaster({ duration: 0, max: 2 }))
    toaster.add({ title: 'one' })
    toaster.add({ title: 'two' })
    const third = toaster.add({ title: 'three' })
    expect(toaster.toasts().map((toast) => toast.title)).toEqual(['two', 'three'])
    toaster.update(third, { title: 'three!' })
    expect(toaster.toasts().at(-1)!.title).toBe('three!')
    toaster.dismiss(third)
    expect(toaster.toasts().map((toast) => toast.title)).toEqual(['two'])
    toaster.clear()
    expect(toaster.toasts()).toEqual([])
  })
})

describe('listbox and roving index', () => {
  const items: ItemDef[] = [
    { id: 'x', label: 'X' },
    { id: 'y', label: 'Y' },
    { id: 'z', label: 'Z', disabled: true },
  ]

  test('listbox selects and exposes aria', () => {
    const selected: string[][] = []
    const listbox = createRoot(() =>
      createListbox({ items: () => items, selectionMode: 'multiple', onValueChange: (ids) => selected.push(ids) }),
    )
    listbox.select('x')
    listbox.select('y')
    expect(listbox.selectedIds()).toEqual(['x', 'y'])
    expect(listbox.listProps().role).toBe('listbox')
    expect(listbox.optionProps('z')['aria-disabled']).toBe(true)
    expect(selected.length).toBe(2)
  })

  test('roving index wraps and skips disabled items', () => {
    const roving = createRoot(() => createRovingIndex({ count: () => 3, isDisabled: (index) => index === 2 }))
    roving.next()
    expect(roving.index()).toBe(1)
    roving.next()
    expect(roving.index()).toBe(0)
    roving.previous()
    expect(roving.index()).toBe(1)
    expect(roving.getItemProps(1).tabIndex).toBe(0)
    expect(roving.getItemProps(0).tabIndex).toBe(-1)
  })
})

describe('utilities', () => {
  test('cx joins class names', () => {
    expect(cx('a', false, undefined, 'b')).toBe('a b')
  })
})
