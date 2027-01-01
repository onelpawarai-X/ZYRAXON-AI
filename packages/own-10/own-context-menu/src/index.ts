// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Context menu builder for web contents.
 *
 * Replaces `electron-context-menu` with a pure template builder: given the
 * `params` Electron reports for a context-menu event it produces a menu
 * template (labels, roles, enablement, separators, submenus) that can be handed
 * straight to `Menu.buildFromTemplate`.
 */

export interface EditFlags {
  canUndo?: boolean
  canRedo?: boolean
  canCut?: boolean
  canCopy?: boolean
  canPaste?: boolean
  canDelete?: boolean
  canSelectAll?: boolean
  canEditRichly?: boolean
}

export interface ContextMenuParams {
  selectionText?: string
  linkURL?: string
  linkText?: string
  srcURL?: string
  mediaType?: 'none' | 'image' | 'audio' | 'video' | 'canvas' | 'file' | 'plugin'
  isEditable?: boolean
  editFlags?: EditFlags
  misspelledWord?: string
  dictionarySuggestions?: string[]
  x?: number
  y?: number
  frameCharset?: string
}

export type MenuAction =
  | 'undo'
  | 'redo'
  | 'cut'
  | 'copy'
  | 'paste'
  | 'pasteAndMatchStyle'
  | 'delete'
  | 'selectAll'
  | 'copyLink'
  | 'copyImage'
  | 'copyImageAddress'
  | 'openLink'
  | 'openLinkInNewWindow'
  | 'saveImageAs'
  | 'saveLinkAs'
  | 'lookUpSelection'
  | 'searchWithGoogle'
  | 'replaceMisspelling'
  | 'addToDictionary'
  | 'inspectElement'
  | 'custom'

export interface ContextMenuItem {
  label?: string
  type?: 'normal' | 'separator' | 'checkbox'
  role?: string
  enabled?: boolean
  visible?: boolean
  accelerator?: string
  action?: MenuAction
  /** Payload for `replaceMisspelling` (the replacement word). */
  value?: string
  click?: () => void
  submenu?: ContextMenuItem[]
}

export interface ContextMenuLabels {
  copy: string
  copyLink: string
  copyImage: string
  copyImageAddress: string
  copySelection: string
  cut: string
  paste: string
  pasteAndMatchStyle: string
  delete: string
  selectAll: string
  undo: string
  redo: string
  openLink: string
  openLinkInNewWindow: string
  saveImageAs: string
  saveLinkAs: string
  lookUp: string
  searchWithGoogle: string
  addToDictionary: string
  inspectElement: string
}

export const DEFAULT_LABELS: ContextMenuLabels = {
  copy: 'Copy',
  copyLink: 'Copy Link',
  copyImage: 'Copy Image',
  copyImageAddress: 'Copy Image Address',
  copySelection: 'Copy',
  cut: 'Cut',
  paste: 'Paste',
  pasteAndMatchStyle: 'Paste and Match Style',
  delete: 'Delete',
  selectAll: 'Select All',
  undo: 'Undo',
  redo: 'Redo',
  openLink: 'Open Link',
  openLinkInNewWindow: 'Open Link in New Window',
  saveImageAs: 'Save Image As…',
  saveLinkAs: 'Save Link As…',
  lookUp: 'Look Up',
  searchWithGoogle: 'Search with Google',
  addToDictionary: 'Add to Dictionary',
  inspectElement: 'Inspect Element',
}

export interface ContextMenuOptions {
  labels?: Partial<ContextMenuLabels>
  showCopyLink?: boolean
  showCopyImage?: boolean
  showCopyImageAddress?: boolean
  showSaveImageAs?: boolean
  showSaveLinkAs?: boolean
  showLookUpSelection?: boolean
  showSearchWithGoogle?: boolean
  showInspectElement?: boolean
  showPasteAndMatchStyle?: boolean
  /** Only show the menu when this returns true. */
  shouldShowMenu?: (params: ContextMenuParams) => boolean
  /** Items rendered before the generated ones. */
  prepend?: (params: ContextMenuParams) => ContextMenuItem[]
  /** Items rendered after the generated ones. */
  append?: (params: ContextMenuParams) => ContextMenuItem[]
  /** Dispatch hook; receives every action before the item's own `click`. */
  onAction?: (action: MenuAction, params: ContextMenuParams, value?: string) => void
  /** Resolve a label for a role, e.g. to localise. */
  translate?: (label: string, role: string) => string
}

const EDIT_ROLES: { role: string; label: keyof ContextMenuLabels; flag: keyof EditFlags; accelerator: string }[] = [
  { role: 'undo', label: 'undo', flag: 'canUndo', accelerator: 'CmdOrCtrl+Z' },
  { role: 'redo', label: 'redo', flag: 'canRedo', accelerator: 'Shift+CmdOrCtrl+Z' },
  { role: 'cut', label: 'cut', flag: 'canCut', accelerator: 'CmdOrCtrl+X' },
  { role: 'copy', label: 'copy', flag: 'canCopy', accelerator: 'CmdOrCtrl+C' },
  { role: 'paste', label: 'paste', flag: 'canPaste', accelerator: 'CmdOrCtrl+V' },
  { role: 'delete', label: 'delete', flag: 'canDelete', accelerator: '' },
  { role: 'selectAll', label: 'selectAll', flag: 'canSelectAll', accelerator: 'CmdOrCtrl+A' },
]

function separator(): ContextMenuItem {
  return { type: 'separator' }
}

function withAction(item: ContextMenuItem, action: MenuAction, params: ContextMenuParams, options: ContextMenuOptions, value?: string): ContextMenuItem {
  return {
    ...item,
    action,
    value,
    click: () => {
      options.onAction?.(action, params, value)
      item.click?.()
    },
  }
}

/** Build the context menu template for a web contents context-menu event. */
export function buildContextMenu(params: ContextMenuParams, options: ContextMenuOptions = {}): ContextMenuItem[] {
  if (options.shouldShowMenu && !options.shouldShowMenu(params)) return []
  const labels = { ...DEFAULT_LABELS, ...options.labels }
  const translate = (label: string, role: string) => (options.translate ? options.translate(label, role) : label)
  const items: ContextMenuItem[] = []
  const selection = (params.selectionText ?? '').trim()
  const flags = params.editFlags ?? {}
  const suggestions = (params.dictionarySuggestions ?? []).filter((word) => word && word !== params.misspelledWord)

  if (options.prepend) items.push(...options.prepend(params))

  if (suggestions.length > 0) {
    for (const suggestion of suggestions.slice(0, 5)) {
      items.push(
        withAction(
          { label: suggestion },
          'replaceMisspelling',
          params,
          options,
          suggestion,
        ),
      )
    }
    items.push(
      withAction({ label: translate(labels.addToDictionary, 'addToDictionary') }, 'addToDictionary', params, options),
      separator(),
    )
  }

  if (params.linkURL) {
    items.push(
      withAction(
        { label: translate(labels.openLink, 'openLink') },
        'openLink',
        params,
        options,
      ),
      withAction(
        { label: translate(labels.openLinkInNewWindow, 'openLinkInNewWindow') },
        'openLinkInNewWindow',
        params,
        options,
      ),
    )
    if (options.showCopyLink !== false) {
      items.push(withAction({ label: translate(labels.copyLink, 'copyLink') }, 'copyLink', params, options))
    }
    if (options.showSaveLinkAs) {
      items.push(withAction({ label: translate(labels.saveLinkAs, 'saveLinkAs') }, 'saveLinkAs', params, options))
    }
    items.push(separator())
  }

  if (params.mediaType === 'image' && params.srcURL) {
    if (options.showCopyImage !== false) {
      items.push(withAction({ label: translate(labels.copyImage, 'copyImage') }, 'copyImage', params, options))
    }
    if (options.showCopyImageAddress) {
      items.push(
        withAction({ label: translate(labels.copyImageAddress, 'copyImageAddress') }, 'copyImageAddress', params, options),
      )
    }
    if (options.showSaveImageAs) {
      items.push(withAction({ label: translate(labels.saveImageAs, 'saveImageAs') }, 'saveImageAs', params, options))
    }
    items.push(separator())
  }

  if (params.isEditable) {
    for (const entry of EDIT_ROLES) {
      const enabled = flags[entry.flag] !== false
      if (entry.role === 'copy' && selection.length === 0) continue
      items.push(
        withAction(
          {
            label: translate(labels[entry.label], entry.role),
            role: entry.role,
            accelerator: entry.accelerator || undefined,
            enabled,
          },
          entry.role as MenuAction,
          params,
          options,
        ),
      )
      if (entry.role === 'paste' && options.showPasteAndMatchStyle) {
        items.push(
          withAction(
            { label: translate(labels.pasteAndMatchStyle, 'pasteAndMatchStyle'), role: 'pasteAndMatchStyle' },
            'pasteAndMatchStyle',
            params,
            options,
          ),
        )
      }
    }
    items.push(separator())
  } else if (selection.length > 0) {
    items.push(
      withAction({ label: translate(labels.copySelection, 'copy'), role: 'copy', accelerator: 'CmdOrCtrl+C' }, 'copy', params, options),
      separator(),
    )
  }

  if (selection.length > 0 && options.showLookUpSelection !== false) {
    items.push(withAction({ label: translate(labels.lookUp, 'lookUpSelection') }, 'lookUpSelection', params, options))
  }
  if (selection.length > 0 && options.showSearchWithGoogle !== false) {
    items.push(
      withAction({ label: translate(labels.searchWithGoogle, 'searchWithGoogle') }, 'searchWithGoogle', params, options),
    )
  }
  if (selection.length > 0 && options.showLookUpSelection !== false) items.push(separator())

  if (options.showInspectElement) {
    items.push(
      withAction(
        { label: translate(labels.inspectElement, 'inspectElement') },
        'inspectElement',
        params,
        options,
      ),
    )
  }

  if (options.append) items.push(...options.append(params))

  return normalize(items)
}

/** Drop duplicate/leading/trailing separators and merge adjacent ones. */
export function normalize(items: ContextMenuItem[]): ContextMenuItem[] {
  const result: ContextMenuItem[] = []
  for (const item of items) {
    if (item.visible === false) continue
    if (item.type === 'separator') {
      if (result.length === 0 || result[result.length - 1]!.type === 'separator') continue
    }
    result.push(item)
  }
  while (result.length > 0 && result[result.length - 1]!.type === 'separator') result.pop()
  return result
}

/** Convenience: click the item that matches an action. */
export function triggerAction(items: ContextMenuItem[], action: MenuAction): boolean {
  const item = items.find((entry) => entry.action === action)
  if (!item?.click) return false
  item.click()
  return true
}
