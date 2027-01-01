// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { FrameScheduler, createManualClock } from "@zyraxon-ai/own-motion-utils"
import {
  DragRecognizer,
  HoverPressRecognizer,
  MotionConfig,
  PresenceManager,
  ScrollDirectionTracker,
  SharedLayoutTracker,
  animate,
  constrainPoint,
  createInView,
  flipStyle,
  hasLayoutChanged,
  inheritVariant,
  measureFlip,
  mergeTransitions,
  planExit,
  planVariantAnimation,
  projectInertia,
  resolveDragBounds,
  resolveOrchestration,
  resolveTransition,
  resolveVariant,
  rubberband,
  scheduleChildren,
  snapToGrid,
  snapPoint,
  stagger,
  suggestLayoutDuration,
  variantTargetValues,
} from "../src/index.ts"

describe("animate", () => {
  test("animates plain objects on the scheduler", async () => {
    const clock = createManualClock({ frameDuration: 10 })
    const scheduler = new FrameScheduler(clock)
    const target: Record<string, number | string> = { opacity: 0 }
    const controls = animate(target, { opacity: 1, x: 100 }, { duration: 100, easing: "linear", scheduler, clock })
    const done = controls.play()
    clock.advance(110)
    expect((await done).finished).toBe(true)
    expect(target.opacity).toBe(1)
    expect(target.x).toBe(100)
  })

  test("reports updates and completion callbacks", async () => {
    const clock = createManualClock({ frameDuration: 10 })
    const scheduler = new FrameScheduler(clock)
    const updates: number[] = []
    let completed = 0
    const controls = animate(
      { opacity: 0 },
      { opacity: 1 },
      {
        duration: 50,
        easing: "linear",
        scheduler,
        clock,
        onUpdate: (latest) => updates.push(latest.opacity as number),
        onComplete: () => completed++,
      },
    )
    const done = controls.play()
    clock.advance(60)
    await done
    expect(updates.length).toBeGreaterThan(2)
    expect(completed).toBe(1)
    expect(controls.latest.opacity).toBe(1)
  })

  test("spring animations settle on numeric targets", async () => {
    const clock = createManualClock({ frameDuration: 10 })
    const scheduler = new FrameScheduler(clock)
    const target: Record<string, number> = { scale: 1 }
    const controls = animate(target, { scale: 2 }, { type: "spring", stiffness: 220, damping: 28, scheduler, clock })
    const done = controls.play()
    clock.advance(2000)
    expect((await done).finished).toBe(true)
    expect(target.scale).toBeCloseTo(2, 2)
  })

  test("writes into style hosts with units", async () => {
    const written: Record<string, string> = {}
    const host = {
      style: {
        setProperty: (name: string, value: string) => {
          written[name] = value
        },
      },
    }
    const clock = createManualClock({ frameDuration: 10 })
    const scheduler = new FrameScheduler(clock)
    const controls = animate(host, { width: 100, opacity: 0.5 }, { duration: 20, easing: "linear", scheduler, clock })
    const done = controls.play()
    clock.advance(30)
    await done
    expect(written.width).toBe("100px")
    expect(written.opacity).toBe("0.5")
  })

  test("controls can pause, stop and finish", async () => {
    const clock = createManualClock({ frameDuration: 10 })
    const scheduler = new FrameScheduler(clock)
    const target: Record<string, number> = { x: 0 }
    const controls = animate(target, { x: 100 }, { duration: 100, easing: "linear", scheduler, clock })
    const done = controls.play()
    clock.advance(30)
    controls.pause()
    const paused = target.x
    clock.advance(100)
    expect(target.x).toBe(paused)
    controls.finish()
    expect((await done).finished).toBe(true)
    expect(target.x).toBe(100)
  })

  test("stagger distributes delays", () => {
    const first = stagger(50)
    expect(first(0, 3)).toBe(0)
    expect(first(2, 3)).toBe(50)
    const last = stagger(50, { from: "last" })
    expect(last(0, 3)).toBe(50)
    const centered = stagger(40, { from: "center", start: 10 })
    expect(centered(1, 3)).toBe(10)
  })
})

describe("variants", () => {
  const variants = {
    hidden: { opacity: 0, x: -20, transition: { duration: 200 } },
    visible: { opacity: 1, x: 0, transition: { duration: 300 }, staggerChildren: 50, delayChildren: 20 },
  }

  test("resolves labels, arrays, functions and inline variants", () => {
    expect(resolveVariant({ label: "visible", variants })).toBe(variants.visible)
    expect(resolveVariant({ label: ["missing", "hidden"], variants })).toBe(variants.hidden)
    expect(
      resolveVariant({ label: (custom: unknown) => (custom ? "visible" : "hidden"), variants, custom: true }),
    ).toBe(variants.visible)
    expect(resolveVariant({ label: { opacity: 0.5 } })).toEqual({ opacity: 0.5 })
    expect(resolveVariant({ label: "nope", variants })).toBeUndefined()
  })

  test("extracts animatable values only", () => {
    expect(variantTargetValues(variants.hidden)).toEqual({ opacity: 0, x: -20 })
  })

  test("inherits parent values", () => {
    const merged = inheritVariant({ inherit: true, x: 10 } as never, { opacity: 0.5, x: 0 })
    expect(merged).toEqual({ opacity: 0.5, x: 10 })
  })

  test("orchestration schedules children with stagger and direction", () => {
    const orchestration = resolveOrchestration(variants.visible)
    expect(orchestration).toEqual({
      when: "beforeChildren",
      delayChildren: 20,
      staggerChildren: 50,
      staggerDirection: 1,
    })
    const schedule = scheduleChildren(orchestration, 3)
    expect(schedule.map((entry) => entry.delay)).toEqual([20, 70, 120])
    const reversed = scheduleChildren({ ...orchestration, staggerDirection: -1 }, 3)
    expect(reversed.map((entry) => entry.delay)).toEqual([120, 70, 20])
  })

  test("planVariantAnimation orders parent before children", () => {
    const plan = planVariantAnimation(variants.visible, [variants.hidden, variants.hidden])
    expect(plan.parentStep.delay).toBe(0)
    expect(plan.childSteps.map((step) => step.delay)).toEqual([20, 70])
    const after = planVariantAnimation({ when: "afterChildren", staggerChildren: 10, delayChildren: 5 }, [
      variants.hidden,
    ])
    expect(after.parentStep.delay).toBe(15)
    expect(after.childSteps[0]!.delay).toBe(0)
  })

  test("mergeTransitions prefers later values", () => {
    expect(mergeTransitions({ duration: 100 }, { duration: 200, easing: "linear" })).toEqual({
      duration: 200,
      easing: "linear",
    })
  })
})

describe("layout FLIP", () => {
  test("measureFlip computes inverse transform", () => {
    const flip = measureFlip({ x: 0, y: 0, width: 100, height: 50 }, { x: 20, y: 10, width: 200, height: 100 })
    expect(flip.x).toBe(-20)
    expect(flip.y).toBe(-10)
    expect(flip.scaleX).toBe(0.5)
    expect(flip.scaleY).toBe(0.5)
    expect(flip.originX).toBe(30)
    expect(flip.originY).toBe(15)
  })

  test("flipStyle serialises transforms", () => {
    const style = flipStyle({
      x: 10,
      y: 0,
      scaleX: 1,
      scaleY: 1,
      originX: 0,
      originY: 0,
      widthDelta: 0,
      heightDelta: 0,
    })
    expect(style.transform).toBe("translate(10px, 0px)")
    expect(
      flipStyle({ x: 0, y: 0, scaleX: 1, scaleY: 1, originX: 0, originY: 0, widthDelta: 0, heightDelta: 0 }).transform,
    ).toBe("none")
  })

  test("hasLayoutChanged respects the threshold", () => {
    const a = { x: 0, y: 0, width: 10, height: 10 }
    expect(hasLayoutChanged(a, { ...a, x: 2 })).toBe(true)
    expect(hasLayoutChanged(a, { ...a, x: 0.2 })).toBe(false)
  })

  test("suggestLayoutDuration clamps by distance", () => {
    const base = { scaleX: 1, scaleY: 1, originX: 0, originY: 0, widthDelta: 0, heightDelta: 0 }
    expect(suggestLayoutDuration({ ...base, x: 0, y: 0 })).toBe(120)
    expect(suggestLayoutDuration({ ...base, x: 5000, y: 0 })).toBe(650)
  })

  test("shared layout tracker diffs rects", () => {
    const tracker = new SharedLayoutTracker()
    tracker.measure("item", { x: 0, y: 0, width: 10, height: 10 })
    expect(tracker.diff("item", { x: 0, y: 0, width: 10, height: 10 })).toBeNull()
    const diff = tracker.diff("item", { x: 20, y: 0, width: 10, height: 10 })
    expect(diff?.x).toBe(-20)
    expect(tracker.diff("missing", { x: 0, y: 0, width: 1, height: 1 })).toBeNull()
  })
})

describe("gestures", () => {
  test("resolves drag bounds with pixels and percentages", () => {
    const bounds = resolveDragBounds({ left: -50, right: "100%", top: "10px" }, { width: 200, height: 100 })
    expect(bounds.minX).toBe(-50)
    expect(bounds.maxX).toBe(200)
    expect(bounds.minY).toBe(10)
    expect(bounds.maxY).toBe(Infinity)
  })

  test("constrainPoint and rubberband", () => {
    expect(constrainPoint({ x: 150, y: -20 }, { minX: 0, maxX: 100, minY: 0, maxY: 100 })).toEqual({ x: 100, y: 0 })
    expect(rubberband(120, 0, 100)).toBeCloseTo(111, 5)
    expect(rubberband(50, 0, 100)).toBe(50)
  })

  test("inertia projection and snapping", () => {
    expect(projectInertia(1000, 0.8, 300)).toBeGreaterThan(200)
    expect(snapPoint(43, [0, 50, 100])).toBe(50)
    expect(snapToGrid({ x: 43, y: 12 }, 10)).toEqual({ x: 40, y: 10 })
    expect(snapToGrid({ x: 43, y: 12 }, [50, 5])).toEqual({ x: 50, y: 10 })
  })

  test("drag recognizer activates after the distance threshold", () => {
    const clock = createManualClock()
    const events: string[] = []
    const drag = new DragRecognizer({
      clock,
      activationDistance: 5,
      onStart: () => events.push("start"),
      onMove: (_point, delta) => events.push(`move:${delta.x}`),
      onEnd: (info) => events.push(`end:${info.offset.x}`),
    })
    drag.pointerDown({ x: 0, y: 0 })
    drag.pointerMove({ x: 2, y: 0 })
    expect(events).toEqual([])
    drag.pointerMove({ x: 10, y: 0 })
    expect(events).toEqual(["start", "move:10"])
    drag.pointerUp({ x: 20, y: 0 })
    expect(events[2]).toBe("move:10")
    expect(events[3]).toBe("end:20")
    expect(drag.isActive).toBe(false)
  })

  test("drag recognizer locks the axis and cancels", () => {
    const clock = createManualClock()
    const moves: Array<{ x: number; y: number }> = []
    const drag = new DragRecognizer({ clock, axis: "y", onMove: (_point, delta) => moves.push(delta) })
    drag.pointerDown({ x: 0, y: 0 })
    drag.pointerMove({ x: 50, y: 10 })
    expect(moves[0]).toEqual({ x: 0, y: 10 })
    drag.cancel()
    drag.pointerMove({ x: 60, y: 20 })
    expect(moves.length).toBe(1)
  })

  test("hover/press state machine", () => {
    const clock = createManualClock()
    const states: string[] = []
    const recognizer = new HoverPressRecognizer({
      clock,
      activationDistance: 4,
      onChange: (state) => states.push(state),
    })
    recognizer.enter()
    recognizer.down()
    expect(recognizer.isLongPress()).toBe(false)
    clock.advance(600)
    expect(recognizer.isLongPress()).toBe(true)
    recognizer.move(10)
    recognizer.up()
    recognizer.leave()
    expect(states).toEqual(["hover", "press", "drag", "hover", "idle"])
  })
})

describe("presence", () => {
  test("tracks entering and exiting keys", () => {
    const manager = new PresenceManager({ initialKeys: ["a"] })
    const update = manager.update(["a", "b"])
    expect(update.entering).toEqual(["b"])
    expect(manager.renderKeys()).toEqual(["a", "b"])
    const removal = manager.update(["b"])
    expect(removal.exiting).toEqual(["a"])
    expect(manager.shouldRender("a")).toBe(true)
    manager.completeExit("a")
    expect(manager.shouldRender("a")).toBe(false)
    expect(manager.isSettled).toBe(true)
  })

  test("wait mode blocks entering until exits finish", () => {
    const manager = new PresenceManager({ mode: "wait", initialKeys: ["a"] })
    manager.update(["b"])
    expect(manager.isEnterBlocked).toBe(true)
    expect(manager.pendingKeys).toEqual(["b"])
    expect(manager.shouldRender("b")).toBe(false)
    manager.completeExit("a")
    expect(manager.shouldRender("b")).toBe(true)
    expect(manager.pendingKeys).toEqual([])
  })

  test("planExit exposes the mode contract", () => {
    const manager = new PresenceManager({ mode: "popLayout", initialKeys: ["x"] })
    manager.update([])
    const plan = planExit(manager)
    expect(plan.layoutRemoved).toBe(true)
    expect(plan.keys).toEqual(["x"])
    manager.completeAll()
    expect(manager.exitingKeys).toEqual([])
  })

  test("exit and settle listeners fire", () => {
    const manager = new PresenceManager({ initialKeys: ["a"] })
    const exits: string[] = []
    let settled = 0
    manager.onExitComplete((key) => exits.push(key))
    manager.onSettled(() => settled++)
    manager.update([])
    manager.completeExit("a")
    expect(exits).toEqual(["a"])
    expect(settled).toBe(1)
  })
})

describe("config", () => {
  test("merges defaults and applies reduced motion", () => {
    const config = new MotionConfig({ transition: { duration: 500, easing: "linear" } })
    expect(config.resolve({ duration: 100 }).duration).toBe(100)
    expect(config.resolve({}).duration).toBe(500)
    config.setReducedMotion("always")
    expect(config.shouldReduceMotion()).toBe(true)
    expect(config.resolve({ duration: 100 }).duration).toBe(0)
  })

  test("user/system modes consult the port", () => {
    const config = new MotionConfig({ reducedMotion: "user", reducedMotionPort: { matches: () => true } })
    expect(config.shouldReduceMotion()).toBe(true)
    config.setReducedMotion("never")
    expect(config.shouldReduceMotion()).toBe(false)
  })

  test("resolveTransition picks spring for high velocity", () => {
    expect(resolveTransition({ velocity: 900 }).type).toBe("spring")
    expect(resolveTransition({ velocity: 10 }).type).toBe("tween")
    expect(resolveTransition({ config: { type: "tween", duration: 50 } }).duration).toBe(50)
  })
})

describe("in view", () => {
  test("reports intersection and supports once", () => {
    const listeners: Array<(entry: { isIntersecting: boolean; intersectionRatio: number }) => void> = []
    const port = {
      observe: (listener: (entry: { isIntersecting: boolean; intersectionRatio: number }) => void) => {
        listeners.push(listener)
        return () => {
          const index = listeners.indexOf(listener)
          if (index >= 0) listeners.splice(index, 1)
        }
      },
    }
    const seen: boolean[] = []
    const handle = createInView(port, { once: true, amount: 0.5 })
    handle.onChange((value) => seen.push(value))
    handle.start()
    listeners[0]!({ isIntersecting: true, intersectionRatio: 0.2 })
    listeners[0]!({ isIntersecting: true, intersectionRatio: 0.8 })
    listeners[0]?.({ isIntersecting: false, intersectionRatio: 0 })
    expect(seen).toEqual([true])
    expect(handle.inView).toBe(true)
    expect(listeners.length).toBe(0)
  })

  test("scroll direction tracker uses hysteresis", () => {
    const tracker = new ScrollDirectionTracker(5)
    expect(tracker.update(100).direction).toBe("down")
    expect(tracker.update(102).direction).toBe("down")
    expect(tracker.update(90).direction).toBe("up")
    expect(tracker.state.y).toBe(90)
  })
})
