// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import {
  BatchNotifier,
  Emitter,
  FrameScheduler,
  LRUCache,
  VelocityTracker,
  bisectLeft,
  bisectRight,
  bounceOut,
  buildTransform,
  clamp,
  contrastRatio,
  createHostClock,
  createManualClock,
  cubicBezier,
  debounce,
  deepEqual,
  easeIn,
  easeInOut,
  easeOut,
  elasticOut,
  formatUnit,
  getEasing,
  interpolate,
  interpolateColor,
  isTransformProp,
  lerp,
  linearStops,
  luminance,
  mixColors,
  parseColor,
  parseTransform,
  parseValueKind,
  progress,
  remap,
  resolveEasing,
  rgbToHsl,
  hslToRgb,
  shallowEqual,
  snap,
  splitUnit,
  springCurve,
  steps,
  throttle,
  toHex,
  toPixels,
  toRgbString,
  velocity,
  wrap,
} from "../src/index.ts"

describe("math", () => {
  test("clamp, lerp, progress and remap", () => {
    expect(clamp(5, 0, 10)).toBe(5)
    expect(clamp(-5, 0, 10)).toBe(0)
    expect(clamp(15, 10, 0)).toBe(10)
    expect(lerp(0, 100, 0.25)).toBe(25)
    expect(progress(0, 200, 50)).toBe(0.25)
    expect(progress(0, 200, -50)).toBe(0)
    expect(progress(0, 200, 500)).toBe(1)
    expect(remap(5, 0, 10, 0, 100)).toBe(50)
    expect(remap(15, 0, 10, 0, 100, true)).toBe(100)
  })

  test("wrap and snap", () => {
    expect(wrap(0, 10, 12)).toBe(2)
    expect(wrap(0, 10, -2)).toBe(8)
    expect(snap(4.2, [0, 10])).toBe(0)
    expect(snap(7.1, [0, 10])).toBe(10)
    expect(snap(5, [0, 10], 1)).toBe(5)
  })

  test("bisect helpers", () => {
    const values = [1, 3, 5, 7]
    expect(bisectLeft(values, 5)).toBe(2)
    expect(bisectRight(values, 5)).toBe(3)
    expect(bisectLeft(values, 0)).toBe(0)
    expect(bisectRight(values, 9)).toBe(4)
  })

  test("velocity converts deltas to per-second", () => {
    expect(velocity(0, 10, 100)).toBe(100)
    expect(velocity(0, 10, 0)).toBe(0)
  })
})

describe("easing", () => {
  const easings = [easeIn, easeOut, easeInOut, bounceOut, elasticOut]
  test("named easings stay inside a sane envelope", () => {
    for (const easing of easings) {
      expect(easing(0)).toBeCloseTo(0, 5)
      expect(easing(1)).toBeCloseTo(1, 5)
    }
  })

  test("easeInOut is symmetric around the midpoint", () => {
    expect(easeInOut(0.5)).toBeCloseTo(0.5, 5)
    expect(easeInOut(0.25) + easeInOut(0.75)).toBeCloseTo(1, 5)
  })

  test("cubic bezier approximates a linear curve", () => {
    const curve = cubicBezier(0.25, 0.25, 0.75, 0.75)
    for (const t of [0, 0.1, 0.35, 0.5, 0.8, 1]) expect(curve(t)).toBeCloseTo(t, 2)
  })

  test("cubic bezier ease-out is above the diagonal", () => {
    const curve = cubicBezier(0.16, 1, 0.3, 1)
    expect(curve(0.25)).toBeGreaterThan(0.25)
    expect(curve(0.5)).toBeGreaterThan(0.5)
  })

  test("steps quantizes progress", () => {
    const stepped = steps(4)
    expect(stepped(0.1)).toBe(0)
    expect(stepped(0.3)).toBe(0.25)
    expect(stepped(0.99)).toBe(0.75)
    expect(stepped(1)).toBe(1)
    const start = steps(2, "start")
    expect(start(0.1)).toBe(0.5)
  })

  test("linear stops and spring curve interpolate", () => {
    const curve = linearStops([0, 0.5, 1])
    expect(curve(0.5)).toBeCloseTo(0.5, 5)
    expect(curve(0.25)).toBeCloseTo(0.25, 5)
    const spring = springCurve(100, 20)
    expect(spring(0)).toBeCloseTo(0, 5)
    expect(spring(2)).toBeGreaterThan(0.99)
  })

  test("resolveEasing accepts names, tuples and functions", () => {
    expect(resolveEasing("linear")(0.3)).toBeCloseTo(0.3, 5)
    expect(resolveEasing([0.42, 0, 0.58, 1])(0.5)).toBeCloseTo(0.5, 1)
    expect(resolveEasing((t) => t * t)(0.5)).toBe(0.25)
    expect(getEasing("easeOut")(1)).toBeCloseTo(1, 5)
  })
})

describe("color", () => {
  test("parses hex in every supported length", () => {
    expect(parseColor("#fff")).toEqual({ r: 255, g: 255, b: 255, a: 1 })
    expect(parseColor("#ff000080")).toEqual({ r: 255, g: 0, b: 0, a: 128 / 255 })
    expect(parseColor("#0f08")).toEqual({ r: 0, g: 255, b: 0, a: 136 / 255 })
  })

  test("parses functional and named colors", () => {
    expect(parseColor("rgb(10, 20, 30)")).toEqual({ r: 10, g: 20, b: 30, a: 1 })
    expect(parseColor("rgba(10,20,30,0.5)")).toEqual({ r: 10, g: 20, b: 30, a: 0.5 })
    expect(parseColor("hsl(0, 100%, 50%)")).toEqual({ r: 255, g: 0, b: 0, a: 1 })
    expect(parseColor("rebeccapurple")).toEqual({ r: 102, g: 51, b: 153, a: 1 })
    expect(parseColor("not-a-color")).toBeNull()
  })

  test("rgb/hsl round trip", () => {
    const rgb = { r: 64, g: 128, b: 192, a: 1 }
    const hsl = rgbToHsl(rgb)
    expect(hslToRgb(hsl)).toEqual(rgb)
  })

  test("serialises colors", () => {
    expect(toHex({ r: 255, g: 0, b: 16, a: 1 })).toBe("#ff0010")
    expect(toRgbString({ r: 1, g: 2, b: 3, a: 0.5 })).toBe("rgba(1, 2, 3, 0.5)")
  })

  test("mixColors interpolates channels and alpha", () => {
    const mixed = mixColors({ r: 0, g: 0, b: 0, a: 0 }, { r: 100, g: 200, b: 50, a: 1 }, 0.5)
    expect(mixed).toEqual({ r: 50, g: 100, b: 25, a: 0.5 })
    expect(interpolateColor("#000000", "#ffffff")(0.5)).toBe("#808080")
  })

  test("contrast helpers follow WCAG luminance", () => {
    expect(luminance("#ffffff")).toBeCloseTo(1, 5)
    expect(luminance("#000000")).toBeCloseTo(0, 5)
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 3)
    expect(contrastRatio("#777777", "#777777")).toBeCloseTo(1, 5)
  })
})

describe("values", () => {
  test("splitUnit and formatUnit", () => {
    expect(splitUnit("12.5px")).toEqual({ value: 12.5, unit: "px" })
    expect(splitUnit("-3")).toEqual({ value: -3, unit: "" })
    expect(splitUnit("auto")).toBeNull()
    expect(formatUnit(1.23456789, "px")).toBe("1.234568px")
  })

  test("parseValueKind classifies inputs", () => {
    expect(parseValueKind(12)).toBe("number")
    expect(parseValueKind("12px")).toBe("unit")
    expect(parseValueKind("#ff0000")).toBe("color")
    expect(parseValueKind("translateX(10px)")).toBe("complex")
    expect(parseValueKind("none")).toBe("none")
  })

  test("interpolates numbers, units and colors", () => {
    expect(interpolate(0, 10)(0.5)).toBe(5)
    expect(interpolate("0px", "10px")(0.5)).toBe("5px")
    expect(interpolate("0%", "100%")(0.25)).toBe("25%")
    expect(interpolate("#000000", "#ffffff")(1)).toBe("#ffffff")
  })

  test("interpolates complex strings structurally", () => {
    const fn = interpolate("0px 4px 8px", "10px 0px 2px")
    expect(fn(0.5)).toBe("5px 2px 5px")
    const discrete = interpolate("translate(0px)", "scale(2)")
    expect(discrete(0.4)).toBe("translate(0px)")
    expect(discrete(0.6)).toBe("scale(2)")
  })

  test("toPixels resolves percentages against a reference", () => {
    expect(toPixels("50%", 200)).toBe(100)
    expect(toPixels(12, 200)).toBe(12)
    expect(toPixels("12px", 200)).toBe(12)
  })

  test("transform parsing and serialisation round trip", () => {
    const parsed = parseTransform("translateX(10px) translateY(5px) scale(1.5) rotate(45deg)")
    expect(parsed).toEqual({ translateX: "10px", translateY: "5px", scale: 1.5, rotate: "45deg" })
    expect(buildTransform(parsed)).toBe("translateX(10px) translateY(5px) scale(1.5) rotate(45deg)")
    expect(parseTransform("translate3d(1px, 2px, 3px)")).toEqual({
      translateX: "1px",
      translateY: "2px",
      translateZ: "3px",
    })
    expect(buildTransform({})).toBe("none")
    expect(isTransformProp("rotate")).toBe(true)
    expect(isTransformProp("color")).toBe(false)
  })
})

describe("time", () => {
  test("manual clock runs timers in order", () => {
    const clock = createManualClock()
    const log: string[] = []
    clock.setTimeout(() => log.push("b"), 20)
    clock.setTimeout(() => log.push("a"), 10)
    clock.advance(15)
    expect(log).toEqual(["a"])
    clock.advance(10)
    expect(log).toEqual(["a", "b"])
    expect(clock.now()).toBe(25)
  })

  test("manual clock runs animation frames deterministically", () => {
    const clock = createManualClock({ frameDuration: 10 })
    const times: number[] = []
    const loop = (time: number): void => {
      times.push(time)
      if (times.length < 3) clock.requestFrame(loop)
    }
    clock.requestFrame(loop)
    clock.advance(35)
    expect(times).toEqual([10, 20, 30])
  })

  test("cancelled timers never fire", () => {
    const clock = createManualClock()
    let fired = false
    const handle = clock.setTimeout(() => (fired = true), 5)
    clock.clearTimeout(handle)
    clock.advance(100)
    expect(fired).toBe(false)
    expect(clock.pending()).toBe(0)
  })

  test("frame scheduler batches subscribers into one frame", () => {
    const clock = createManualClock({ frameDuration: 16 })
    const scheduler = new FrameScheduler(clock)
    const seen: number[] = []
    const stopA = scheduler.add(() => seen.push(1))
    scheduler.add(() => seen.push(2))
    clock.advance(16)
    expect(seen).toEqual([1, 2])
    expect(scheduler.frameCount).toBe(1)
    stopA()
    clock.advance(16)
    expect(seen).toEqual([1, 2, 2])
    expect(scheduler.running).toBe(true)
  })

  test("throttle and debounce use the injected clock", () => {
    const clock = createManualClock()
    let calls = 0
    const throttled = throttle(() => calls++, 100, clock)
    throttled()
    throttled()
    throttled()
    expect(calls).toBe(1)
    clock.advance(100)
    expect(calls).toBe(2)

    let debouncedCalls = 0
    const debounced = debounce(() => debouncedCalls++, 50, clock)
    debounced()
    clock.advance(20)
    debounced()
    clock.advance(49)
    expect(debouncedCalls).toBe(0)
    clock.advance(2)
    expect(debouncedCalls).toBe(1)
  })

  test("velocity tracker follows recent samples", () => {
    const tracker = new VelocityTracker(100)
    tracker.add(0, 0)
    tracker.add(10, 100)
    tracker.add(30, 200)
    expect(tracker.velocity()).toBeGreaterThan(0)
    tracker.reset()
    expect(tracker.velocity(7)).toBe(7)
  })

  test("host clock exposes monotonic time", () => {
    const clock = createHostClock()
    expect(clock.now()).toBeGreaterThan(0)
  })
})

describe("structure", () => {
  test("emitter supports typed and wildcard listeners", () => {
    const emitter = new Emitter<"open" | "close", number>()
    const seen: string[] = []
    const off = emitter.on("open", (value) => seen.push(`open:${value}`))
    emitter.onAny((event, value) => seen.push(`${event}:${value}`))
    emitter.emit("open", 1)
    emitter.emit("close", 2)
    off()
    emitter.emit("open", 3)
    expect(seen).toEqual(["open:1", "open:1", "close:2", "open:3"])
    expect(emitter.count()).toBe(1)
  })

  test("batch notifier coalesces calls", async () => {
    const flushes: number[] = []
    const notifier = new BatchNotifier()
    notifier.notify(() => flushes.push(1))
    notifier.notify(() => flushes.push(2))
    expect(flushes).toEqual([])
    await Promise.resolve()
    expect(flushes).toEqual([1, 2])
  })

  test("LRU evicts the least recently used entry", () => {
    const cache = new LRUCache<string, number>(2)
    cache.set("a", 1).set("b", 2)
    expect(cache.get("a")).toBe(1)
    cache.set("c", 3)
    expect(cache.has("b")).toBe(false)
    expect(cache.size).toBe(2)
  })

  test("equality helpers", () => {
    expect(shallowEqual({ a: 1 }, { a: 1 })).toBe(true)
    expect(shallowEqual({ a: 1 }, { a: 2 })).toBe(false)
    expect(deepEqual({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] })).toBe(true)
    expect(deepEqual({ a: [1, { b: 2 }] }, { a: [1, { b: 3 }] })).toBe(false)
    expect(deepEqual(new Map([["a", 1]]), new Map([["a", 1]]))).toBe(true)
  })
})
