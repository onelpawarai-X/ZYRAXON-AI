// Copyright (c) 2027 onelpawarai. All rights reserved.

import { createMemo, createSignal, getOwner, onCleanup, untrack, type Accessor } from '@zyraxon-ai/own-reactive'
import { createList } from '@zyraxon-ai/own-list'
import { createControllableSignal, createRovingIndex, createUniqueId } from './utils.ts'

export interface ItemDef {
  id: string
  label: string
  disabled?: boolean
}

export interface TabsOptions {
  tabs: Accessor<readonly ItemDef[]>
  value?: Accessor<string | null>
  defaultValue?: string | null
  onValueChange?: (value: string | null) => void
  activationMode?: 'automatic' | 'manual'
  orientation?: 'horizontal' | 'vertical'
}

export interface Tabs {
  readonly selected: Accessor<string | null>
  select: (id: string) => void
  listProps: () => Record<string, any>
  tabProps: (id: string) => Record<string, any>
  panelProps: (id: string) => Record<string, any>
}

/** WAI-ARIA tabs with roving focus and automatic/manual activation. */
export function createTabs(options: TabsOptions): Tabs {
  const [selected, setSelected] = createControllableSignal<string | null>({
    value: options.value,
    defaultValue: options.defaultValue ?? options.tabs()[0]?.id ?? null,
    onChange: options.onValueChange,
  })
  const baseId = createUniqueId('tabs')
  const roving = createRovingIndex({
    count: () => options.tabs().length,
    orientation: options.orientation ?? 'horizontal',
    isDisabled: (index) => Boolean(options.tabs()[index]?.disabled),
  })

  const select = (id: string) => {
    const tab = options.tabs().find((entry) => entry.id === id)
    if (!tab || tab.disabled) return
    setSelected(id)
    const index = options.tabs().indexOf(tab)
    if (index >= 0) roving.setIndex(index)
  }

  const handleKeyDown = (event: any) => {
    const handled = roving.handleKeyDown(event)
    if (handled && (options.activationMode ?? 'automatic') === 'automatic') {
      const tab = options.tabs()[untrack(roving.index)]
      if (tab) select(tab.id)
    }
    if ((event.key === 'Enter' || event.key === ' ') && (options.activationMode ?? 'automatic') === 'manual') {
      const tab = options.tabs()[untrack(roving.index)]
      if (tab) {
        event.preventDefault?.()
        select(tab.id)
      }
    }
  }

  return {
    selected,
    select,
    listProps: () => ({
      role: 'tablist',
      'aria-orientation': options.orientation ?? 'horizontal',
      onKeyDown: handleKeyDown,
    }),
    tabProps: (id) => {
      const index = options.tabs().findIndex((entry) => entry.id === id)
      const isSelected = selected() === id
      return {
        id: `${baseId}-tab-${id}`,
        role: 'tab',
        'aria-selected': isSelected,
        'aria-controls': `${baseId}-panel-${id}`,
        'aria-disabled': options.tabs()[index]?.disabled || undefined,
        tabIndex: untrack(roving.index) === index ? 0 : -1,
        'data-state': isSelected ? 'active' : 'inactive',
        onClick: () => select(id),
        onFocus: () => roving.setIndex(index),
        onKeyDown: handleKeyDown,
      }
    },
    panelProps: (id) => ({
      id: `${baseId}-panel-${id}`,
      role: 'tabpanel',
      'aria-labelledby': `${baseId}-tab-${id}`,
      tabIndex: 0,
      hidden: selected() !== id,
      'data-state': selected() === id ? 'active' : 'inactive',
    }),
  }
}

export interface AccordionOptions {
  items: Accessor<readonly ItemDef[]>
  type?: 'single' | 'multiple'
  defaultValue?: string[]
  collapsible?: boolean
  onValueChange?: (expanded: string[]) => void
}

export interface Accordion {
  readonly expanded: Accessor<string[]>
  isExpanded: (id: string) => boolean
  toggle: (id: string) => void
  setExpanded: (ids: string[]) => void
  rootProps: () => Record<string, any>
  itemProps: (id: string) => Record<string, any>
  triggerProps: (id: string) => Record<string, any>
  panelProps: (id: string) => Record<string, any>
}

export function createAccordion(options: AccordionOptions): Accordion {
  const [expanded, setExpandedSignal] = createSignal<string[]>(options.defaultValue ?? [])
  const baseId = createUniqueId('accordion')
  const type = options.type ?? 'single'
  const collapsible = options.collapsible ?? true

  const setExpanded = (ids: string[]) => {
    setExpandedSignal(ids)
    options.onValueChange?.(ids)
  }

  const isExpanded = (id: string) => untrack(expanded).includes(id)

  const toggle = (id: string) => {
    const item = options.items().find((entry) => entry.id === id)
    if (!item || item.disabled) return
    const current = untrack(expanded)
    if (current.includes(id)) {
      if (!collapsible && type === 'single') return
      setExpanded(current.filter((entry) => entry !== id))
      return
    }
    setExpanded(type === 'multiple' ? [...current, id] : [id])
  }

  return {
    expanded,
    isExpanded,
    toggle,
    setExpanded,
    rootProps: () => ({ 'data-type': type }),
    itemProps: (id) => ({
      'data-state': isExpanded(id) ? 'open' : 'closed',
      'data-disabled': options.items().find((entry) => entry.id === id)?.disabled ? '' : undefined,
    }),
    triggerProps: (id) => ({
      id: `${baseId}-trigger-${id}`,
      role: 'button',
      'aria-expanded': isExpanded(id),
      'aria-controls': `${baseId}-panel-${id}`,
      'aria-disabled': options.items().find((entry) => entry.id === id)?.disabled || undefined,
      'data-state': isExpanded(id) ? 'open' : 'closed',
      tabIndex: 0,
      onClick: () => toggle(id),
      onKeyDown: (event: any) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault?.()
          toggle(id)
        }
      },
    }),
    panelProps: (id) => ({
      id: `${baseId}-panel-${id}`,
      role: 'region',
      'aria-labelledby': `${baseId}-trigger-${id}`,
      hidden: !isExpanded(id),
      'data-state': isExpanded(id) ? 'open' : 'closed',
    }),
  }
}

export interface SwitchOptions {
  checked?: Accessor<boolean>
  defaultChecked?: boolean
  onCheckedChange?: (checked: boolean) => void
  disabled?: Accessor<boolean>
  label?: string
}

export interface Switch {
  readonly checked: Accessor<boolean>
  setChecked: (checked: boolean) => void
  toggle: () => void
  switchProps: () => Record<string, any>
  labelProps: () => Record<string, any>
}

export function createSwitch(options: SwitchOptions = {}): Switch {
  const [checked, setChecked] = createControllableSignal<boolean>({
    value: options.checked,
    defaultValue: options.defaultChecked ?? false,
    onChange: options.onCheckedChange,
  })
  const id = createUniqueId('switch')
  const toggle = () => {
    if (options.disabled?.()) return
    setChecked(!untrack(checked))
  }
  return {
    checked,
    setChecked,
    toggle,
    switchProps: () => ({
      id,
      role: 'switch',
      'aria-checked': checked(),
      'aria-disabled': options.disabled?.() || undefined,
      'aria-label': options.label,
      'data-state': checked() ? 'checked' : 'unchecked',
      tabIndex: options.disabled?.() ? -1 : 0,
      onClick: toggle,
      onKeyDown: (event: any) => {
        if (event.key === ' ' || event.key === 'Enter') {
          event.preventDefault?.()
          toggle()
        }
      },
    }),
    labelProps: () => ({
      htmlFor: id,
      onClick: toggle,
    }),
  }
}

export interface CheckboxOptions {
  checked?: Accessor<boolean>
  indeterminate?: Accessor<boolean>
  defaultChecked?: boolean
  onCheckedChange?: (checked: boolean) => void
  disabled?: Accessor<boolean>
  value?: string
  label?: string
}

export interface Checkbox {
  readonly checked: Accessor<boolean>
  readonly indeterminate: Accessor<boolean>
  setChecked: (checked: boolean) => void
  toggle: () => void
  checkboxProps: () => Record<string, any>
  labelProps: () => Record<string, any>
}

export function createCheckbox(options: CheckboxOptions = {}): Checkbox {
  const [checked, setChecked] = createControllableSignal<boolean>({
    value: options.checked,
    defaultValue: options.defaultChecked ?? false,
    onChange: options.onCheckedChange,
  })
  const indeterminate = options.indeterminate ?? (() => false)
  const id = createUniqueId('checkbox')
  const toggle = () => {
    if (options.disabled?.()) return
    setChecked(!untrack(checked))
  }
  return {
    checked,
    indeterminate,
    setChecked,
    toggle,
    checkboxProps: () => ({
      id,
      role: 'checkbox',
      'aria-checked': indeterminate() ? 'mixed' : checked(),
      'aria-disabled': options.disabled?.() || undefined,
      'data-state': indeterminate() ? 'indeterminate' : checked() ? 'checked' : 'unchecked',
      tabIndex: options.disabled?.() ? -1 : 0,
      onClick: toggle,
      onKeyDown: (event: any) => {
        if (event.key === ' ') {
          event.preventDefault?.()
          toggle()
        }
      },
    }),
    labelProps: () => ({ htmlFor: id, onClick: toggle }),
  }
}

export interface RadioGroupOptions {
  items: Accessor<readonly ItemDef[]>
  value?: Accessor<string | null>
  defaultValue?: string | null
  onValueChange?: (value: string | null) => void
  orientation?: 'horizontal' | 'vertical'
  disabled?: Accessor<boolean>
}

export interface RadioGroup {
  readonly value: Accessor<string | null>
  setValue: (value: string) => void
  groupProps: () => Record<string, any>
  radioProps: (id: string) => Record<string, any>
}

export function createRadioGroup(options: RadioGroupOptions): RadioGroup {
  const [value, setValueSignal] = createControllableSignal<string | null>({
    value: options.value,
    defaultValue: options.defaultValue ?? null,
    onChange: options.onValueChange,
  })
  const baseId = createUniqueId('radio')
  const roving = createRovingIndex({
    count: () => options.items().length,
    orientation: options.orientation ?? 'vertical',
    isDisabled: (index) => Boolean(options.items()[index]?.disabled) || Boolean(options.disabled?.()),
  })
  const setValue = (id: string) => {
    const item = options.items().find((entry) => entry.id === id)
    if (!item || item.disabled || options.disabled?.()) return
    setValueSignal(id)
    roving.setIndex(options.items().indexOf(item))
  }
  return {
    value,
    setValue,
    groupProps: () => ({
      role: 'radiogroup',
      'aria-orientation': options.orientation ?? 'vertical',
      onKeyDown: (event: any) => {
        if (roving.handleKeyDown(event)) {
          const item = options.items()[untrack(roving.index)]
          if (item) setValue(item.id)
        }
      },
    }),
    radioProps: (id) => {
      const index = options.items().findIndex((entry) => entry.id === id)
      return {
        id: `${baseId}-${id}`,
        role: 'radio',
        'aria-checked': value() === id,
        'aria-disabled': options.items()[index]?.disabled || options.disabled?.() || undefined,
        'data-state': value() === id ? 'checked' : 'unchecked',
        tabIndex: untrack(roving.index) === index ? 0 : -1,
        onClick: () => setValue(id),
        onKeyDown: (event: any) => {
          if (event.key === ' ') {
            event.preventDefault?.()
            setValue(id)
          }
        },
      }
    },
  }
}

export interface SliderOptions {
  min?: number
  max?: number
  step?: number
  value?: Accessor<number>
  defaultValue?: number
  onValueChange?: (value: number) => void
  orientation?: 'horizontal' | 'vertical'
  disabled?: Accessor<boolean>
  formatValue?: (value: number) => string
}

export interface Slider {
  readonly value: Accessor<number>
  readonly percent: Accessor<number>
  setValue: (value: number) => void
  increment: (steps?: number) => void
  decrement: (steps?: number) => void
  trackProps: () => Record<string, any>
  thumbProps: () => Record<string, any>
}

export function createSlider(options: SliderOptions = {}): Slider {
  const min = options.min ?? 0
  const max = options.max ?? 100
  const step = options.step ?? 1
  const clamp = (value: number) => Math.min(max, Math.max(min, value))
  const snap = (value: number) => {
    const snapped = Math.round((value - min) / step) * step + min
    return Number(clamp(snapped).toFixed(10))
  }
  const [value, setValueSignal] = createControllableSignal<number>({
    value: options.value,
    defaultValue: snap(options.defaultValue ?? min),
    onChange: options.onValueChange,
  })
  const id = createUniqueId('slider')
  const percent = createMemo(() => (max === min ? 0 : ((value() - min) / (max - min)) * 100))

  const setValue = (next: number) => {
    if (options.disabled?.()) return
    setValueSignal(snap(next))
  }
  const increment = (steps = 1) => setValue(untrack(value) + step * steps)
  const decrement = (steps = 1) => setValue(untrack(value) - step * steps)

  return {
    value,
    percent,
    setValue,
    increment,
    decrement,
    trackProps: () => ({
      id,
      role: 'presentation',
      'data-disabled': options.disabled?.() ? '' : undefined,
      'data-orientation': options.orientation ?? 'horizontal',
    }),
    thumbProps: () => ({
      role: 'slider',
      'aria-valuemin': min,
      'aria-valuemax': max,
      'aria-valuenow': value(),
      'aria-valuetext': options.formatValue ? options.formatValue(value()) : String(value()),
      'aria-orientation': options.orientation ?? 'horizontal',
      'aria-disabled': options.disabled?.() || undefined,
      tabIndex: options.disabled?.() ? -1 : 0,
      'data-value': value(),
      onKeyDown: (event: any) => {
        const big = event.shiftKey ? 10 : 1
        switch (event.key) {
          case 'ArrowRight':
          case 'ArrowUp':
            event.preventDefault?.()
            increment(big)
            break
          case 'ArrowLeft':
          case 'ArrowDown':
            event.preventDefault?.()
            decrement(big)
            break
          case 'Home':
            event.preventDefault?.()
            setValue(min)
            break
          case 'End':
            event.preventDefault?.()
            setValue(max)
            break
          case 'PageUp':
            event.preventDefault?.()
            increment(10)
            break
          case 'PageDown':
            event.preventDefault?.()
            decrement(10)
            break
        }
      },
    }),
  }
}

export interface DisclosureOptions {
  open?: Accessor<boolean>
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
}

export interface Disclosure {
  readonly isOpen: Accessor<boolean>
  open: () => void
  close: () => void
  toggle: () => void
  triggerProps: () => Record<string, any>
  contentProps: () => Record<string, any>
}

export function createDisclosure(options: DisclosureOptions = {}): Disclosure {
  const [isOpen, setOpen] = createControllableSignal<boolean>({
    value: options.open,
    defaultValue: options.defaultOpen ?? false,
    onChange: options.onOpenChange,
  })
  const id = createUniqueId('disclosure')
  return {
    isOpen,
    open: () => setOpen(true),
    close: () => setOpen(false),
    toggle: () => setOpen(!untrack(isOpen)),
    triggerProps: () => ({
      id: `${id}-trigger`,
      'aria-expanded': isOpen(),
      'aria-controls': `${id}-content`,
      'data-state': isOpen() ? 'open' : 'closed',
      onClick: () => setOpen(!untrack(isOpen)),
    }),
    contentProps: () => ({
      id: `${id}-content`,
      role: 'region',
      'aria-labelledby': `${id}-trigger`,
      hidden: !isOpen(),
      'data-state': isOpen() ? 'open' : 'closed',
    }),
  }
}

export interface ProgressOptions {
  value?: Accessor<number | null>
  defaultValue?: number | null
  min?: number
  max?: number
  label?: string
  formatValue?: (value: number) => string
}

export interface Progress {
  readonly value: Accessor<number | null>
  readonly percent: Accessor<number>
  readonly indeterminate: Accessor<boolean>
  setValue: (value: number | null) => void
  rootProps: () => Record<string, any>
  labelProps: () => Record<string, any>
}

export function createProgress(options: ProgressOptions = {}): Progress {
  const min = options.min ?? 0
  const max = options.max ?? 100
  const [value, setValue] = createSignal<number | null>(
    options.value ? options.value() : (options.defaultValue ?? null),
  )
  const indeterminate = createMemo(() => value() === null)
  const percent = createMemo(() => {
    const current = value()
    if (current === null || max === min) return 0
    return Math.min(100, Math.max(0, ((current - min) / (max - min)) * 100))
  })
  const id = createUniqueId('progress')
  return {
    value,
    percent,
    indeterminate,
    setValue,
    rootProps: () => ({
      id,
      role: 'progressbar',
      'aria-valuemin': min,
      'aria-valuemax': max,
      'aria-valuenow': indeterminate() ? undefined : value(),
      'aria-valuetext': indeterminate() ? undefined : options.formatValue ? options.formatValue(value()!) : undefined,
      'aria-label': options.label,
      'data-state': indeterminate() ? 'indeterminate' : percent() >= 100 ? 'complete' : 'loading',
      'data-value': indeterminate() ? undefined : value(),
    }),
    labelProps: () => ({ htmlFor: id }),
  }
}

export interface ComboboxOptions {
  options: Accessor<readonly string[]>
  value?: Accessor<string>
  defaultValue?: string
  onValueChange?: (value: string) => void
  filter?: (option: string, query: string) => boolean
  allowCustom?: boolean
  maxResults?: number
}

export interface Combobox {
  readonly inputValue: Accessor<string>
  readonly isOpen: Accessor<boolean>
  readonly filtered: Accessor<string[]>
  readonly activeIndex: Accessor<number>
  readonly activeOption: Accessor<string | null>
  readonly value: Accessor<string>
  setInputValue: (value: string) => void
  open: () => void
  close: () => void
  moveActive: (delta: number) => void
  select: (index?: number) => string | null
  inputProps: () => Record<string, any>
  listboxProps: () => Record<string, any>
  optionProps: (index: number) => Record<string, any>
}

const defaultFilter = (option: string, query: string) => option.toLowerCase().includes(query.toLowerCase())

/** ARIA combobox with filtering, activedescendant and keyboard navigation. */
export function createCombobox(options: ComboboxOptions): Combobox {
  const [value, setValue] = createControllableSignal<string>({
    value: options.value,
    defaultValue: options.defaultValue ?? '',
    onChange: options.onValueChange,
  })
  const [inputValue, setInputValueSignal] = createSignal(options.defaultValue ?? options.value?.() ?? '')
  const [isOpen, setOpen] = createSignal(false)
  const [activeIndex, setActiveIndex] = createSignal(-1)
  const baseId = createUniqueId('combobox')
  const filter = options.filter ?? defaultFilter

  const filtered = createMemo(() => {
    const query = inputValue()
    const list = options.options().filter((option) => filter(option, query))
    return options.maxResults ? list.slice(0, options.maxResults) : list
  })

  const activeOption = createMemo(() => filtered()[activeIndex()] ?? null)

  const setInputValue = (next: string) => {
    setInputValueSignal(next)
    setActiveIndex(-1)
    if (next) setOpen(true)
    if (options.allowCustom) setValue(next)
  }

  const select = (index?: number): string | null => {
    const target = index ?? activeIndex()
    const option = filtered()[target]
    if (option === undefined) return null
    setValue(option)
    setInputValueSignal(option)
    setOpen(false)
    setActiveIndex(target)
    return option
  }

  const moveActive = (delta: number) => {
    const count = filtered().length
    if (count === 0) return
    setOpen(true)
    setActiveIndex((current) => {
      const next = current + delta
      if (next < 0) return count - 1
      if (next >= count) return 0
      return next
    })
  }

  return {
    inputValue,
    isOpen,
    filtered,
    activeIndex,
    activeOption,
    value,
    setInputValue,
    open: () => setOpen(true),
    close: () => {
      setOpen(false)
      setActiveIndex(-1)
    },
    moveActive,
    select,
    inputProps: () => ({
      id: `${baseId}-input`,
      role: 'combobox',
      'aria-expanded': isOpen(),
      'aria-controls': `${baseId}-listbox`,
      'aria-autocomplete': 'list',
      'aria-activedescendant': activeIndex() >= 0 ? `${baseId}-option-${activeIndex()}` : undefined,
      autocomplete: 'off',
      value: inputValue(),
      onInput: (event: any) => setInputValue(String(event?.target?.value ?? '')),
      onFocus: () => setOpen(true),
      onKeyDown: (event: any) => {
        switch (event.key) {
          case 'ArrowDown':
            event.preventDefault?.()
            moveActive(1)
            break
          case 'ArrowUp':
            event.preventDefault?.()
            moveActive(-1)
            break
          case 'Enter':
            if (untrack(isOpen)) {
              event.preventDefault?.()
              select()
            }
            break
          case 'Escape':
            event.preventDefault?.()
            setOpen(false)
            setActiveIndex(-1)
            break
          case 'Home':
            if (untrack(isOpen)) {
              event.preventDefault?.()
              setActiveIndex(0)
            }
            break
          case 'End':
            if (untrack(isOpen)) {
              event.preventDefault?.()
              setActiveIndex(untrack(filtered).length - 1)
            }
            break
        }
      },
    }),
    listboxProps: () => ({
      id: `${baseId}-listbox`,
      role: 'listbox',
      'aria-labelledby': `${baseId}-input`,
      hidden: !isOpen(),
    }),
    optionProps: (index) => {
      const option = filtered()[index]
      return {
        id: `${baseId}-option-${index}`,
        role: 'option',
        'aria-selected': option === value(),
        'data-highlighted': activeIndex() === index ? '' : undefined,
        onPointerMove: () => setActiveIndex(index),
        onClick: () => select(index),
      }
    },
  }
}

export interface ToastOptions {
  duration?: number
  max?: number
  pauseOnHover?: boolean
}

export interface ToastItem {
  id: string
  title: string
  description?: string
  variant?: 'info' | 'success' | 'error'
  duration?: number
}

export interface Toaster {
  readonly toasts: Accessor<ToastItem[]>
  add: (toast: Omit<ToastItem, 'id'> & { id?: string }) => string
  dismiss: (id: string) => void
  update: (id: string, patch: Partial<Omit<ToastItem, 'id'>>) => void
  clear: () => void
  pause: (id: string) => void
  resume: (id: string) => void
  regionProps: () => Record<string, any>
  toastProps: (id: string) => Record<string, any>
}

/** Toast queue with auto-dismiss, pause/resume and a polite live region. */
export function createToaster(options: ToastOptions = {}): Toaster {
  const [toasts, setToasts] = createSignal<ToastItem[]>([])
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  const remaining = new Map<string, { left: number; startedAt: number }>()
  const max = options.max ?? 5
  let counter = 0

  const clearTimer = (id: string) => {
    const timer = timers.get(id)
    if (timer !== undefined) clearTimeout(timer)
    timers.delete(id)
  }

  const dismiss = (id: string) => {
    clearTimer(id)
    remaining.delete(id)
    setToasts((prev) => prev.filter((toast) => toast.id !== id))
  }

  const startTimer = (id: string, duration: number) => {
    clearTimer(id)
    remaining.set(id, { left: duration, startedAt: Date.now() })
    timers.set(
      id,
      setTimeout(() => dismiss(id), duration),
    )
  }

  const add: Toaster['add'] = (toast) => {
    const id = toast.id ?? `toast-${++counter}`
    const item: ToastItem = { ...toast, id }
    setToasts((prev) => {
      const next = [...prev, item]
      return next.length > max ? next.slice(next.length - max) : next
    })
    const duration = item.duration ?? options.duration ?? 5000
    if (duration > 0) startTimer(id, duration)
    return id
  }

  const pause = (id: string) => {
    const state = remaining.get(id)
    if (!state) return
    clearTimer(id)
    remaining.set(id, { left: Math.max(0, state.left - (Date.now() - state.startedAt)), startedAt: 0 })
  }

  const resume = (id: string) => {
    const state = remaining.get(id)
    if (!state) return
    startTimer(id, state.left)
  }

  const update = (id: string, patch: Partial<Omit<ToastItem, 'id'>>) => {
    setToasts((prev) => prev.map((toast) => (toast.id === id ? { ...toast, ...patch } : toast)))
  }

  if (getOwner()) {
    onCleanup(() => {
      for (const timer of timers.values()) clearTimeout(timer)
      timers.clear()
    })
  }

  return {
    toasts,
    add,
    dismiss,
    update,
    clear: () => {
      for (const id of [...timers.keys()]) clearTimer(id)
      remaining.clear()
      setToasts([])
    },
    pause,
    resume,
    regionProps: () => ({
      role: 'region',
      'aria-live': 'polite',
      'aria-atomic': false,
      'data-count': toasts().length,
    }),
    toastProps: (id) => {
      const toast = toasts().find((entry) => entry.id === id)
      return {
        id,
        role: 'status',
        'aria-live': 'polite',
        'data-state': toast ? 'open' : 'closed',
        'data-variant': toast?.variant ?? 'info',
        onPointerEnter: () => {
          if (options.pauseOnHover !== false) pause(id)
        },
        onPointerLeave: () => {
          if (options.pauseOnHover !== false) resume(id)
        },
      }
    },
  }
}

export interface ListboxOptions {
  items: Accessor<readonly ItemDef[]>
  selectionMode?: 'single' | 'multiple'
  defaultValue?: string[]
  onValueChange?: (ids: string[]) => void
}

export interface Listbox {
  readonly selectedIds: Accessor<string[]>
  readonly activeId: Accessor<string | null>
  select: (id: string) => void
  listProps: () => Record<string, any>
  optionProps: (id: string) => Record<string, any>
}

/** Listbox over the list controller (roving focus + selection + typeahead). */
export function createListbox(options: ListboxOptions): Listbox {
  const list = createList<ItemDef>({
    items: options.items,
    getKey: (item) => item.id,
    getLabel: (item) => item.label,
    isDisabled: (item) => Boolean(item.disabled),
    selectionMode: options.selectionMode ?? 'single',
    defaultSelected: options.defaultValue,
    onSelect: (ids) => options.onValueChange?.(ids),
  })
  const baseId = createUniqueId('listbox')
  return {
    selectedIds: list.selectedKeys,
    activeId: list.activeKey,
    select: (id) => list.select(id, { toggle: (options.selectionMode ?? 'single') === 'multiple' }),
    listProps: () => ({
      id: `${baseId}-list`,
      ...list.getListProps(),
    }),
    optionProps: (id) => {
      const props = list.getItemProps(id)
      const item = options.items().find((entry) => entry.id === id)
      return {
        ...props,
        id: `${baseId}-option-${id}`,
        'aria-disabled': item?.disabled || undefined,
      }
    },
  }
}

/** Reactive count of enabled items. */
export function createEnabledCount(items: Accessor<readonly ItemDef[]>): Accessor<number> {
  return createMemo(() => items().filter((item) => !item.disabled).length)
}
