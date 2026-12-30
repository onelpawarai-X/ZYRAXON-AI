// Copyright (c) 2026 onelpawarai. All rights reserved.

import { createComputation, createSignal, getOwner, onCleanup, untrack, type Accessor } from '@zyraxon-ai/own-reactive'
import type { EventTargetLike } from '@zyraxon-ai/own-event-listener'
import { createList, type ListOptions } from '@zyraxon-ai/own-list'
import {
  createControllableSignal,
  createDismissable,
  createFocusTrap,
  createUniqueId,
  type FocusEnvironment,
} from './utils.ts'

export interface DialogOptions {
  open?: Accessor<boolean>
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  modal?: boolean
  closeOnEscape?: boolean
  closeOnOutside?: boolean
  restoreFocus?: boolean
  environment?: FocusEnvironment
  target?: EventTargetLike | null
  getTrigger?: () => any
}

export interface Dialog {
  readonly isOpen: Accessor<boolean>
  open: () => void
  close: () => void
  toggle: () => void
  setContentRef: (element: any) => void
  contentProps: () => Record<string, any>
  overlayProps: () => Record<string, any>
  triggerProps: () => Record<string, any>
  titleProps: () => Record<string, any>
  descriptionProps: () => Record<string, any>
  closeButtonProps: () => Record<string, any>
}

/** Modal/non-modal dialog with focus trap, dismissal and ARIA wiring. */
export function createDialog(options: DialogOptions = {}): Dialog {
  const [isOpen, setOpen] = createControllableSignal<boolean>({
    value: options.open,
    defaultValue: options.defaultOpen ?? false,
    onChange: options.onOpenChange,
  })
  const titleId = createUniqueId('dialog-title')
  const descriptionId = createUniqueId('dialog-description')
  const contentId = createUniqueId('dialog-content')
  const [content, setContent] = createSignal<any>(null)
  const modal = options.modal ?? true

  const close = () => {
    if (!untrack(isOpen)) return
    setOpen(false)
  }
  const open = () => {
    if (untrack(isOpen)) return
    setOpen(true)
  }

  const trap = createFocusTrap({
    container: () => content(),
    enabled: () => untrack(isOpen) && modal,
    environment: options.environment,
    restoreFocus: options.restoreFocus,
    onEscape: () => {
      if (options.closeOnEscape !== false) close()
    },
    target: options.target ?? null,
  })

  createDismissable({
    enabled: () => untrack(isOpen),
    onDismiss: (reason) => {
      if (reason === 'escape' && options.closeOnEscape === false) return
      if (reason === 'outside' && options.closeOnOutside === false) return
      close()
    },
    elements: () => [content(), options.getTrigger?.()],
    target: options.target ?? null,
  })

  createComputation(
    () => {
      if (isOpen()) trap.activate()
      else trap.deactivate()
    },
    undefined,
    'computed',
    { name: 'dialog-trap' },
  )

  if (getOwner()) onCleanup(() => trap.deactivate())

  return {
    isOpen,
    open,
    close,
    toggle: () => (untrack(isOpen) ? close() : open()),
    setContentRef: (element) => setContent(element),
    contentProps: () => ({
      id: contentId,
      role: 'dialog',
      'aria-modal': modal,
      'aria-labelledby': titleId,
      'aria-describedby': descriptionId,
      'data-state': isOpen() ? 'open' : 'closed',
      tabIndex: -1,
      onKeyDown: (event: any) => {
        if (trap.handleKeyDown(event)) return
        if (event.key === 'Escape' && options.closeOnEscape !== false) {
          event.preventDefault?.()
          close()
        }
      },
    }),
    overlayProps: () => ({
      'data-state': isOpen() ? 'open' : 'closed',
      'aria-hidden': true,
      onClick: () => {
        if (options.closeOnOutside !== false) close()
      },
    }),
    triggerProps: () => ({
      'aria-haspopup': 'dialog',
      'aria-expanded': isOpen(),
      'aria-controls': contentId,
      'data-state': isOpen() ? 'open' : 'closed',
      onClick: () => open(),
    }),
    titleProps: () => ({ id: titleId }),
    descriptionProps: () => ({ id: descriptionId }),
    closeButtonProps: () => ({
      'aria-label': 'Close dialog',
      onClick: () => close(),
    }),
  }
}

export type Placement = 'top' | 'bottom' | 'left' | 'right'

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface PlacementResult {
  placement: Placement
  x: number
  y: number
}

/** Pure placement math with optional flipping when space runs out. */
export function computePlacement(
  anchor: Rect,
  content: { width: number; height: number },
  options?: { placement?: Placement; offset?: number; flip?: boolean; viewport?: { width: number; height: number } },
): PlacementResult {
  const offset = options?.offset ?? 8
  const flip = options?.flip ?? true
  const viewport = options?.viewport
  let placement = options?.placement ?? 'bottom'
  const fits = (candidate: Placement): boolean => {
    if (!viewport) return true
    switch (candidate) {
      case 'bottom':
        return anchor.y + anchor.height + offset + content.height <= viewport.height
      case 'top':
        return anchor.y - offset - content.height >= 0
      case 'right':
        return anchor.x + anchor.width + offset + content.width <= viewport.width
      case 'left':
        return anchor.x - offset - content.width >= 0
    }
  }
  if (flip && !fits(placement)) {
    const opposite: Record<Placement, Placement> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' }
    if (fits(opposite[placement])) placement = opposite[placement]
  }
  const centerX = anchor.x + anchor.width / 2 - content.width / 2
  const centerY = anchor.y + anchor.height / 2 - content.height / 2
  switch (placement) {
    case 'bottom':
      return { placement, x: centerX, y: anchor.y + anchor.height + offset }
    case 'top':
      return { placement, x: centerX, y: anchor.y - offset - content.height }
    case 'right':
      return { placement, x: anchor.x + anchor.width + offset, y: centerY }
    case 'left':
      return { placement, x: anchor.x - offset - content.width, y: centerY }
  }
}

export interface PopoverOptions {
  open?: Accessor<boolean>
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  placement?: Placement
  offset?: number
  closeOnEscape?: boolean
  closeOnOutside?: boolean
  target?: EventTargetLike | null
}

export interface Popover {
  readonly isOpen: Accessor<boolean>
  readonly placement: Accessor<Placement>
  open: () => void
  close: () => void
  toggle: () => void
  setTriggerRef: (element: any) => void
  setContentRef: (element: any) => void
  /** Recompute coordinates from the trigger/content rects. */
  reposition: () => PlacementResult | null
  readonly coordinates: Accessor<PlacementResult | null>
  triggerProps: () => Record<string, any>
  contentProps: () => Record<string, any>
  arrowProps: () => Record<string, any>
}

/** Anchored, dismissable popover with flip-aware placement. */
export function createPopover(options: PopoverOptions = {}): Popover {
  const [isOpen, setOpen] = createControllableSignal<boolean>({
    value: options.open,
    defaultValue: options.defaultOpen ?? false,
    onChange: options.onOpenChange,
  })
  const contentId = createUniqueId('popover')
  const [trigger, setTrigger] = createSignal<any>(null)
  const [content, setContent] = createSignal<any>(null)
  const [coordinates, setCoordinates] = createSignal<PlacementResult | null>(null)
  const [placement, setPlacement] = createSignal<Placement>(options.placement ?? 'bottom')

  const reposition = (): PlacementResult | null => {
    const anchorElement = trigger()
    const contentElement = content()
    if (!anchorElement || !contentElement) return null
    const anchorRect = anchorElement.getBoundingClientRect?.() ?? { x: 0, y: 0, width: 0, height: 0 }
    const contentRect = contentElement.getBoundingClientRect?.() ?? { width: 0, height: 0 }
    const result = computePlacement(anchorRect, contentRect, {
      placement: options.placement,
      offset: options.offset,
    })
    setCoordinates(result)
    setPlacement(result.placement)
    return result
  }

  const close = () => {
    if (untrack(isOpen)) setOpen(false)
  }
  const open = () => {
    if (!untrack(isOpen)) setOpen(true)
    reposition()
  }

  createDismissable({
    enabled: () => untrack(isOpen),
    onDismiss: (reason) => {
      if (reason === 'escape' && options.closeOnEscape === false) return
      if (reason === 'outside' && options.closeOnOutside === false) return
      close()
    },
    elements: () => [content(), trigger()],
    target: options.target ?? null,
  })

  return {
    isOpen,
    placement,
    open,
    close,
    toggle: () => (untrack(isOpen) ? close() : open()),
    setTriggerRef: (element) => setTrigger(element),
    setContentRef: (element) => setContent(element),
    reposition,
    coordinates,
    triggerProps: () => ({
      'aria-haspopup': 'dialog',
      'aria-expanded': isOpen(),
      'aria-controls': contentId,
      'data-state': isOpen() ? 'open' : 'closed',
      onClick: () => (untrack(isOpen) ? close() : open()),
    }),
    contentProps: () => ({
      id: contentId,
      role: 'dialog',
      'data-state': isOpen() ? 'open' : 'closed',
      'data-placement': placement(),
      tabIndex: -1,
      onKeyDown: (event: any) => {
        if (event.key === 'Escape' && options.closeOnEscape !== false) {
          event.preventDefault?.()
          close()
        }
      },
    }),
    arrowProps: () => ({
      'data-placement': placement(),
      'aria-hidden': true,
    }),
  }
}

export interface TooltipOptions {
  delay?: number
  closeDelay?: number
  disableHoverableContent?: boolean
}

export interface Tooltip {
  readonly isOpen: Accessor<boolean>
  open: () => void
  close: () => void
  triggerProps: () => Record<string, any>
  contentProps: () => Record<string, any>
}

/** Hover/focus tooltip with open and close delays. */
export function createTooltip(options: TooltipOptions = {}): Tooltip {
  const [isOpen, setOpen] = createSignal(false)
  const id = createUniqueId('tooltip')
  const delay = options.delay ?? 300
  const closeDelay = options.closeDelay ?? 100
  let timer: ReturnType<typeof setTimeout> | null = null

  const clear = () => {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }
  const open = () => {
    clear()
    timer = setTimeout(() => setOpen(true), delay)
  }
  const close = () => {
    clear()
    timer = setTimeout(() => setOpen(false), closeDelay)
  }
  if (getOwner()) onCleanup(clear)

  return {
    isOpen,
    open,
    close,
    triggerProps: () => ({
      'aria-describedby': isOpen() ? id : undefined,
      'data-state': isOpen() ? 'open' : 'closed',
      onPointerEnter: open,
      onPointerLeave: close,
      onFocus: () => {
        clear()
        setOpen(true)
      },
      onBlur: close,
      onKeyDown: (event: any) => {
        if (event.key === 'Escape') {
          event.preventDefault?.()
          clear()
          setOpen(false)
        }
      },
    }),
    contentProps: () => ({
      id,
      role: 'tooltip',
      'data-state': isOpen() ? 'open' : 'closed',
    }),
  }
}

export type MenuItem<T> = T & { id: string; label: string; disabled?: boolean; group?: string }

export interface MenuOptions<T> {
  items: Accessor<readonly MenuItem<T>[]>
  selectionMode?: 'single' | 'multiple' | 'none'
  defaultSelected?: string[]
  onSelect?: (ids: string[], item: MenuItem<T> | null) => void
  onClose?: () => void
  typeahead?: boolean
}

export interface Menu<T> {
  readonly isOpen: Accessor<boolean>
  readonly activeId: Accessor<string | null>
  readonly selectedIds: Accessor<string[]>
  open: () => void
  close: () => void
  toggle: () => void
  setActive: (id: string) => void
  triggerProps: () => Record<string, any>
  menuProps: () => Record<string, any>
  itemProps: (id: string) => Record<string, any>
  separatorProps: () => Record<string, any>
}

/** Menu built on the list controller: roving focus, typeahead and selection. */
export function createMenu<T = Record<string, unknown>>(options: MenuOptions<T>): Menu<T> {
  const [isOpen, setOpen] = createSignal(false)
  const id = createUniqueId('menu')

  const list = createList<MenuItem<T>>({
    items: options.items,
    getKey: (item) => item.id,
    getLabel: (item) => item.label,
    isDisabled: (item) => Boolean(item.disabled),
    selectionMode: options.selectionMode ?? 'none',
    defaultSelected: options.defaultSelected,
    typeahead: options.typeahead ?? true,
    onSelect: (ids, item) => {
      options.onSelect?.(ids, item)
      if ((options.selectionMode ?? 'none') !== 'multiple') close()
    },
    onActivate: (id, item) => {
      options.onSelect?.([id], item)
      close()
    },
  } satisfies Partial<ListOptions<MenuItem<T>>> as ListOptions<MenuItem<T>>)

  const open = () => {
    setOpen(true)
    list.first()
  }
  const close = () => {
    if (!untrack(isOpen)) return
    setOpen(false)
    options.onClose?.()
  }

  return {
    isOpen,
    activeId: list.activeKey,
    selectedIds: list.selectedKeys,
    open,
    close,
    toggle: () => (untrack(isOpen) ? close() : open()),
    setActive: (itemId) => list.setActiveKey(itemId),
    triggerProps: () => ({
      id: `${id}-trigger`,
      'aria-haspopup': 'menu',
      'aria-expanded': isOpen(),
      'aria-controls': `${id}-content`,
      'data-state': isOpen() ? 'open' : 'closed',
      onClick: () => (untrack(isOpen) ? close() : open()),
      onKeyDown: (event: any) => {
        if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
          event.preventDefault?.()
          if (!untrack(isOpen)) open()
          else list.next()
        }
        if (event.key === 'ArrowUp') {
          event.preventDefault?.()
          if (!untrack(isOpen)) open()
          else list.previous()
        }
        if (event.key === 'Escape') close()
      },
    }),
    menuProps: () => ({
      id: `${id}-content`,
      role: 'menu',
      'aria-labelledby': `${id}-trigger`,
      'data-state': isOpen() ? 'open' : 'closed',
      tabIndex: -1,
      onKeyDown: (event: any) => {
        if (event.key === 'Escape') {
          event.preventDefault?.()
          close()
          return
        }
        if (event.key === 'Tab') {
          close()
          return
        }
        list.handleKeyDown(event)
      },
    }),
    itemProps: (itemId) => {
      const base = list.getItemProps(itemId)
      const item = options.items().find((entry) => entry.id === itemId)
      return {
        id: base.id,
        role: (options.selectionMode ?? 'none') === 'multiple' ? 'menuitemcheckbox' : 'menuitem',
        tabIndex: base.tabIndex,
        'aria-checked': (options.selectionMode ?? 'none') === 'none' ? undefined : base['aria-selected'],
        'aria-disabled': base['aria-disabled'] || undefined,
        'data-disabled': item?.disabled ? '' : undefined,
        onKeyDown: base.onKeyDown,
        onFocus: base.onFocus,
        onClick: () => {
          if (!item || item.disabled) return
          if ((options.selectionMode ?? 'none') === 'none') {
            options.onSelect?.([itemId], item)
            close()
            return
          }
          base.onClick()
        },
        onPointerMove: () => list.setActiveKey(itemId),
      }
    },
    separatorProps: () => ({ role: 'separator', 'aria-orientation': 'horizontal' }),
  }
}
