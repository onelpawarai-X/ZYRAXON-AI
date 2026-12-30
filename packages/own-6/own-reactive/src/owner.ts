// Copyright (c) 2026 onelpawarai. All rights reserved.

import {
  createRoot,
  getOwner,
  onCleanup,
  runWithOwner,
  setOwner,
  type Owner,
} from './graph.ts'

export { createRoot, getOwner, onCleanup, runWithOwner }

const CONTEXT_VALUE = Symbol('own-reactive.context.value')

export interface Context<T> {
  readonly id: symbol
  readonly defaultValue: T | undefined
  readonly name: string
}

/** Create a context token. `defaultValue` makes `useContext` non-throwing. */
export function createContext<T>(defaultValue?: T, name = 'context'): Context<T> {
  return { id: Symbol(name), defaultValue, name }
}

/** Provide a value for the current owner scope (call inside a component/root). */
export function provideContext<T>(context: Context<T>, value: T): void {
  const owner = getOwner()
  if (!owner) throw new Error(`[own-reactive] provideContext(${context.name}) called outside of an owner`)
  if (owner.context === null) owner.context = new Map()
  owner.context.set(context.id, value)
}

export function useContext<T>(context: Context<T>): T {
  let cursor: Owner | null = getOwner()
  while (cursor) {
    const value = cursor.context?.get(context.id)
    if (value !== undefined) return value as T
    cursor = cursor.owner
  }
  if (context.defaultValue !== undefined) return context.defaultValue
  throw new Error(`[own-reactive] useContext(${context.name}) called with no provider and no default value`)
}

export interface ProviderScope {
  readonly value: unknown
  readonly owner: Owner | null
}

/** Run `fn` with `context` bound to `value` for the duration of the call. */
export function withContext<T, R>(context: Context<T>, value: T, fn: () => R): R {
  const owner = getOwner()
  const previous = owner?.context?.get(context.id)
  if (owner) {
    if (owner.context === null) owner.context = new Map()
    owner.context.set(context.id, value)
  }
  try {
    return fn()
  } finally {
    if (owner) {
      if (previous === undefined) owner.context!.delete(context.id)
      else owner.context!.set(context.id, previous)
    }
  }
}

export interface ErrorBoundaryOptions {
  /** Called after the error is caught. Return a value to stop propagation. */
  onError?: (error: unknown) => void
}

/**
 * Catch errors thrown by descendant computations. The boundary owns a child
 * scope, so the handler stays installed for the lifetime of the subtree.
 */
export function catchError<T>(fn: () => T, handler: (error: unknown, reset: () => void) => void): T {
  return createRoot(() => {
    const owner = getOwner()
    if (owner) {
      let active = true
      owner.errorHandler = (error) => {
        if (!active) return
        handler(error, () => {
          active = true
        })
      }
    }
    return fn()
  })
}

export { CONTEXT_VALUE }
