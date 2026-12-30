// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import { createEffect, createRoot, createSignal } from '@zyraxon-ai/own-reactive'
import { createAudio, type AudioElementLike } from '../src/index.ts'

/** Deterministic media element implementing the HTMLMediaElement subset we use. */
class FakeAudioElement implements AudioElementLike {
  src: string
  currentTime = 0
  duration = 0
  volume = 1
  muted = false
  playbackRate = 1
  paused = true
  ended = false
  loop = false
  readyState = 0
  error: unknown = null
  buffered = { length: 0, end: (_index: number) => 0 }
  loads = 0
  private listeners = new Map<string, Set<(event?: any) => void>>()
  constructor(src: string) {
    this.src = src
  }
  play() {
    this.paused = false
    this.emit('play')
    return Promise.resolve()
  }
  pause() {
    this.paused = true
    this.emit('pause')
  }
  load() {
    this.loads++
    this.readyState = 1
    this.emit('loadstart')
  }
  addEventListener(type: string, listener: (event?: any) => void) {
    let set = this.listeners.get(type)
    if (!set) {
      set = new Set()
      this.listeners.set(type, set)
    }
    set.add(listener)
  }
  removeEventListener(type: string, listener: (event?: any) => void) {
    this.listeners.get(type)?.delete(listener)
  }
  emit(type: string) {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener()
  }
  tick(time: number) {
    this.currentTime = time
    this.emit('timeupdate')
  }
  finish() {
    this.ended = true
    this.paused = true
    this.emit('ended')
  }
}

describe('createAudio', () => {
  test('loads metadata and reports duration/progress', () => {
    const element = new FakeAudioElement('song.mp3')
    const audio = createRoot(() => createAudio('song.mp3', { element }))
    element.duration = 200
    element.readyState = 2
    element.emit('loadedmetadata')
    expect(audio.duration()).toBe(200)
    expect(audio.state()).toBe('ready')
    element.tick(50)
    expect(audio.currentTime()).toBe(50)
    expect(audio.progress()).toBeCloseTo(0.25, 5)
    element.tick(200)
    expect(audio.progress()).toBe(1)
  })

  test('play, pause and toggle drive state', async () => {
    const element = new FakeAudioElement('a.mp3')
    const audio = createRoot(() => createAudio('a.mp3', { element }))
    expect(audio.state()).toBe('loading')
    expect(await audio.play()).toBe(true)
    expect(audio.state()).toBe('playing')
    audio.pause()
    expect(audio.state()).toBe('paused')
    expect(await audio.toggle()).toBe(true)
    expect(audio.state()).toBe('playing')
    expect(await audio.toggle()).toBe(false)
    expect(audio.state()).toBe('paused')
  })

  test('seek clamps to the duration and stop resets', () => {
    const element = new FakeAudioElement('a.mp3')
    const audio = createRoot(() => createAudio('a.mp3', { element }))
    element.duration = 100
    audio.seek(500)
    expect(audio.currentTime()).toBe(100)
    audio.seek(-10)
    expect(audio.currentTime()).toBe(0)
    audio.seek(30)
    audio.stop()
    expect(audio.currentTime()).toBe(0)
    expect(audio.state()).toBe('idle')
  })

  test('volume, mute and rate are clamped and forwarded', () => {
    const element = new FakeAudioElement('a.mp3')
    const audio = createRoot(() => createAudio('a.mp3', { element, volume: 0.5 }))
    expect(element.volume).toBe(0.5)
    audio.setVolume(2)
    expect(audio.volume()).toBe(1)
    expect(element.volume).toBe(1)
    audio.setVolume(-1)
    expect(audio.volume()).toBe(0)
    audio.setMuted(true)
    expect(element.muted).toBe(true)
    audio.setRate(100)
    expect(audio.playbackRate()).toBe(16)
    expect(element.playbackRate).toBe(16)
  })

  test('ended and error states propagate', () => {
    const element = new FakeAudioElement('a.mp3')
    const errors: unknown[] = []
    const audio = createRoot(() => createAudio('a.mp3', { element, onError: (error) => errors.push(error) }))
    element.finish()
    expect(audio.state()).toBe('ended')
    element.error = { code: 4 }
    element.emit('error')
    expect(audio.state()).toBe('error')
    expect(errors.length).toBe(1)
  })

  test('play failures surface as errors', async () => {
    const element = new FakeAudioElement('a.mp3')
    element.play = () => Promise.reject(new Error('autoplay blocked'))
    const audio = createRoot(() => createAudio('a.mp3', { element }))
    expect(await audio.play()).toBe(false)
    expect(audio.state()).toBe('error')
    expect((audio.error() as Error).message).toBe('autoplay blocked')
  })

  test('reactive sources reload the element', () => {
    const created: FakeAudioElement[] = []
    const [source, setSource] = createSignal('one.mp3')
    const audio = createRoot(() =>
      createAudio(source, {
        factory: (src) => {
          const element = new FakeAudioElement(src)
          created.push(element)
          return element
        },
      }),
    )
    expect(created.length).toBe(1)
    expect(audio.source()).toBe('one.mp3')
    const element = created[0]!
    setSource('two.mp3')
    expect(audio.source()).toBe('two.mp3')
    expect(element.src).toBe('two.mp3')
    expect(element.loads).toBe(1)
  })

  test('reactive consumers observe progress', () => {
    const element = new FakeAudioElement('a.mp3')
    const audio = createRoot(() => createAudio('a.mp3', { element }))
    element.duration = 10
    element.emit('loadedmetadata')
    const seen: number[] = []
    createRoot(() => createEffect(() => seen.push(audio.progress())))
    element.tick(5)
    expect(seen.at(-1)).toBeCloseTo(0.5, 5)
  })
})
