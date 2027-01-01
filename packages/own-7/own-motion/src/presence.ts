// Copyright (c) 2027 onelpawarai. All rights reserved.

export type PresenceMode = "sync" | "wait" | "popLayout"

export interface PresenceOptions {
  mode?: PresenceMode
  initialKeys?: readonly string[]
}

export interface PresenceUpdate {
  entering: string[]
  exiting: string[]
  present: string[]
}

type ExitListener = (key: string) => void
type SettleListener = () => void

/**
 * Tracks which children should be mounted while their exit animation runs.
 * `wait` mode blocks new children until every exit finishes; `sync` mounts immediately;
 * `popLayout` removes exiting children from layout flow.
 */
export class PresenceManager {
  readonly mode: PresenceMode
  private present = new Set<string>()
  private exiting = new Set<string>()
  private pending = new Set<string>()
  private exitListeners = new Set<ExitListener>()
  private settleListeners = new Set<SettleListener>()

  constructor(options: PresenceOptions = {}) {
    this.mode = options.mode ?? "sync"
    for (const key of options.initialKeys ?? []) this.present.add(key)
  }

  get presentKeys(): string[] {
    return [...this.present]
  }

  get exitingKeys(): string[] {
    return [...this.exiting]
  }

  get pendingKeys(): string[] {
    return [...this.pending]
  }

  get isSettled(): boolean {
    return this.exiting.size === 0 && this.pending.size === 0
  }

  get isEnterBlocked(): boolean {
    return this.mode === "wait" && this.exiting.size > 0
  }

  /** Returns the keys that should render right now, including exiting children. */
  renderKeys(): string[] {
    return [...this.present, ...this.exiting]
  }

  shouldRender(key: string): boolean {
    return this.present.has(key) || this.exiting.has(key)
  }

  update(keys: readonly string[]): PresenceUpdate {
    const next = new Set(keys)
    const entering: string[] = []
    const exiting: string[] = []

    // Removals are processed first so `wait` mode can block the same commit's enters.
    for (const key of [...this.present]) {
      if (!next.has(key)) {
        this.present.delete(key)
        this.exiting.add(key)
        exiting.push(key)
      }
    }

    for (const key of next) {
      if (!this.present.has(key) && !this.pending.has(key) && !this.exiting.has(key)) {
        if (this.isEnterBlocked) {
          this.pending.add(key)
        } else {
          this.present.add(key)
          entering.push(key)
        }
      }
    }

    for (const key of [...this.pending]) {
      if (!next.has(key)) this.pending.delete(key)
    }

    if (!this.isEnterBlocked) this.flushPending(entering)

    return { entering, exiting, present: this.presentKeys }
  }

  private flushPending(entering: string[]): void {
    if (this.mode === "wait" && this.exiting.size > 0) return
    for (const key of [...this.pending]) {
      this.pending.delete(key)
      this.present.add(key)
      entering.push(key)
    }
  }

  /** Called by the child when its exit animation completes. */
  completeExit(key: string): void {
    if (!this.exiting.has(key)) return
    this.exiting.delete(key)
    for (const listener of [...this.exitListeners]) listener(key)
    if (this.exiting.size === 0) {
      const entering: string[] = []
      this.flushPending(entering)
      for (const listener of [...this.settleListeners]) listener()
    }
  }

  /** Forces every exit to finish, used when reduced motion is requested. */
  completeAll(): void {
    for (const key of [...this.exiting]) this.completeExit(key)
  }

  remove(key: string): void {
    this.present.delete(key)
    this.pending.delete(key)
    this.exiting.delete(key)
  }

  clear(): void {
    this.present.clear()
    this.pending.clear()
    this.exiting.clear()
  }

  onExitComplete(listener: ExitListener): () => void {
    this.exitListeners.add(listener)
    return () => this.exitListeners.delete(listener)
  }

  onSettled(listener: SettleListener): () => void {
    this.settleListeners.add(listener)
    return () => this.settleListeners.delete(listener)
  }
}

export interface ExitAnimationPlan {
  keys: string[]
  mode: PresenceMode
  waitForAll: boolean
  layoutRemoved: boolean
}

export function planExit(manager: PresenceManager): ExitAnimationPlan {
  return {
    keys: manager.exitingKeys,
    mode: manager.mode,
    waitForAll: manager.mode === "wait",
    layoutRemoved: manager.mode === "popLayout",
  }
}
