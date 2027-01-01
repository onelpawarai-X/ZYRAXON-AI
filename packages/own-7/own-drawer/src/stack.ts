// Copyright (c) 2027 onelpawarai. All rights reserved.

import type { CloseReason, DrawerController } from "./drawer.ts"
import { ScrollLock } from "./scroll-lock.ts"

export interface DrawerStackEntry {
  id: string
  controller: DrawerController
  modal: boolean
}

export interface DrawerStackOptions {
  scrollLock?: ScrollLock
  onChange?: (entries: DrawerStackEntry[]) => void
}

/** Orders nested drawers so Escape and scroll locks apply to the topmost layer only. */
export class DrawerStack {
  private entries: DrawerStackEntry[] = []
  private readonly scrollLock: ScrollLock

  constructor(private readonly options: DrawerStackOptions = {}) {
    this.scrollLock = options.scrollLock ?? new ScrollLock()
  }

  get size(): number {
    return this.entries.length
  }

  get top(): DrawerStackEntry | undefined {
    return this.entries[this.entries.length - 1]
  }

  get entriesSnapshot(): DrawerStackEntry[] {
    return [...this.entries]
  }

  push(entry: DrawerStackEntry): void {
    this.entries = this.entries.filter((item) => item.id !== entry.id)
    this.entries.push(entry)
    this.syncLock()
    this.options.onChange?.(this.entriesSnapshot)
  }

  remove(id: string, reason: CloseReason = "programmatic"): void {
    const entry = this.entries.find((item) => item.id === id)
    if (!entry) return
    if (entry.controller.isOpen) entry.controller.close(reason)
    this.entries = this.entries.filter((item) => item.id !== id)
    this.syncLock()
    this.options.onChange?.(this.entriesSnapshot)
  }

  isTop(id: string): boolean {
    return this.top?.id === id
  }

  /** Closes the topmost open drawer; returns false when the stack is empty. */
  handleEscape(): boolean {
    for (let i = this.entries.length - 1; i >= 0; i--) {
      const entry = this.entries[i]!
      if (entry.controller.isOpen) {
        entry.controller.close("escape")
        return true
      }
    }
    return false
  }

  closeAll(reason: CloseReason = "programmatic"): void {
    for (const entry of this.entries) if (entry.controller.isOpen) entry.controller.close(reason)
    this.entries = []
    this.syncLock()
    this.options.onChange?.([])
  }

  private syncLock(): void {
    const hasModal = this.entries.some((entry) => entry.modal && entry.controller.isOpen)
    if (hasModal && !this.scrollLock.locked) this.scrollLock.acquire()
    else if (!hasModal && this.scrollLock.locked) this.scrollLock.releaseAll()
  }

  get lock(): ScrollLock {
    return this.scrollLock
  }
}

export function createDrawerStack(options?: DrawerStackOptions): DrawerStack {
  return new DrawerStack(options)
}
