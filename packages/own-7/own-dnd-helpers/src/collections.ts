// Copyright (c) 2026 onelpawarai. All rights reserved.

export function clampIndex(index: number, length: number): number {
  if (length <= 0) return 0
  return Math.min(Math.max(0, index), length - 1)
}

export function arrayMove<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items]
  if (from === to) return next
  const [item] = next.splice(from, 1)
  if (item === undefined) return next
  next.splice(clampIndex(to, next.length + 1), 0, item)
  return next
}

/** Inserts an item at `index`, clamped to the array bounds. */
export function insertAt<T>(items: readonly T[], index: number, item: T): T[] {
  const next = [...items]
  next.splice(Math.min(Math.max(0, index), next.length), 0, item)
  return next
}

export function removeAt<T>(items: readonly T[], index: number): T[] {
  return items.filter((_item, current) => current !== index)
}

export function replaceAt<T>(items: readonly T[], index: number, item: T): T[] {
  return items.map((current, position) => (position === index ? item : current))
}

export function swap<T>(items: readonly T[], a: number, b: number): T[] {
  if (a === b || a < 0 || b < 0 || a >= items.length || b >= items.length) return [...items]
  const next = [...items]
  const first = next[a]!
  const second = next[b]!
  next[a] = second
  next[b] = first
  return next
}

/** Returns a copy of the array with the item moved to the target index. */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  return arrayMove(items, from, to)
}

/** `arrayMove` semantics used by sortable lists: insert before the over index. */
export function applySortableMove<T>(items: readonly T[], activeIndex: number, overIndex: number): T[] {
  return arrayMove(items, activeIndex, overIndex)
}

export interface ContainerLocation {
  container: string
  index: number
}

export type Containers<T> = Record<string, readonly T[]>

/**
 * Moves an item between (or within) named containers. When the move happens inside
 * the same container and moves forward, the destination index shifts by one because
 * the item is removed before insertion.
 */
export function moveBetweenContainers<T>(
  containers: Containers<T>,
  from: ContainerLocation,
  to: ContainerLocation,
): Record<string, T[]> {
  const source = containers[from.container]
  const target = containers[to.container]
  if (!source || !target) throw new Error(`Unknown container in move: ${!source ? from.container : to.container}`)
  const item = source[from.index]
  if (item === undefined) throw new Error(`No item at index ${from.index} in container ${from.container}`)
  const next: Record<string, T[]> = {}
  for (const [key, values] of Object.entries(containers)) next[key] = [...values]
  next[from.container]!.splice(from.index, 1)
  const insertIndex = from.container === to.container && from.index < to.index ? to.index - 1 : to.index
  next[to.container]!.splice(Math.min(Math.max(0, insertIndex), next[to.container]!.length), 0, item)
  return next
}

export function moveWithinContainer<T>(items: readonly T[], from: number, to: number): T[] {
  return arrayMove(items, from, to)
}

export function findContainerOf<T>(containers: Containers<T>, index: number): string | undefined {
  for (const [key, values] of Object.entries(containers)) if (index >= 0 && index < values.length) return key
  return undefined
}

export interface FlatContainerItem<T> {
  item: T
  container: string
  index: number
}

export function flattenContainers<T>(containers: Containers<T>, order?: readonly string[]): FlatContainerItem<T>[] {
  const keys = order ?? Object.keys(containers)
  const output: FlatContainerItem<T>[] = []
  for (const key of keys) {
    const values = containers[key] ?? []
    values.forEach((item, index) => output.push({ item, container: key, index }))
  }
  return output
}

/** Splits a flat list into rows for grid sortables. */
export function toRows<T>(items: readonly T[], columns: number): T[][] {
  const rows: T[][] = []
  const width = Math.max(1, columns)
  for (let i = 0; i < items.length; i += width) rows.push(items.slice(i, i + width))
  return rows
}

/** Reorders a nested structure described by parent ids. */
export function moveInHierarchy<T extends { id: string; parentId?: string | null }>(
  items: readonly T[],
  id: string,
  parentId: string | null,
  index?: number,
): T[] {
  const moved = items.map((item) => (item.id === id ? { ...item, parentId } : item))
  if (index === undefined) return moved
  const siblings = moved.filter((item) => (item.parentId ?? null) === parentId && item.id !== id)
  const reordered = insertAt(
    siblings,
    index,
    moved.find((item) => item.id === id)!,
  ).map((item) => item.id)
  const order = new Map(reordered.map((itemId, position) => [itemId, position]))
  return moved
    .map((item) => (order.has(item.id) ? item : item))
    .sort((a, b) => {
      if ((a.parentId ?? null) !== parentId || (b.parentId ?? null) !== parentId) return 0
      return (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0)
    })
}
