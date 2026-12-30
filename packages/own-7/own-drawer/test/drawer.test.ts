// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { createManualClock } from "@zyraxon-ai/own-motion-utils"
import {
  DrawerController,
  DrawerStack,
  FocusTrap,
  ScrollLock,
  buildDrawerAria,
  cleanAria,
  createDrawer,
  createDrawerStack,
  createLiveRegion,
  isTabbable,
  normalizeSnapPoints,
} from "../src/index.ts"

const tick = (): Promise<void> => Promise.resolve()

describe("DrawerController", () => {
  test("opens and closes with phases", async () => {
    const drawer = createDrawer({ size: 400 })
    const phases: string[] = []
    drawer.subscribe((state) => phases.push(state.phase))
    drawer.open()
    expect(drawer.currentState.phase).toBe("opening")
    expect(drawer.currentState.height).toBe(1)
    expect(drawer.currentState.translate).toBe(0)
    await tick()
    expect(drawer.currentState.phase).toBe("open")
    drawer.close("overlay")
    expect(drawer.currentState.lastCloseReason).toBe("overlay")
    expect(drawer.currentState.translate).toBe(400)
    await tick()
    expect(drawer.currentState.phase).toBe("closed")
    expect(phases).toEqual(["opening", "open", "closing", "closed"])
  })

  test("honours snap points", async () => {
    const drawer = createDrawer({ size: 500, snapPoints: [0.25, 0.5, 1], defaultSnapPoint: 0.5 })
    drawer.open()
    expect(drawer.currentState.activeSnapPoint).toBe(0.5)
    expect(drawer.currentState.translate).toBe(250)
    const snaps: number[] = []
    const off = drawer.subscribe((state) => snaps.push(state.activeSnapPoint))
    drawer.setSnapPoint(1)
    expect(drawer.currentState.translate).toBe(0)
    expect(snaps).toContain(1)
    drawer.setSnapPoint(0.75)
    expect(drawer.currentState.activeSnapPoint).toBe(1)
    off()
  })

  test("drag follows the pointer and snaps on release", async () => {
    const clock = createManualClock()
    const drawer = new DrawerController({ size: 400, snapPoints: [0.5, 1], clock, dismissible: true })
    drawer.open(1)
    await tick()
    drawer.beginDrag({ position: 0, time: clock.now() })
    expect(drawer.currentState.phase).toBe("dragging")
    drawer.drag(200)
    expect(drawer.currentState.height).toBeCloseTo(0.5, 5)
    expect(drawer.currentState.translate).toBeCloseTo(200, 5)
    drawer.endDrag(0)
    expect(drawer.currentState.activeSnapPoint).toBe(0.5)
    expect(drawer.currentState.phase).toBe("open")
  })

  test("fast dismiss velocity closes the drawer", async () => {
    const clock = createManualClock()
    const reasons: string[] = []
    const drawer = new DrawerController({
      size: 400,
      clock,
      velocityThreshold: 500,
      onOpenChange: (open, reason) => reasons.push(`${open}:${reason}`),
    })
    drawer.open(1)
    await tick()
    drawer.beginDrag({ position: 0, time: clock.now() })
    drawer.drag(20)
    drawer.endDrag(1200, clock.now() + 10)
    expect(drawer.currentState.open).toBe(false)
    expect(drawer.currentState.lastCloseReason).toBe("dismiss")
    expect(reasons).toEqual(["true:open", "false:dismiss"])
  })

  test("dragging past the dismiss threshold closes", async () => {
    const drawer = new DrawerController({ size: 400, dismissible: true, dismissThreshold: 0.4 })
    drawer.open(1)
    await tick()
    drawer.beginDrag({ position: 0 })
    drawer.drag(300)
    drawer.endDrag(0)
    expect(drawer.isOpen).toBe(false)
  })

  test("non-dismissible drawers snap back", async () => {
    const drawer = new DrawerController({ size: 400, dismissible: false, snapPoints: [1] })
    drawer.open(1)
    await tick()
    drawer.beginDrag({ position: 0 })
    drawer.drag(390)
    drawer.endDrag(2000)
    expect(drawer.isOpen).toBe(true)
    expect(drawer.currentState.activeSnapPoint).toBe(1)
  })

  test("cancelDrag restores the previous height", async () => {
    const drawer = new DrawerController({ size: 400 })
    drawer.open(1)
    await tick()
    drawer.beginDrag({ position: 0 })
    drawer.drag(120)
    drawer.cancelDrag()
    expect(drawer.currentState.height).toBe(1)
    expect(drawer.currentState.phase).toBe("open")
  })

  test("previewSnap projects velocity without mutating state", async () => {
    const drawer = new DrawerController({ size: 400, snapPoints: [0.5, 1] })
    drawer.open(1)
    await tick()
    expect(drawer.previewSnap(0)).toBe(1)
    expect(drawer.previewSnap(2000)).toBe(0.5)
    expect(drawer.currentState.activeSnapPoint).toBe(1)
  })

  test("contentStyle respects the side", () => {
    const drawer = new DrawerController({ size: 200, side: "left" })
    drawer.open(1)
    expect(drawer.contentStyle().transform).toBe("translate3d(0px, 0, 0)")
    drawer.close()
    expect(drawer.contentStyle().transform).toBe("translate3d(-200px, 0, 0)")
    const top = new DrawerController({ size: 200, side: "top" })
    top.open(1)
    top.close()
    expect(top.contentStyle().transform).toBe("translate3d(0, -200px, 0)")
  })

  test("escape closes only when open", () => {
    const drawer = new DrawerController()
    expect(drawer.handleEscape()).toBe(false)
    drawer.open()
    expect(drawer.handleEscape()).toBe(true)
    expect(drawer.isOpen).toBe(false)
  })

  test("normalizeSnapPoints handles fractions, percentages and pixels", () => {
    expect(normalizeSnapPoints([0.5, "75%", 200], 400)).toEqual([0.5, 0.5, 0.75])
  })

  test("setSize updates derived translate", async () => {
    const drawer = new DrawerController({ size: 200 })
    drawer.open(0.5)
    await tick()
    drawer.setSize(400)
    expect(drawer.currentState.translate).toBe(200)
  })
})

describe("accessibility", () => {
  test("tabbable detection", () => {
    expect(isTabbable({ tagName: "button" })).toBe(true)
    expect(isTabbable({ tagName: "button", disabled: true })).toBe(false)
    expect(isTabbable({ tagName: "input", type: "hidden" })).toBe(false)
    expect(isTabbable({ tagName: "div" })).toBe(false)
    expect(isTabbable({ tagName: "div", tabIndex: 0 })).toBe(true)
    expect(isTabbable({ tagName: "div", tabIndex: -1 })).toBe(false)
    expect(isTabbable({ tagName: "span", focusable: true })).toBe(true)
  })

  test("focus trap cycles and restores focus", () => {
    const elements = [
      { id: "outside" },
      { id: "a", tagName: "button" },
      { id: "b", tagName: "button" },
      { id: "c", tagName: "button", disabled: true },
    ]
    let active: unknown = elements[0]
    const host = {
      getElements: () => elements,
      describe: (element: unknown) => element as { tagName?: string; disabled?: boolean },
      focus: (element: unknown) => {
        active = element
      },
      getActiveElement: () => active,
    }
    const trap = new FocusTrap(host)
    trap.activate()
    expect(active).toBe(elements[1])
    trap.handleTab(false)
    expect(active).toBe(elements[2])
    trap.handleTab(false)
    expect(active).toBe(elements[1])
    trap.handleTab(true)
    expect(active).toBe(elements[2])
    active = elements[0]
    expect(trap.shouldRestoreFocus()).toBe(true)
    trap.deactivate()
    expect(active).toBe(elements[0])
    expect(trap.isActive).toBe(false)
  })

  test("aria builder produces dialog wiring", () => {
    const aria = buildDrawerAria({ id: "drawer", open: true, side: "bottom" })
    expect(aria.trigger["aria-expanded"]).toBe("true")
    expect(aria.trigger["aria-controls"]).toBe("drawer-content")
    expect(aria.content.role).toBe("dialog")
    expect(aria.content["aria-modal"]).toBe("true")
    expect(aria.content["aria-labelledby"]).toBe("drawer-title")
    expect(aria.overlay["aria-hidden"]).toBe("true")
    const cleaned = cleanAria(buildDrawerAria({ id: "d", open: false, hasTitle: false, hasDescription: false }).content)
    expect(cleaned["aria-labelledby"]).toBeUndefined()
    expect(cleaned["aria-describedby"]).toBeUndefined()
    expect(cleaned["data-state"]).toBe("closed")
  })

  test("live region announcements", () => {
    const region = createLiveRegion()
    region.announce("Opened")
    expect(region.message).toBe("Opened")
    region.announce("Error", "assertive")
    expect(region.message).toBe("! Error")
  })
})

describe("scroll lock", () => {
  test("reference counts and restores styles", () => {
    const styles: Record<string, string> = { overflow: "auto" }
    const scrollCalls: number[] = []
    const port = {
      getScrollY: () => 120,
      setScrollY: (y: number) => scrollCalls.push(y),
      getBodyStyle: () => ({
        setProperty: (name: string, value: string) => {
          styles[name] = value
        },
        removeProperty: (name: string) => {
          delete styles[name]
        },
        getPropertyValue: (name: string) => styles[name] ?? "",
      }),
      getViewportWidth: () => 1000,
      getInnerWidth: () => 1015,
      isTouchDevice: () => true,
    }
    const lock = new ScrollLock(port)
    lock.acquire()
    lock.acquire()
    expect(lock.count).toBe(2)
    expect(styles.overflow).toBe("hidden")
    expect(styles["padding-right"]).toBe("15px")
    expect(styles["touch-action"]).toBe("none")
    lock.release()
    expect(styles.overflow).toBe("hidden")
    lock.release()
    expect(lock.locked).toBe(false)
    expect(styles.overflow).toBe("auto")
    expect(styles["padding-right"]).toBe("")
    expect(scrollCalls).toEqual([120])
    lock.release()
    expect(lock.count).toBe(0)
  })

  test("works without a document port", () => {
    const lock = new ScrollLock()
    lock.acquire()
    expect(lock.locked).toBe(true)
    lock.releaseAll()
    expect(lock.locked).toBe(false)
  })
})

describe("drawer stack", () => {
  test("escape closes the topmost drawer", async () => {
    const stack = createDrawerStack()
    const first = new DrawerController({ size: 300 })
    const second = new DrawerController({ size: 300 })
    first.open()
    stack.push({ id: "first", controller: first, modal: true })
    second.open()
    stack.push({ id: "second", controller: second, modal: true })
    expect(stack.size).toBe(2)
    expect(stack.isTop("second")).toBe(true)
    expect(stack.handleEscape()).toBe(true)
    expect(second.isOpen).toBe(false)
    expect(first.isOpen).toBe(true)
    stack.handleEscape()
    expect(first.isOpen).toBe(false)
    stack.handleEscape()
    expect(stack.handleEscape()).toBe(false)
  })

  test("locks scroll while a modal drawer is open", async () => {
    const styles: Record<string, string> = {}
    const lock = new ScrollLock({
      getScrollY: () => 0,
      setScrollY: () => undefined,
      getBodyStyle: () => ({
        setProperty: (name: string, value: string) => {
          styles[name] = value
        },
        removeProperty: (name: string) => {
          delete styles[name]
        },
        getPropertyValue: () => "",
      }),
      getViewportWidth: () => 1000,
      getInnerWidth: () => 1000,
    })
    const stack = new DrawerStack({ scrollLock: lock })
    const drawer = new DrawerController({ size: 300 })
    drawer.open()
    stack.push({ id: "modal", controller: drawer, modal: true })
    expect(styles.overflow).toBe("hidden")
    stack.remove("modal", "programmatic")
    expect(styles.overflow).toBe("")
    expect(stack.size).toBe(0)
  })

  test("non-modal drawers do not lock scroll", () => {
    const stack = new DrawerStack()
    const drawer = new DrawerController()
    drawer.open()
    stack.push({ id: "popover", controller: drawer, modal: false })
    expect(stack.lock.locked).toBe(false)
    stack.closeAll()
    expect(drawer.isOpen).toBe(false)
  })
})
