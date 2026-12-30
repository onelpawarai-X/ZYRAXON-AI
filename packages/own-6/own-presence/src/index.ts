// Copyright (c) 2026 onelpawarai. All rights reserved.

import { createComputation, createSignal, getOwner, onCleanup, untrack, type Accessor } from '@zyraxon-ai/own-reactive'

export type PresenceState = 'hidden' | 'entering' | 'entered' | 'exiting'

export interface PresenceOptions {
  /** Whether the content should be visible. */
  show: Accessor<boolean>
  /** Time spent in the entering phase before switching to `entered` (default 0). */
  enterDuration?: number
  /** Time spent mounted after `show` turns false (default 200). */
  exitDuration?: number
  /** Skip the state machine and follow `show` immediately (reduced motion). */
  disabled?: Accessor<boolean>
  onEnter?: () => void
  onExitComplete?: () => void
  onStateChange?: (state: PresenceState, previous: PresenceState) => void
}

export interface AnimationProps {
  onAnimationStart: () => void
  onAnimationEnd: () => void
  onTransitionEnd: () => void
  'data-state': 'open' | 'closed'
  'data-presence': PresenceState
}

export interface Presence {
  /** True while the content must stay mounted. */
  readonly present: Accessor<boolean>
  readonly state: Accessor<PresenceState>
  readonly entering: Accessor<boolean>
  readonly exiting: Accessor<boolean>
  readonly dataState: Accessor<'open' | 'closed'>
  /** Register the animated element (enables animation/transition completion). */
  setRef: (element: any) => void
  /** Props to spread onto the animated element. */
  getAnimationProps: () => AnimationProps
  /** Force the current phase to finish immediately. */
  complete: () => void
  /** Abort an in-flight exit (re-show before unmount). */
  cancelExit: () => void
  dispose: () => void
}

/**
 * Presence state machine for enter/exit animations. Keeps content mounted while
 * an exit animation runs, then unmounts. Works with CSS animations, transitions,
 * or an explicit `exitDuration`.
 */
export function createPresence(options: PresenceOptions): Presence {
  const enterDuration = options.enterDuration ?? 0
  const exitDuration = options.exitDuration ?? 200
  const [present, setPresent] = createSignal(untrack(options.show))
  const [state, setStateSignal] = createSignal<PresenceState>(untrack(options.show) ? 'entered' : 'hidden')
  let enterTimer: ReturnType<typeof setTimeout> | null = null
  let exitTimer: ReturnType<typeof setTimeout> | null = null
  let element: any = null

  const clearTimers = () => {
    if (enterTimer !== null) clearTimeout(enterTimer)
    if (exitTimer !== null) clearTimeout(exitTimer)
    enterTimer = null
    exitTimer = null
  }

  const transition = (next: PresenceState) => {
    const previous = untrack(state)
    if (previous === next) return
    setStateSignal(next)
    options.onStateChange?.(next, previous)
  }

  const finishEnter = () => {
    if (enterTimer !== null) clearTimeout(enterTimer)
    enterTimer = null
    if (untrack(state) === 'entering') transition('entered')
  }

  const finishExit = () => {
    if (exitTimer !== null) clearTimeout(exitTimer)
    exitTimer = null
    if (untrack(state) !== 'exiting') return
    setPresent(false)
    transition('hidden')
    options.onExitComplete?.()
  }

  const enter = () => {
    clearTimers()
    setPresent(true)
    if (options.disabled?.()) {
      transition('entered')
      options.onEnter?.()
      return
    }
    transition('entering')
    options.onEnter?.()
    if (enterDuration > 0) enterTimer = setTimeout(finishEnter, enterDuration)
    else finishEnter()
  }

  const exit = () => {
    clearTimers()
    if (options.disabled?.()) {
      setPresent(false)
      transition('hidden')
      options.onExitComplete?.()
      return
    }
    transition('exiting')
    exitTimer = setTimeout(finishExit, exitDuration)
  }

  createComputation(
    () => {
      const show = options.show()
      const disabled = options.disabled?.() ?? false
      if (show) {
        if (untrack(state) === 'hidden') enter()
        else if (untrack(state) === 'exiting') {
          // Re-entering mid-exit: keep the node mounted and rewind.
          clearTimers()
          setPresent(true)
          transition(disabled ? 'entered' : 'entering')
          if (!disabled) {
            if (enterDuration > 0) enterTimer = setTimeout(finishEnter, enterDuration)
            else finishEnter()
          }
        }
        return
      }
      if (untrack(state) === 'hidden') return
      if (untrack(state) === 'exiting') return
      exit()
    },
    undefined,
    'computed',
    { name: 'presence' },
  )

  const presence: Presence = {
    present,
    state,
    entering: () => state() === 'entering',
    exiting: () => state() === 'exiting',
    dataState: () => (present() && state() !== 'exiting' ? 'open' : 'closed'),
    setRef: (next) => {
      element = next
    },
    getAnimationProps: () => ({
      onAnimationStart: () => {},
      onAnimationEnd: () => presence.complete(),
      onTransitionEnd: () => presence.complete(),
      'data-state': presence.dataState(),
      'data-presence': state(),
    }),
    complete: () => {
      const current = state()
      if (current === 'entering') finishEnter()
      else if (current === 'exiting') finishExit()
    },
    cancelExit: () => {
      if (state() !== 'exiting') return
      clearTimers()
      transition('entered')
    },
    dispose: () => {
      clearTimers()
    },
  }

  if (getOwner()) onCleanup(() => presence.dispose())
  return presence
}

export interface PresenceGroupOptions extends Omit<PresenceOptions, 'show'> {
  show: Accessor<boolean>
  /** Stacking order used to keep multiple exiting nodes mounted. */
  id?: string
}

export interface PresenceEntry {
  id: string
  presence: Presence
}

/** Track a set of presence entries keyed by id (e.g. stacked toasts). */
export function createPresenceGroup(options: {
  items: Accessor<readonly string[]>
  exitDuration?: number
  enterDuration?: number
}): Accessor<PresenceEntry[]> {
  const [entries, setEntries] = createSignal<PresenceEntry[]>([])
  const map = new Map<string, PresenceEntry>()
  createComputation(
    () => {
      const next = options.items()
      const alive = new Set(next)
      for (const [id, entry] of [...map]) {
        if (alive.has(id)) continue
        map.delete(id)
        entry.presence.dispose()
      }
      const result: PresenceEntry[] = []
      for (const id of next) {
        let entry = map.get(id)
        if (!entry) {
          const [show, setShow] = createSignal(false)
          const presence = createPresence({
            show,
            exitDuration: options.exitDuration,
            enterDuration: options.enterDuration,
            onExitComplete: () => {
              map.delete(id)
              setEntries([...map.values()])
            },
          })
          entry = { id, presence }
          map.set(id, entry)
          setShow(true)
        }
        result.push(entry)
      }
      setEntries(result)
    },
    undefined,
    'computed',
    { name: 'presence-group' },
  )
  return entries
}
