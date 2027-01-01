// Copyright (c) 2027 onelpawarai. All rights reserved.

import { createComputation, createMemo, createSignal, getOwner, onCleanup, untrack, type Accessor } from '@zyraxon-ai/own-reactive'

export type AudioState = 'idle' | 'loading' | 'ready' | 'playing' | 'paused' | 'ended' | 'error'

export interface AudioElementLike {
  src: string
  currentTime: number
  duration: number
  volume: number
  muted: boolean
  playbackRate: number
  paused: boolean
  ended: boolean
  loop?: boolean
  readyState?: number
  buffered?: { length: number; end: (index: number) => number }
  play: () => Promise<void> | void
  pause: () => void
  load?: () => void
  addEventListener: (type: string, listener: (event?: any) => void) => void
  removeEventListener: (type: string, listener: (event?: any) => void) => void
}

export interface AudioOptions {
  /** Pre-built media element (takes precedence over `factory`). */
  element?: AudioElementLike
  /** Factory used to create the element for a source. */
  factory?: (src: string) => AudioElementLike
  volume?: number
  muted?: boolean
  playbackRate?: number
  loop?: boolean
  autoplay?: boolean
  /** Called for play/load failures. */
  onError?: (error: unknown) => void
}

export interface AudioController {
  readonly state: Accessor<AudioState>
  readonly currentTime: Accessor<number>
  readonly duration: Accessor<number>
  readonly progress: Accessor<number>
  readonly buffered: Accessor<number>
  readonly volume: Accessor<number>
  readonly muted: Accessor<boolean>
  readonly playbackRate: Accessor<number>
  readonly error: Accessor<unknown>
  readonly source: Accessor<string>
  readonly element: AudioElementLike | null
  play: () => Promise<boolean>
  pause: () => void
  toggle: () => Promise<boolean>
  stop: () => void
  seek: (time: number) => void
  setVolume: (value: number) => void
  setMuted: (value: boolean) => void
  setRate: (value: number) => void
}

const MEDIA_EVENTS = [
  'play',
  'pause',
  'ended',
  'error',
  'loadedmetadata',
  'durationchange',
  'timeupdate',
  'waiting',
  'canplay',
  'playing',
  'volumechange',
  'ratechange',
  'seeking',
  'seeked',
  'loadstart',
] as const

function defaultFactory(src: string): AudioElementLike | null {
  const AudioCtor = (globalThis as any).Audio
  if (typeof AudioCtor === 'function') return new AudioCtor(src) as AudioElementLike
  return null
}

/**
 * Audio playback controller over an injectable media element. Exposes state,
 * progress, buffering and error surfaces without requiring a DOM to exist.
 */
export function createAudio(
  source: string | Accessor<string>,
  options?: AudioOptions,
): AudioController {
  const initialSource = untrack(() => (typeof source === 'function' ? source() : source))
  const [state, setState] = createSignal<AudioState>('idle')
  const [currentTime, setCurrentTime] = createSignal(0)
  const [duration, setDuration] = createSignal(0)
  const [buffered, setBuffered] = createSignal(0)
  const [volume, setVolumeSignal] = createSignal(options?.volume ?? 1)
  const [muted, setMutedSignal] = createSignal(options?.muted ?? false)
  const [playbackRate, setRateSignal] = createSignal(options?.playbackRate ?? 1)
  const [error, setError] = createSignal<unknown>(null)
  const [sourceSignal, setSourceSignal] = createSignal(initialSource)

  let element: AudioElementLike | null = options?.element ?? null
  let listeners: Array<[string, (event?: any) => void]> = []

  const detach = () => {
    if (!element) return
    for (const [type, listener] of listeners) element.removeEventListener(type, listener)
    listeners = []
  }

  const sync = () => {
    if (!element) return
    setCurrentTime(element.currentTime)
    setDuration(Number.isFinite(element.duration) ? element.duration : 0)
    setVolumeSignal(element.volume)
    setMutedSignal(element.muted)
    setRateSignal(element.playbackRate)
    try {
      const bufferedRanges = element.buffered
      if (bufferedRanges && bufferedRanges.length > 0) {
        setBuffered(bufferedRanges.end(bufferedRanges.length - 1))
      }
    } catch {
      setBuffered(0)
    }
  }

  const attach = (next: AudioElementLike | null) => {
    detach()
    element = next
    if (!next) {
      setState('idle')
      return
    }
    const handlers: Record<string, (event?: any) => void> = {
      play: () => setState('playing'),
      playing: () => setState('playing'),
      pause: () => setState(element?.ended ? 'ended' : 'paused'),
      ended: () => setState('ended'),
      waiting: () => setState('loading'),
      loadstart: () => setState('loading'),
      canplay: () => setState(element?.paused ? 'ready' : 'playing'),
      loadedmetadata: () => {
        sync()
        setState(element?.paused ? 'ready' : 'playing')
      },
      durationchange: sync,
      timeupdate: sync,
      volumechange: sync,
      ratechange: sync,
      seeking: sync,
      seeked: sync,
      error: () => {
        const mediaError = (next as any).error
        setError(mediaError ?? new Error('audio error'))
        setState('error')
        options?.onError?.(mediaError)
      },
    }
    for (const type of MEDIA_EVENTS) {
      const handler = handlers[type]
      if (!handler) continue
      next.addEventListener(type, handler)
      listeners.push([type, handler])
    }
    if (options?.volume !== undefined) next.volume = options.volume
    if (options?.muted !== undefined) next.muted = options.muted
    if (options?.playbackRate !== undefined) next.playbackRate = options.playbackRate
    if (options?.loop !== undefined) next.loop = options.loop
    sync()
    setState(next.paused ? (next.readyState ? 'ready' : 'loading') : 'playing')
  }

  const createFor = (src: string): AudioElementLike | null => {
    if (options?.factory) return options.factory(src)
    const created = defaultFactory(src)
    return created
  }

  attach(element ?? (initialSource ? createFor(initialSource) : null))

  const play = async (): Promise<boolean> => {
    if (!element) return false
    try {
      await element.play()
      setState('playing')
      return true
    } catch (thrown) {
      setError(thrown)
      setState('error')
      options?.onError?.(thrown)
      return false
    }
  }

  const pause = () => {
    element?.pause()
    setState('paused')
  }

  const controller: AudioController = {
    state,
    currentTime,
    duration,
    progress: createMemo(() => {
      const total = duration()
      return total > 0 ? Math.min(1, Math.max(0, currentTime() / total)) : 0
    }),
    buffered,
    volume,
    muted,
    playbackRate,
    error,
    source: sourceSignal,
    get element() {
      return element
    },
    play,
    pause,
    toggle: async () => (element && !element.paused ? (pause(), false) : play()),
    stop: () => {
      if (!element) return
      element.pause()
      element.currentTime = 0
      setCurrentTime(0)
      setState('idle')
    },
    seek: (time) => {
      if (!element) return
      const total = Number.isFinite(element.duration) ? element.duration : time
      element.currentTime = Math.max(0, Math.min(time, total))
      setCurrentTime(element.currentTime)
    },
    setVolume: (value) => {
      const clamped = Math.min(1, Math.max(0, value))
      setVolumeSignal(clamped)
      if (element) element.volume = clamped
    },
    setMuted: (value) => {
      setMutedSignal(value)
      if (element) element.muted = value
    },
    setRate: (value) => {
      const clamped = Math.max(0.0625, Math.min(16, value))
      setRateSignal(clamped)
      if (element) element.playbackRate = clamped
    },
  }

  if (typeof source === 'function') {
    createComputation(
      () => {
        const next = source()
        if (next === untrack(sourceSignal)) return
        setSourceSignal(next)
        if (!element) {
          attach(createFor(next))
        } else if (element.src !== next) {
          element.src = next
          element.load?.()
          setState('loading')
        }
      },
      undefined,
      'computed',
      { name: 'audio-source' },
    )
  }

  const dispose = () => detach()
  if (getOwner()) onCleanup(dispose)

  if (options?.autoplay) void play()
  return controller
}
