// Copyright (c) 2026 onelpawarai. All rights reserved.

import { createComputation, createSignal, readSignal, untrack, type Accessor } from './graph.ts'

interface Row<T, U> {
  item: T
  index: Accessor<number>
  setIndex: (value: number) => void
  mapped: U
}

/**
 * Identity-keyed array reconciliation. Rows keep their mapped value (and any
 * DOM state) when the array is reordered; only the index accessor updates.
 */
export function mapArray<T, U>(
  list: Accessor<readonly T[]>,
  mapFn: (item: T, index: Accessor<number>) => U,
  options?: { key?: (item: T, index: number) => unknown; fallback?: () => U },
): Accessor<U[]> {
  const [mapped, setMapped] = createSignal<U[]>([], { equals: false })
  let rows: Row<T, U>[] = []
  const keyFn = options?.key
  createComputation(
    () => {
      const items = list()
      if (!items.length && options?.fallback) {
        rows = []
        setMapped([options.fallback()])
        return
      }
      const pool = new Map<unknown, Row<T, U>[]>()
      for (const row of rows) {
        const key = keyFn ? keyFn(row.item, row.index()) : row.item
        const bucket = pool.get(key)
        if (bucket) bucket.push(row)
        else pool.set(key, [row])
      }
      const nextRows: Row<T, U>[] = []
      const nextMapped: U[] = []
      for (let i = 0; i < items.length; i++) {
        const item = items[i]!
        const key = keyFn ? keyFn(item, i) : item
        const bucket = pool.get(key)
        let row = bucket && bucket.length ? bucket.shift()! : undefined
        if (!row) {
          const [index, setIndex] = createSignal(i)
          row = { item, index, setIndex, mapped: untrack(() => mapFn(item, index)) }
        } else {
          row.item = item
          if (untrack(row.index) !== i) row.setIndex(i)
        }
        nextRows.push(row)
        nextMapped.push(row.mapped)
      }
      rows = nextRows
      setMapped(nextMapped)
    },
    undefined,
    'computed',
    { name: 'mapArray' },
  )
  return () => readSignal((mapped as any).node)
}

/**
 * Position-keyed array reconciliation. Rows are stable by index; item accessors
 * update in place, so item identity changes never re-create the row.
 */
export function indexArray<T, U>(
  list: Accessor<readonly T[]>,
  mapFn: (item: Accessor<T | undefined>, index: number) => U,
): Accessor<U[]> {
  const [mapped, setMapped] = createSignal<U[]>([], { equals: false })
  let rows: { item: Accessor<T | undefined>; setItem: (value: T | undefined) => void; mapped: U }[] = []
  createComputation(
    () => {
      const items = list()
      const nextRows: typeof rows = []
      const nextMapped: U[] = []
      for (let i = 0; i < items.length; i++) {
        let row = rows[i]
        if (!row) {
          const [item, setItem] = createSignal<T | undefined>(items[i])
          row = { item, setItem, mapped: untrack(() => mapFn(item, i)) }
        } else if (untrack(row.item) !== items[i]) {
          row.setItem(items[i])
        }
        nextRows.push(row)
        nextMapped.push(row.mapped)
      }
      rows = nextRows
      setMapped(nextMapped)
    },
    undefined,
    'computed',
    { name: 'indexArray' },
  )
  return () => readSignal((mapped as any).node)
}
