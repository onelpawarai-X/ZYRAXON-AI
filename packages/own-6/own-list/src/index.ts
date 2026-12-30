// Copyright (c) 2026 onelpawarai. All rights reserved.

import { createMemo, createSignal, untrack, type Accessor } from '@zyraxon-ai/own-reactive'

export type SelectionMode = 'single' | 'multiple' | 'none'
export type Orientation = 'vertical' | 'horizontal' | 'both'

export interface KeyLikeEvent {
  key: string
  shiftKey?: boolean
  ctrlKey?: boolean
  metaKey?: boolean
  altKey?: boolean
  preventDefault?: () => void
}

export interface ListOptions<T> {
  items: Accessor<readonly T[]>
  getKey?: (item: T, index: number) => string
  getLabel?: (item: T) => string
  isDisabled?: (item: T) => boolean
  selectionMode?: SelectionMode
  /** Wrap around at the edges (default true). */
  loop?: boolean
  orientation?: Orientation
  /** Enable typeahead search (default true). */
  typeahead?: boolean
  typeaheadTimeout?: number
  defaultSelected?: string[]
  onSelect?: (keys: string[], item: T | null) => void
  onActivate?: (key: string, item: T) => void
  /** PageUp/PageDown step (default 5). */
  pageSize?: number
}

export interface ItemProps {
  id: string
  role: 'option'
  tabIndex: number
  'aria-selected': boolean
  'aria-disabled': boolean
  onKeyDown: (event: KeyLikeEvent) => void
  onClick: (event?: { shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean }) => void
  onFocus: () => void
}

export interface ListProps {
  role: 'listbox'
  tabIndex: number
  'aria-activedescendant': string | undefined
  'aria-multiselectable': boolean
  'aria-orientation': 'vertical' | 'horizontal'
  onKeyDown: (event: KeyLikeEvent) => void
}

export interface VirtualWindowOptions {
  itemHeight: number
  viewportHeight: number | Accessor<number>
  scrollOffset?: number | Accessor<number>
  overscan?: number
}

export interface VirtualWindow<T> {
  start: number
  end: number
  offsetY: number
  totalHeight: number
  items: readonly T[]
}

export interface ListController<T> {
  readonly items: Accessor<readonly T[]>
  readonly activeKey: Accessor<string | null>
  readonly activeIndex: Accessor<number>
  readonly activeItem: Accessor<T | null>
  readonly selectedKeys: Accessor<string[]>
  readonly selectedItems: Accessor<T[]>
  readonly typeaheadBuffer: Accessor<string>
  keys: Accessor<string[]>
  setActiveIndex: (index: number) => void
  setActiveKey: (key: string | null) => void
  move: (delta: number) => void
  next: () => void
  previous: () => void
  first: () => void
  last: () => void
  select: (key: string, options?: { toggle?: boolean; additive?: boolean }) => void
  toggleSelected: (key: string) => void
  selectAll: () => void
  clearSelection: () => void
  isSelected: (key: string) => boolean
  isActive: (key: string) => boolean
  handleKeyDown: (event: KeyLikeEvent) => boolean
  getItemProps: (key: string) => ItemProps
  getListProps: () => ListProps
  virtualWindow: (options: VirtualWindowOptions) => VirtualWindow<T>
}

const read = <T,>(value: T | Accessor<T>): T =>
  typeof value === 'function' ? (value as Accessor<T>)() : value

/**
 * Headless list controller: roving focus, single/multi selection, typeahead,
 * wrapping navigation, ARIA wiring and virtual windowing — all framework-free
 * and driven by accessors.
 */
export function createList<T>(options: ListOptions<T>): ListController<T> {
  const getKey = options.getKey ?? ((item: T, index: number) => String(index))
  const getLabel = options.getLabel ?? ((item: T) => String(item))
  const isDisabled = options.isDisabled ?? (() => false)
  const selectionMode = options.selectionMode ?? 'single'
  const loop = options.loop ?? true
  const orientation = options.orientation ?? 'vertical'
  const typeaheadEnabled = options.typeahead ?? true
  const typeaheadTimeout = options.typeaheadTimeout ?? 500
  const pageSize = options.pageSize ?? 5

  const keys = createMemo(() => options.items().map((item, index) => getKey(item, index)))
  const [activeKey, setActiveKeySignal] = createSignal<string | null>(null)
  const [selectedKeys, setSelectedKeys] = createSignal<string[]>(options.defaultSelected ?? [])
  const [typeaheadBuffer, setTypeaheadBuffer] = createSignal('')
  let typeaheadTimer: ReturnType<typeof setTimeout> | null = null

  const activeIndex = createMemo(() => {
    const key = activeKey()
    if (key === null) return -1
    return keys().indexOf(key)
  })
  const activeItem = createMemo(() => {
    const index = activeIndex()
    return index >= 0 ? (options.items()[index] ?? null) : null
  })
  const selectedItems = createMemo(() => {
    const selected = new Set(selectedKeys())
    return options.items().filter((item, index) => selected.has(getKey(item, index)))
  })

  const enabledIndices = () => {
    const list = options.items()
    const result: number[] = []
    for (let index = 0; index < list.length; index++) {
      if (!isDisabled(list[index]!)) result.push(index)
    }
    return result
  }

  const findEnabled = (from: number, step: number): number => {
    const list = options.items()
    if (!list.length) return -1
    let index = from
    for (let hops = 0; hops < list.length; hops++) {
      index += step
      if (index < 0 || index >= list.length) {
        if (!loop) return -1
        index = index < 0 ? list.length - 1 : 0
      }
      if (!isDisabled(list[index]!)) return index
    }
    return -1
  }

  const setActiveIndex = (index: number) => {
    const list = options.items()
    if (index < 0 || index >= list.length) {
      setActiveKeySignal(null)
      return
    }
    setActiveKeySignal(getKey(list[index]!, index))
  }

  const move = (delta: number) => {
    const list = options.items()
    if (!list.length) return
    const current = activeIndex()
    if (current < 0 && delta < 0) {
      // Nothing is active yet: moving backwards has no target when looping is off.
      if (!loop) return
    }
    const start = current < 0 ? (delta > 0 ? -1 : list.length) : current
    const target = findEnabled(start, delta)
    if (target >= 0) setActiveIndex(target)
  }

  const next = () => move(1)
  const previous = () => move(-1)
  const first = () => {
    const enabled = enabledIndices()
    if (enabled.length) setActiveIndex(enabled[0]!)
  }
  const last = () => {
    const enabled = enabledIndices()
    if (enabled.length) setActiveIndex(enabled[enabled.length - 1]!)
  }

  const commit = (nextKeys: string[]) => {
    setSelectedKeys(nextKeys)
    options.onSelect?.(nextKeys, untrack(activeItem))
  }

  const select = (key: string, selectOptions?: { toggle?: boolean; additive?: boolean }) => {
    if (selectionMode === 'none') return
    const keyList = keys()
    const index = keyList.indexOf(key)
    if (index < 0) return
    const item = options.items()[index]!
    if (isDisabled(item)) return
    setActiveKeySignal(key)
    if (selectionMode === 'single') {
      commit([key])
      return
    }
    const current = selectedKeys()
    const isSelected = current.includes(key)
    if (selectOptions?.toggle) {
      // Toggle semantics: add when absent, remove when present.
      commit(isSelected ? current.filter((value) => value !== key) : [...current, key])
      return
    }
    if (selectOptions?.additive) {
      commit(isSelected ? current : [...current, key])
      return
    }
    commit([key])
  }

  const toggleSelected = (key: string) => {
    if (selectionMode !== 'multiple') return select(key)
    const current = selectedKeys()
    commit(current.includes(key) ? current.filter((value) => value !== key) : [...current, key])
  }

  const selectAll = () => {
    if (selectionMode !== 'multiple') return
    const list = options.items()
    commit(list.filter((item) => !isDisabled(item)).map((item, index) => getKey(item, index)))
  }

  const clearSelection = () => commit([])

  const typeahead = (char: string): boolean => {
    if (!typeaheadEnabled) return false
    if (typeaheadTimer !== null) clearTimeout(typeaheadTimer)
    const buffer = (typeaheadBuffer() + char).toLowerCase()
    setTypeaheadBuffer(buffer)
    typeaheadTimer = setTimeout(() => {
      typeaheadTimer = null
      setTypeaheadBuffer('')
    }, typeaheadTimeout)
    const list = options.items()
    const start = Math.max(0, activeIndex())
    for (let offset = 0; offset < list.length; offset++) {
      const index = (start + offset) % list.length
      const item = list[index]!
      if (isDisabled(item)) continue
      if (getLabel(item).toLowerCase().startsWith(buffer)) {
        setActiveIndex(index)
        return true
      }
    }
    return false
  }

  const handleKeyDown = (event: KeyLikeEvent): boolean => {
    const vertical = orientation !== 'horizontal'
    const horizontal = orientation !== 'vertical'
    const multiple = selectionMode === 'multiple'
    const additive = Boolean(event.ctrlKey || event.metaKey)
    switch (event.key) {
      case 'ArrowDown':
        if (!vertical) return false
        next()
        return true
      case 'ArrowUp':
        if (!vertical) return false
        previous()
        return true
      case 'ArrowRight':
        if (!horizontal) return false
        next()
        return true
      case 'ArrowLeft':
        if (!horizontal) return false
        previous()
        return true
      case 'Home':
        first()
        return true
      case 'End':
        last()
        return true
      case 'PageDown': {
        const enabled = enabledIndices()
        const current = activeIndex()
        const position = enabled.indexOf(current)
        const target = enabled[Math.min(enabled.length - 1, Math.max(0, position + pageSize))]
        if (target !== undefined) setActiveIndex(target)
        return true
      }
      case 'PageUp': {
        const enabled = enabledIndices()
        const current = activeIndex()
        const position = enabled.indexOf(current)
        const target = enabled[Math.max(0, position - pageSize)]
        if (target !== undefined) setActiveIndex(target)
        return true
      }
      case 'Enter':
      case ' ': {
        const key = activeKey()
        if (key === null) return false
        event.preventDefault?.()
        select(key, { toggle: multiple, additive: event.shiftKey && multiple })
        options.onActivate?.(key, options.items()[activeIndex()]!)
        return true
      }
      case 'a':
      case 'A':
        if (multiple && additive) {
          event.preventDefault?.()
          selectAll()
          return true
        }
        return typeahead(event.key)
      case 'Escape':
        clearSelection()
        return true
      default:
        if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
          return typeahead(event.key)
        }
        return false
    }
  }

  const getItemProps = (key: string): ItemProps => ({
    id: `list-item-${key}`,
    role: 'option',
    tabIndex: isActive(key) ? 0 : -1,
    'aria-selected': isSelected(key),
    'aria-disabled': isDisabledItem(key),
    onKeyDown: handleKeyDown,
    onClick: (event) => {
      if (selectionMode === 'multiple' && event && (event.ctrlKey || event.metaKey)) toggleSelected(key)
      else if (selectionMode === 'multiple' && event?.shiftKey) select(key, { additive: true })
      else select(key, { toggle: selectionMode === 'multiple' })
    },
    onFocus: () => setActiveKeySignal(key),
  })

  const isDisabledItem = (key: string): boolean => {
    const index = keys().indexOf(key)
    return index < 0 ? true : isDisabled(options.items()[index]!)
  }

  const isSelected = (key: string) => selectedKeys().includes(key)
  const isActive = (key: string) => activeKey() === key

  const getListProps = (): ListProps => ({
    role: 'listbox',
    tabIndex: 0,
    'aria-activedescendant': activeKey() === null ? undefined : `list-item-${activeKey()}`,
    'aria-multiselectable': selectionMode === 'multiple',
    'aria-orientation': orientation === 'horizontal' ? 'horizontal' : 'vertical',
    onKeyDown: handleKeyDown,
  })

  const virtualWindow = (virtualOptions: VirtualWindowOptions): VirtualWindow<T> => {
    const viewport = read(virtualOptions.viewportHeight)
    const offset = virtualOptions.scrollOffset === undefined ? 0 : read(virtualOptions.scrollOffset)
    const overscan = virtualOptions.overscan ?? 2
    const list = options.items()
    const start = Math.max(0, Math.floor(offset / virtualOptions.itemHeight) - overscan)
    const visibleCount = Math.ceil(viewport / virtualOptions.itemHeight) + overscan * 2
    const end = Math.min(list.length, start + visibleCount)
    return {
      start,
      end,
      offsetY: start * virtualOptions.itemHeight,
      totalHeight: list.length * virtualOptions.itemHeight,
      items: list.slice(start, end),
    }
  }

  return {
    items: options.items,
    activeKey,
    activeIndex,
    activeItem,
    selectedKeys,
    selectedItems,
    typeaheadBuffer,
    keys,
    setActiveIndex,
    setActiveKey: (key) => setActiveKeySignal(key),
    move,
    next,
    previous,
    first,
    last,
    select,
    toggleSelected,
    selectAll,
    clearSelection,
    isSelected,
    isActive,
    handleKeyDown,
    getItemProps,
    getListProps,
    virtualWindow,
  }
}
