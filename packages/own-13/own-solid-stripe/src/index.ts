// Copyright (c) 2027 onelpawarai. All rights reserved.

export interface Store<T> {
  get(): T
  set(value: T): void
  subscribe(listener: (value: T) => void): () => void
}

export function createStore<T>(initial: T): Store<T> {
  let value = initial
  const listeners = new Set<(value: T) => void>()
  return {
    get: () => value,
    set(next) {
      value = next
      for (const listener of listeners) listener(value)
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

export interface ResourceState<T> {
  data?: T
  error?: Error
  loading: boolean
  attempts: number
}

export interface Resource<T> {
  state: Store<ResourceState<T>>
  load(): Promise<T>
  reset(): void
}

export function createResource<T>(
  loader: () => Promise<T>,
  options: { retries?: number; retryDelayMs?: number } = {},
): Resource<T> {
  const state = createStore<ResourceState<T>>({ loading: false, attempts: 0 })
  const retries = options.retries ?? 2
  const delay = options.retryDelayMs ?? 100
  let generation = 0
  return {
    state,
    async load() {
      const current = ++generation
      state.set({ ...state.get(), loading: true, error: undefined })
      for (let attempt = 0; ; attempt++) {
        try {
          const data = await loader()
          if (current === generation) state.set({ data, loading: false, attempts: attempt + 1 })
          return data
        } catch (error) {
          if (attempt >= retries) {
            const normalized = error instanceof Error ? error : new Error(String(error))
            if (current === generation) state.set({ ...state.get(), loading: false, error: normalized, attempts: attempt + 1 })
            throw normalized
          }
          await new Promise((resolve) => setTimeout(resolve, delay))
        }
      }
    },
    reset() {
      generation++
      state.set({ loading: false, attempts: 0 })
    },
  }
}

export interface StripeLike {
  post<T>(path: string, params?: Record<string, unknown>): Promise<T>
}

export function createPaymentIntentResource(client: StripeLike, params: Record<string, unknown>) {
  return createResource(() => client.post<{ id: string; client_secret?: string }>("/payment_intents", params))
}

export function createCheckoutSessionResource(client: StripeLike, params: Record<string, unknown>) {
  return createResource(() => client.post<{ id: string; url?: string }>("/checkout/sessions", params))
}

export * as SolidStripe from "."
