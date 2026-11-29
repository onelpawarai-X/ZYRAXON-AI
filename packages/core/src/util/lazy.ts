// ZYRAXON sovereign utility - lazy initializer
// Copyright (c) 2026 onelpawarai. All rights reserved.

export function deferred<T>(factory: () => T): () => T {
  let cached: T
  let ready = false

  return () => {
    if (!ready) {
      cached = factory()
      ready = true
    }
    return cached
  }
}

export function lazy<T>(fn: () => T) {
  return deferred(fn)
}