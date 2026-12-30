// Copyright (c) 2026 onelpawarai. All rights reserved.

import {
  batch,
  createSignal,
  readSignal,
  untrack,
  writeSignal,
  type SignalNode,
} from './graph.ts'

type Key = string | number | symbol

export const RAW = Symbol('own-reactive.store.raw')
const PRODUCE = Symbol('own-reactive.store.produce')
const RECONCILE = Symbol('own-reactive.store.reconcile')

const ARRAY_MUTATORS = new Set([
  'push',
  'pop',
  'shift',
  'unshift',
  'splice',
  'sort',
  'reverse',
  'fill',
  'copyWithin',
])

export function isWrappable(value: unknown): value is object {
  if (value === null || typeof value !== 'object') return false
  if (Array.isArray(value)) return true
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

/** Proxy keys arrive as strings; array indices must stay numeric for signals. */
function normalizeKey(key: Key): Key {
  if (typeof key !== 'string' || key === '') return key
  const index = Number(key)
  return Number.isInteger(index) && index >= 0 && String(index) === key ? index : key
}

interface Meta {
  raw: any
  keys: Map<Key, SignalNode<any>>
  children: Map<Key, Meta>
  proxy: any
  parent: Meta | null
  key: Key | null
  mutable: boolean
}

function createMeta(raw: any, parent: Meta | null, key: Key | null, mutable: boolean): Meta {
  const meta: Meta = { raw, keys: new Map(), children: new Map(), proxy: null, parent, key, mutable }
  meta.proxy = new Proxy(raw, handler(meta))
  return meta
}

function handler(meta: Meta): ProxyHandler<any> {
  return {
    get(target, key, receiver) {
      if (key === RAW) return meta.raw
      if (typeof key === 'symbol') {
        const value = meta.raw[key]
        return typeof value === 'function' ? value.bind(meta.proxy) : value
      }
      if (Array.isArray(meta.raw) && ARRAY_MUTATORS.has(key)) {
        return (...args: any[]) => mutateArray(meta, key as string, args)
      }
      const prop = normalizeKey(key)
      const signal = keySignal(meta, prop)
      const value = readSignal(signal)
      if (isWrappable(value)) {
        let child = meta.children.get(prop)
        if (!child || child.raw !== value) {
          child = createMeta(value, meta, prop, meta.mutable)
          meta.children.set(prop, child)
        }
        return child.proxy
      }
      return value
    },
    set(_target, key, value) {
      if (typeof key === 'symbol') return Reflect.set(meta.raw, key, value)
      writeKey(meta, normalizeKey(key), value)
      return true
    },
    deleteProperty(_target, key) {
      if (typeof key === 'symbol') return Reflect.deleteProperty(meta.raw, key)
      const prop = normalizeKey(key)
      delete meta.raw[prop]
      const signal = meta.keys.get(prop)
      if (signal) writeSignal(signal, undefined)
      meta.children.delete(prop)
      return true
    },
    has(_target, key) {
      return key === RAW ? true : key in meta.raw
    },
    ownKeys() {
      return Reflect.ownKeys(meta.raw)
    },
    getOwnPropertyDescriptor(target, key) {
      const descriptor = Reflect.getOwnPropertyDescriptor(meta.raw, key)
      if (!descriptor) return undefined
      // Proxy invariants: descriptors must match the target when it is the same
      // object (array `length` is non-configurable), and must stay configurable
      // when the raw object was swapped out from under the target.
      if (target === meta.raw || !Reflect.isExtensible(target)) return descriptor
      return {
        value: descriptor.value,
        enumerable: descriptor.enumerable ?? true,
        writable: descriptor.writable ?? true,
        configurable: true,
      }
    },
  }
}

function keySignal(meta: Meta, key: Key): SignalNode<any> {
  let signal = meta.keys.get(key)
  if (!signal) {
    const [read] = createSignal(meta.raw[key], { name: String(key) })
    signal = (read as any).node as SignalNode<any>
    meta.keys.set(key, signal)
  }
  return signal
}

function getChildMeta(meta: Meta, key: Key): Meta {
  const value = meta.raw[key]
  let child = meta.children.get(key)
  if (!child || child.raw !== value) {
    child = createMeta(isWrappable(value) ? value : {}, meta, key, meta.mutable)
    meta.children.set(key, child)
  }
  return child
}

function writeKey(meta: Meta, key: Key, value: any): void {
  const raw = meta.raw
  const previous = raw[key]
  if (previous === value) return
  raw[key] = value
  const signal = meta.keys.get(key)
  if (signal) writeSignal(signal, value)
  else if (value !== undefined) {
    const [read] = createSignal(value, { name: String(key) })
    meta.keys.set(key, (read as any).node as SignalNode<any>)
  }
  const child = meta.children.get(key)
  if (child) {
    if (isWrappable(value)) replaceRaw(child, value)
    else meta.children.delete(key)
  }
  if (Array.isArray(raw)) {
    if (typeof key === 'number' && key >= raw.length - 1) syncLength(meta)
    else if (key === 'length') syncLength(meta)
  }
}

function syncLength(meta: Meta): void {
  const signal = meta.keys.get('length')
  if (signal) writeSignal(signal, meta.raw.length)
}

function replaceRaw(meta: Meta, next: any): void {
  meta.raw = next
  for (const [key, signal] of meta.keys) writeSignal(signal, next?.[key])
  for (const [key, child] of [...meta.children]) {
    const value = next?.[key]
    if (isWrappable(value)) replaceRaw(child, value)
    else meta.children.delete(key)
  }
}

function mutateArray(meta: Meta, name: string, args: any[]): any {
  return batch(() => {
    const raw = meta.raw
    const result = (Array.prototype as any)[name].apply(raw, args)
    syncArray(meta)
    return result
  })
}

function syncArray(meta: Meta): void {
  const raw = meta.raw
  for (const [key, signal] of [...meta.keys]) {
    if (key === 'length') writeSignal(signal, raw.length)
    else if (typeof key === 'number') {
      if (key >= raw.length) {
        meta.keys.delete(key)
        meta.children.delete(key)
      } else writeSignal(signal, raw[key])
    }
  }
  syncLength(meta)
}

function createDraft(meta: Meta): any {
  const draft: ProxyHandler<any> = {
    get(_target, key) {
      if (key === RAW) return meta.raw
      const value = meta.raw[key]
      if (isWrappable(value)) return createDraft(getChildMeta(meta, key as Key))
      return typeof value === 'function' ? value.bind(draftTarget(meta)) : value
    },
    set(_target, key, value) {
      writeKey(meta, normalizeKey(key as Key), value)
      return true
    },
    deleteProperty(_target, key) {
      const prop = normalizeKey(key as Key)
      delete meta.raw[prop]
      const signal = meta.keys.get(prop)
      if (signal) writeSignal(signal, undefined)
      meta.children.delete(prop)
      return true
    },
    ownKeys: () => Reflect.ownKeys(meta.raw),
    has: (_t, key) => key in meta.raw,
    getOwnPropertyDescriptor: (target, key) => {
      const descriptor = Reflect.getOwnPropertyDescriptor(meta.raw, key)
      if (!descriptor) return undefined
      if (target === meta.raw || !Reflect.isExtensible(target)) return descriptor
      return { value: descriptor.value, enumerable: descriptor.enumerable ?? true, writable: true, configurable: true }
    },
  }
  return new Proxy(meta.raw, draft)
}

function draftTarget(meta: Meta): any {
  return meta.proxy
}

/** Mark a mutation function as a `produce` draft updater. */
export function produce<T>(fn: (state: T) => void): (state: T) => T {
  const wrapper = (state: T) => {
    fn(state)
    return state
  }
  ;(wrapper as any)[PRODUCE] = true
  return wrapper
}

export interface ReconcileOptions {
  key?: string | null
  merge?: boolean
}

/** Mark a value for deep, identity-preserving merge instead of replacement. */
export function reconcile<T>(value: T, options?: ReconcileOptions): (state: T) => T {
  const wrapper = (_state: T) => value
  ;(wrapper as any)[RECONCILE] = { value, options }
  return wrapper
}

export type StorePath<T> = { [K in keyof T]: T[K] } extends never ? never : readonly Key[]

export interface SetStoreFunction<T> {
  (value: Partial<T> | ((prev: T) => Partial<T> | void)): void
  <K extends keyof T>(key: K, value: T[K] | ((prev: T[K]) => T[K])): void
  <K extends keyof T, K2 extends keyof T[K]>(
    key: K,
    key2: K2,
    value: T[K][K2] | ((prev: T[K][K2]) => T[K][K2]),
  ): void
  <K extends keyof T, K2 extends keyof T[K], K3 extends keyof T[K][K2]>(
    key: K,
    key2: K2,
    key3: K3,
    value: T[K][K2][K3] | ((prev: T[K][K2][K3]) => T[K][K2][K3]),
  ): void
  (...args: any[]): void
}

/**
 * Fine-grained store: every leaf read creates its own signal, so writing
 * `state.user.name` re-runs only computations that read that exact leaf.
 */
export function createStore<T extends object>(initial: T): [T, SetStoreFunction<T>] {
  const meta = createMeta(initial, null, null, false)
  const setStore = (...args: any[]) => {
    batch(() => applySet(meta, args))
  }
  return [meta.proxy as T, setStore as SetStoreFunction<T>]
}

/** Mutable store: direct mutation is allowed and still fully fine-grained. */
export function createMutable<T extends object>(initial: T): T {
  return createMeta(initial, null, null, true).proxy as T
}

function applySet(meta: Meta, args: any[]): void {
  if (args.length === 0) return
  if (args.length === 1) {
    const value = args[0]
    if (typeof value === 'function' && (value as any)[PRODUCE]) {
      ;(value as (state: any) => void)(createDraft(meta))
      return
    }
    if (typeof value === 'function' && (value as any)[RECONCILE]) {
      const { value: next, options } = (value as any)[RECONCILE]
      reconcileInto(meta, next, options)
      return
    }
    if (typeof value === 'function' && !(value as any)[PRODUCE] && !(value as any)[RECONCILE]) {
      const next = value(untrack(() => meta.proxy))
      if (next && typeof next === 'object') mergeObject(meta, next)
      return
    }
    if (value && typeof value === 'object') mergeObject(meta, value)
    return
  }
  const value = args[args.length - 1]
  const path = args.slice(0, -1) as Key[]
  let cursor = meta
  for (let i = 0; i < path.length - 1; i++) {
    const key = path[i]!
    if (!isWrappable(cursor.raw[key])) writeKey(cursor, key, {})
    cursor = getChildMeta(cursor, key)
  }
  const key = path[path.length - 1]!
  const produceMarker = typeof value === 'function' ? (value as any)[PRODUCE] : false
  const reconcileMarker = typeof value === 'function' ? (value as any)[RECONCILE] : false
  if (produceMarker) {
    applyProduce(cursor, key, value)
    return
  }
  if (reconcileMarker) {
    const { value: next, options } = reconcileMarker
    const current = cursor.raw[key]
    if (isWrappable(current) && isWrappable(next)) {
      const child = getChildMeta(cursor, key)
      reconcileInto(child, next, options)
    } else writeKey(cursor, key, next)
    return
  }
  const current = cursor.raw[key]
  const next = typeof value === 'function' ? value(current) : value
  writeKey(cursor, key, next)
}

function mergeObject(meta: Meta, patch: object): void {
  for (const key of Object.keys(patch)) {
    const value = (patch as any)[key]
    if (typeof value === 'function' && (value as any)[PRODUCE]) {
      applyProduce(meta, key, value)
      continue
    }
    if (typeof value === 'function' && (value as any)[RECONCILE]) {
      const { value: next, options } = (value as any)[RECONCILE]
      const current = meta.raw[key]
      if (isWrappable(current) && isWrappable(next)) reconcileInto(getChildMeta(meta, key), next, options)
      else writeKey(meta, key, next)
      continue
    }
    writeKey(meta, key, value)
  }
}

function applyProduce(meta: Meta, key: Key, fn: (state: any) => void): void {
  const current = meta.raw[key]
  if (!isWrappable(current)) {
    const draft = fn({} as any)
    if (draft !== undefined) writeKey(meta, key, draft)
    return
  }
  const child = getChildMeta(meta, key)
  fn(createDraft(child))
}

function reconcileInto(meta: Meta, next: any, options?: ReconcileOptions): void {
  if (Array.isArray(meta.raw) && Array.isArray(next)) {
    reconcileArray(meta, next, options)
    return
  }
  if (!isWrappable(meta.raw) || !isWrappable(next)) {
    const parent = meta.parent
    if (parent && meta.key !== null) writeKey(parent, meta.key, next)
    else replaceRaw(meta, next)
    return
  }
  const incoming = next as Record<string, any>
  const current = meta.raw as Record<string, any>
  for (const key of Object.keys(incoming)) {
    const nextValue = incoming[key]
    const currentValue = current[key]
    if (isWrappable(currentValue) && isWrappable(nextValue)) {
      reconcileInto(getChildMeta(meta, key), nextValue, options)
    } else writeKey(meta, key, nextValue)
  }
  for (const key of Object.keys(current)) {
    if (!(key in incoming)) writeKey(meta, key, undefined)
  }
}

function reconcileArray(meta: Meta, next: any[], options?: ReconcileOptions): void {
  const raw = meta.raw as any[]
  const keyField = options?.key
  if (keyField) {
    const byKey = new Map<unknown, any>()
    for (const item of raw) {
      if (item && typeof item === 'object' && keyField in item) byKey.set(item[keyField], item)
    }
    const merged = next.map((item) => {
      const match = item && typeof item === 'object' ? byKey.get(item[keyField]) : undefined
      if (match && isWrappable(item)) {
        const child = meta.children.get(raw.indexOf(match))
        if (child) reconcileInto(child, item, options)
        else Object.assign(match, item)
        return match
      }
      return item
    })
    raw.length = 0
    raw.push(...merged)
    syncArray(meta)
    return
  }
  const common = Math.min(raw.length, next.length)
  for (let i = 0; i < common; i++) {
    const current = raw[i]
    const incoming = next[i]
    if (current === incoming) continue
    if (isWrappable(current) && isWrappable(incoming)) {
      const child = meta.children.get(i)
      if (child) reconcileInto(child, incoming, options)
      else writeKey(meta, i, incoming)
    } else writeKey(meta, i, incoming)
  }
  if (next.length > raw.length) {
    for (let i = common; i < next.length; i++) writeKey(meta, i, next[i])
  } else if (raw.length > next.length) {
    raw.length = next.length
    syncArray(meta)
  }
}

/** Strip store proxies, returning the underlying plain objects. */
export function unwrap<T>(value: T): T {
  if (value && typeof value === 'object') {
    const raw = (value as any)[RAW]
    return (raw === undefined ? value : raw) as T
  }
  return value
}
