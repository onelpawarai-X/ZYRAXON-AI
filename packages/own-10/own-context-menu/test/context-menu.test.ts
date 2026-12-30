// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import {
  DEFAULT_LABELS,
  buildContextMenu,
  normalize,
  triggerAction,
  type ContextMenuItem,
  type ContextMenuParams,
} from '../src/index.ts'

const actions = (items: ContextMenuItem[]) => items.filter((item) => item.action).map((item) => item.action)
const labels = (items: ContextMenuItem[]) => items.filter((item) => item.label).map((item) => item.label)

describe('selection menus', () => {
  test('offers copy, lookup and search for a plain selection', () => {
    const items = buildContextMenu({ selectionText: 'hello world' })
    expect(actions(items)).toEqual(['copy', 'lookUpSelection', 'searchWithGoogle'])
    expect(labels(items)).toEqual(['Copy', 'Look Up', 'Search with Google'])
    expect(items.filter((item) => item.type === 'separator')).toHaveLength(1)
  })

  test('ignores whitespace-only selections', () => {
    expect(actions(buildContextMenu({ selectionText: '   ' }))).toEqual([])
  })

  test('honours label overrides and translation', () => {
    const items = buildContextMenu(
      { selectionText: 'x' },
      { labels: { copySelection: 'Kopieren' }, translate: (label, role) => (role === 'searchWithGoogle' ? 'Suchen' : label) },
    )
    expect(labels(items)).toEqual(['Kopieren', 'Look Up', 'Suchen'])
  })
})

describe('link menus', () => {
  test('includes open, copy and optional save items', () => {
    const items = buildContextMenu(
      { linkURL: 'https://example.com', linkText: 'Example' },
      { showSaveLinkAs: true },
    )
    expect(actions(items)).toEqual(['openLink', 'openLinkInNewWindow', 'copyLink', 'saveLinkAs'])
    expect(items[0]!.label).toBe('Open Link')
  })

  test('can hide copy link', () => {
    const items = buildContextMenu({ linkURL: 'https://example.com' }, { showCopyLink: false })
    expect(actions(items)).toEqual(['openLink', 'openLinkInNewWindow'])
  })
})

describe('image menus', () => {
  test('includes image actions with separators', () => {
    const items = buildContextMenu(
      { mediaType: 'image', srcURL: 'https://example.com/a.png' },
      { showCopyImageAddress: true, showSaveImageAs: true },
    )
    expect(actions(items)).toEqual(['copyImage', 'copyImageAddress', 'saveImageAs'])
    expect(items.at(-1)!.type).not.toBe('separator')
  })
})

describe('editable fields', () => {
  test('renders edit roles with accelerator and enablement', () => {
    const items = buildContextMenu({
      isEditable: true,
      selectionText: 'abc',
      editFlags: { canUndo: false, canPaste: false },
    })
    const undo = items.find((item) => item.role === 'undo')!
    expect(undo.enabled).toBe(false)
    expect(undo.accelerator).toBe('CmdOrCtrl+Z')
    expect(items.find((item) => item.role === 'paste')!.enabled).toBe(false)
    expect(actions(items)).toContain('selectAll')
  })

  test('skips copy when there is no selection', () => {
    const items = buildContextMenu({ isEditable: true })
    expect(items.some((item) => item.role === 'copy')).toBe(false)
  })

  test('offers spelling suggestions and add-to-dictionary', () => {
    const items = buildContextMenu({
      isEditable: true,
      misspelledWord: 'teh',
      dictionarySuggestions: ['the', 'tea', 'teh'],
    })
    expect(labels(items).slice(0, 2)).toEqual(['the', 'tea'])
    expect(actions(items).slice(0, 2)).toEqual(['replaceMisspelling', 'replaceMisspelling'])
    expect(actions(items)).toContain('addToDictionary')
    expect(items[0]!.value).toBe('the')
  })

  test('supports paste-and-match-style', () => {
    const items = buildContextMenu({ isEditable: true }, { showPasteAndMatchStyle: true })
    expect(actions(items)).toContain('pasteAndMatchStyle')
  })
})

describe('composition', () => {
  test('prepend and append extend the template', () => {
    const items = buildContextMenu(
      { selectionText: 'x' },
      {
        prepend: () => [{ label: 'Top' }],
        append: () => [{ label: 'Bottom' }, { type: 'separator' }],
      },
    )
    expect(items[0]!.label).toBe('Top')
    expect(items.at(-1)!.label).toBe('Bottom')
  })

  test('shouldShowMenu can suppress the menu', () => {
    expect(buildContextMenu({ selectionText: 'x' }, { shouldShowMenu: () => false })).toEqual([])
  })

  test('inspect element is opt-in', () => {
    expect(actions(buildContextMenu({ selectionText: 'x' }))).not.toContain('inspectElement')
    expect(actions(buildContextMenu({ selectionText: 'x' }, { showInspectElement: true }))).toContain('inspectElement')
  })

  test('dispatches actions through onAction and click', () => {
    const seen: string[] = []
    const items = buildContextMenu(
      { selectionText: 'x' },
      { onAction: (action) => seen.push(action) },
    )
    expect(triggerAction(items, 'copy')).toBe(true)
    expect(triggerAction(items, 'openLink')).toBe(false)
    expect(seen).toEqual(['copy'])
  })

  test('normalize drops leading, trailing and duplicate separators', () => {
    const items = normalize([
      { type: 'separator' },
      { label: 'A' },
      { type: 'separator' },
      { type: 'separator' },
      { label: 'B' },
      { type: 'separator' },
      { label: 'hidden', visible: false },
    ])
    expect(items.map((item) => item.label ?? item.type)).toEqual(['A', 'separator', 'B'])
  })

  test('default labels cover every action used', () => {
    expect(Object.keys(DEFAULT_LABELS)).toContain('pasteAndMatchStyle')
    expect(DEFAULT_LABELS.addToDictionary).toBe('Add to Dictionary')
  })

  test('custom params are passed to hooks', () => {
    const params: ContextMenuParams = { selectionText: 'abc', x: 10, y: 20 }
    let captured: ContextMenuParams | undefined
    buildContextMenu(params, { prepend: (value) => ((captured = value), []) })
    expect(captured).toBe(params)
  })
})
