// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { FrameScheduler, createManualClock } from "@zyraxon-ai/own-motion-utils"
import {
  AnimationRunner,
  AnimationSequence,
  InertiaTrack,
  MotionValue,
  ScrollTimeline,
  SpringTrack,
  TweenTrack,
  applyStyle,
  buildStyle,
  classifyProp,
  collectValues,
  createRunner,
  createTrack,
  elementProgress,
  isMotionValue,
  kebabCase,
  motionValue,
  parallax,
  parseStyleString,
  resolveScrollRange,
  scrollProgress,
  styleString,
} from "../src/index.ts"

describe("MotionValue", () => {
  test("notifies only on real changes", () => {
    const value = new MotionValue(0)
    const seen: number[] = []
    value.onChange((next) => seen.push(next))
    value.set(1)
    value.set(1)
    value.set(2)
    expect(seen).toEqual([1, 2])
    expect(value.get()).toBe(2)
    expect(value.getPrevious()).toBe(1)
  })

  test("jump skips notifications and update transforms", () => {
    const value = motionValue(5)
    const seen: number[] = []
    value.onChange((next) => seen.push(next))
    value.jump(10)
    expect(seen).toEqual([])
    value.update((current) => current + 1)
    expect(value.get()).toBe(11)
    expect(seen).toEqual([11])
  })

  test("tracks velocity from writes", () => {
    const clock = createManualClock()
    const value = new MotionValue(0, { clock })
    value.set(10)
    clock.advance(100)
    value.set(30)
    expect(value.getVelocity()).toBeGreaterThan(0)
  })

  test("collectValues and isMotionValue", () => {
    const a = motionValue(1)
    const b = motionValue("x")
    expect(collectValues({ a, b })).toEqual({ a: 1, b: "x" })
    expect(isMotionValue(a)).toBe(true)
    expect(isMotionValue(3)).toBe(false)
  })
})

describe("tween", () => {
  test("samples eased keyframes", () => {
    const track = new TweenTrack(0, 100, { duration: 100, easing: "linear" })
    expect(track.advance(50)).toBe(50)
    expect(track.advance(25)).toBe(75)
    expect(track.advance(50)).toBe(100)
    expect(track.done).toBe(true)
  })

  test("supports delay and completion", () => {
    const track = new TweenTrack(0, 10, { duration: 100, delay: 100, easing: "linear" })
    expect(track.advance(50)).toBe(0)
    expect(track.advance(100)).toBe(5)
    expect(track.advance(100)).toBe(10)
    expect(track.done).toBe(true)
  })

  test("repeats with mirroring", () => {
    const track = new TweenTrack(0, 10, { duration: 100, repeat: 1, repeatType: "mirror", easing: "linear" })
    expect(track.advance(100)).toBe(10)
    expect(track.advance(50)).toBe(5)
    expect(track.advance(50)).toBe(0)
    expect(track.done).toBe(true)
  })

  test("interpolates colors and units", () => {
    expect(new TweenTrack("#000000", "#ffffff", { duration: 100, easing: "linear" }).advance(50)).toBe("#808080")
    expect(new TweenTrack("0px", "20px", { duration: 100, easing: "linear" }).advance(50)).toBe("10px")
  })

  test("multi-keyframe times", () => {
    const track = new TweenTrack(0, 0, {
      keyframes: [0, 100, 0],
      times: [0, 0.5, 1],
      duration: 100,
      easing: "linear",
    })
    expect(track.advance(50)).toBe(100)
    expect(track.advance(50)).toBe(0)
  })

  test("finish jumps to the end", () => {
    const track = new TweenTrack(0, 10, { duration: 100 })
    expect(track.finish()).toBe(10)
    expect(track.done).toBe(true)
  })
})

describe("spring and inertia", () => {
  test("spring converges to target", () => {
    const spring = new SpringTrack(0, 100, { stiffness: 200, damping: 30 })
    for (let i = 0; i < 400; i++) spring.advance(16)
    expect(spring.value).toBeCloseTo(100, 3)
    expect(spring.done).toBe(true)
  })

  test("spring can overshoot with low damping", () => {
    const spring = new SpringTrack(0, 100, { stiffness: 300, damping: 8 })
    let peak = 0
    for (let i = 0; i < 200; i++) {
      spring.advance(16)
      peak = Math.max(peak, spring.value)
    }
    expect(peak).toBeGreaterThan(100)
  })

  test("spring respects initial velocity", () => {
    const spring = new SpringTrack(0, 100, { velocity: 5000, stiffness: 200, damping: 40 })
    const first = spring.advance(16)
    expect(first).toBeGreaterThan(0)
  })

  test("inertia decays to a projected target", () => {
    const inertia = new InertiaTrack(0, { velocity: 1000, timeConstant: 300, maxDuration: 800 })
    for (let i = 0; i < 200; i++) inertia.advance(16)
    expect(inertia.value).toBeCloseTo(inertia.to, 1)
    expect(inertia.to).toBeGreaterThan(0)
    expect(inertia.done).toBe(true)
  })

  test("inertia clamps to bounds", () => {
    const inertia = new InertiaTrack(0, { velocity: 10000, min: -50, max: 120 })
    expect(inertia.to).toBe(120)
  })

  test("createTrack dispatches on type", () => {
    expect(createTrack(0, 10, { type: "spring" })).toBeInstanceOf(SpringTrack)
    expect(createTrack(0, 10, { type: "inertia" })).toBeInstanceOf(InertiaTrack)
    expect(createTrack(0, 10, { duration: 100 })).toBeInstanceOf(TweenTrack)
  })
})

describe("AnimationRunner", () => {
  test("drives motion values to completion on the scheduler", async () => {
    const clock = createManualClock({ frameDuration: 10 })
    const scheduler = new FrameScheduler(clock)
    const opacity = motionValue(0)
    const runner = createRunner(
      [
        {
          value: opacity as MotionValue<unknown>,
          track: new TweenTrack(0, 1, { duration: 50, easing: "linear" }) as never,
        },
      ],
      { scheduler },
    )
    const done = runner.play()
    clock.advance(60)
    const result = await done
    expect(result.finished).toBe(true)
    expect(opacity.get()).toBe(1)
    expect(runner.isFinished).toBe(true)
    expect(opacity.isAnimating).toBe(false)
  })

  test("pause and resume keep the remaining duration", async () => {
    const clock = createManualClock({ frameDuration: 10 })
    const scheduler = new FrameScheduler(clock)
    const x = motionValue(0)
    const runner = new AnimationRunner(
      [
        {
          value: x as MotionValue<unknown>,
          track: new TweenTrack(0, 100, { duration: 100, easing: "linear" }) as never,
        },
      ],
      { scheduler },
    )
    const done = runner.play()
    clock.advance(30)
    runner.pause()
    const pausedAt = x.get()
    clock.advance(100)
    expect(x.get()).toBe(pausedAt)
    runner.resume()
    clock.advance(80)
    expect((await done).finished).toBe(true)
    expect(x.get()).toBe(100)
  })

  test("stop resolves with finished false", async () => {
    const clock = createManualClock({ frameDuration: 10 })
    const scheduler = new FrameScheduler(clock)
    const x = motionValue(0)
    const runner = new AnimationRunner(
      [{ value: x as MotionValue<unknown>, track: new TweenTrack(0, 100, { duration: 100 }) as never }],
      { scheduler },
    )
    const done = runner.play()
    clock.advance(20)
    runner.stop()
    expect((await done).finished).toBe(false)
    expect(runner.isFinished).toBe(true)
  })

  test("a newer animation pre-empts the running one", async () => {
    const clock = createManualClock({ frameDuration: 10 })
    const scheduler = new FrameScheduler(clock)
    const x = motionValue(0)
    const first = new AnimationRunner(
      [{ value: x as MotionValue<unknown>, track: new TweenTrack(0, 100, { duration: 100 }) as never }],
      { scheduler },
    )
    const firstDone = first.play()
    clock.advance(20)
    const second = new AnimationRunner(
      [{ value: x as MotionValue<unknown>, track: new TweenTrack(x.get(), 0, { duration: 100 }) as never }],
      { scheduler },
    )
    const secondDone = second.play()
    expect((await firstDone).finished).toBe(false)
    clock.advance(120)
    expect((await secondDone).finished).toBe(true)
    expect(x.get()).toBe(0)
  })

  test("sequences run steps in order with delays", async () => {
    const clock = createManualClock({ frameDuration: 10 })
    const scheduler = new FrameScheduler(clock)
    const x = motionValue(0)
    const sequence = new AnimationSequence(
      [
        {
          bindings: [
            {
              value: x as MotionValue<unknown>,
              track: new TweenTrack(0, 10, { duration: 20, easing: "linear" }) as never,
            },
          ],
        },
        {
          delay: 30,
          bindings: [
            {
              value: x as MotionValue<unknown>,
              track: new TweenTrack(10, 20, { duration: 20, easing: "linear" }) as never,
            },
          ],
        },
      ],
      { scheduler, clock },
    )
    const done = sequence.play()
    clock.advance(100)
    expect((await done).finished).toBe(true)
    expect(x.get()).toBe(20)
    expect(sequence.stepIndex).toBe(1)
  })
})

describe("style building", () => {
  test("classifies props", () => {
    expect(classifyProp("x")).toBe("transform")
    expect(classifyProp("rotate")).toBe("transform")
    expect(classifyProp("--accent")).toBe("cssVar")
    expect(classifyProp("backgroundColor")).toBe("style")
  })

  test("adds px to lengths but not unitless props", () => {
    const state = buildStyle({ width: 10, opacity: 0.5, lineHeight: 1.5 })
    expect(state.style).toEqual({ width: "10px", opacity: "0.5", "line-height": "1.5" })
  })

  test("builds ordered transforms with units", () => {
    const state = buildStyle({ x: 10, y: "5px", scale: 2, rotate: 45 })
    expect(state.transform).toBe("translateX(10px) translateY(5px) scale(2) rotate(45deg)")
  })

  test("keeps css variables separate", () => {
    const state = buildStyle({ "--accent": "#f00", opacity: 1 })
    expect(state.vars).toEqual({ "--accent": "#f00" })
    expect(state.style).toEqual({ opacity: "1" })
  })

  test("styleString and parseStyleString round trip", () => {
    const state = buildStyle({ opacity: 0.25, x: 4 })
    const parsed = parseStyleString(styleString(state))
    expect(parsed.opacity).toBe("0.25")
    expect(parsed.transform).toBe("translateX(4px)")
  })

  test("applyStyle writes and cleans stale properties", () => {
    const written: Record<string, string> = {}
    const host = {
      style: {
        setProperty: (name: string, value: string) => {
          written[name] = value
        },
        removeProperty: (name: string) => {
          delete written[name]
        },
      },
    }
    const first = buildStyle({ opacity: 1, width: 10 })
    applyStyle(host, first)
    expect(written.width).toBe("10px")
    const second = buildStyle({ opacity: 0.5 })
    applyStyle(host, second, first)
    expect(written.width).toBeUndefined()
    expect(written.opacity).toBe("0.5")
  })

  test("kebabCase handles vendor prefixes", () => {
    expect(kebabCase("backgroundColor")).toBe("background-color")
    expect(kebabCase("msTransform")).toBe("-ms-transform")
  })
})

describe("scroll math", () => {
  test("resolveScrollRange maps start/end pairs", () => {
    const range = resolveScrollRange("start", "end", { scroll: 0, viewport: 500, target: 1000, targetSize: 200 })
    expect(range.from).toBe(500)
    expect(range.to).toBe(1200)
  })

  test("scrollProgress clamps", () => {
    const geometry = { scroll: 0, viewport: 500, target: 1000, targetSize: 200 }
    expect(scrollProgress({ ...geometry, scroll: 500 })).toBe(0)
    expect(scrollProgress({ ...geometry, scroll: 850 })).toBeCloseTo(0.5, 5)
    expect(scrollProgress({ ...geometry, scroll: 2000 })).toBe(1)
  })

  test("timeline notifies on progress changes", () => {
    const timeline = new ScrollTimeline()
    const seen: number[] = []
    timeline.onChange((progress) => seen.push(progress))
    timeline.update({ scroll: 500, viewport: 500, target: 1000, targetSize: 200 })
    timeline.update({ scroll: 850, viewport: 500, target: 1000, targetSize: 200 })
    expect(seen).toEqual([0.5])
    expect(timeline.progress).toBe(0.5)
  })

  test("elementProgress matches the start-end recipe", () => {
    expect(elementProgress({ containerTop: 0, containerHeight: 500, targetTop: 600, targetHeight: 100 })).toBe(0)
    expect(elementProgress({ containerTop: 400, containerHeight: 500, targetTop: 600, targetHeight: 100 })).toBeCloseTo(
      0.5,
      5,
    )
    expect(elementProgress({ containerTop: 700, containerHeight: 500, targetTop: 600, targetHeight: 100 })).toBe(1)
  })

  test("parallax clamps to bounds", () => {
    expect(parallax(100, 0.5)).toBe(50)
    expect(parallax(100, 0.5, { max: 10 })).toBe(10)
  })
})
