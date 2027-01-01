// Copyright (c) 2027 onelpawarai. All rights reserved.

export interface ScrollStylePort {
  setProperty(name: string, value: string): void
  removeProperty(name: string): void
  getPropertyValue?(name: string): string
}

export interface ScrollLockDocumentPort {
  getScrollY(): number
  setScrollY(y: number): void
  getBodyStyle(): ScrollStylePort
  getViewportWidth(): number
  getInnerWidth(): number
  isTouchDevice?(): boolean
}

/** Reference-counted body scroll lock with scrollbar-width compensation. */
export class ScrollLock {
  private locks = 0
  private savedScrollY = 0
  private savedPaddingRight = ""
  private savedOverflow = ""
  private readonly port: ScrollLockDocumentPort | null

  constructor(port?: ScrollLockDocumentPort) {
    this.port = port ?? null
  }

  get locked(): boolean {
    return this.locks > 0
  }

  get count(): number {
    return this.locks
  }

  acquire(): void {
    this.locks += 1
    if (this.locks > 1 || !this.port) return
    this.savedScrollY = this.port.getScrollY()
    const style = this.port.getBodyStyle()
    this.savedOverflow = style.getPropertyValue?.("overflow") ?? ""
    this.savedPaddingRight = style.getPropertyValue?.("padding-right") ?? ""
    const scrollbarWidth = Math.max(0, this.port.getInnerWidth() - this.port.getViewportWidth())
    style.setProperty("overflow", "hidden")
    if (scrollbarWidth > 0) style.setProperty("padding-right", `${scrollbarWidth}px`)
    if (this.port.isTouchDevice?.()) style.setProperty("touch-action", "none")
  }

  release(): void {
    if (this.locks === 0) return
    this.locks -= 1
    if (this.locks > 0 || !this.port) return
    const style = this.port.getBodyStyle()
    style.setProperty("overflow", this.savedOverflow)
    style.setProperty("padding-right", this.savedPaddingRight)
    style.removeProperty("touch-action")
    this.port.setScrollY(this.savedScrollY)
  }

  releaseAll(): void {
    while (this.locks > 0) this.release()
  }
}

/** Browser document port; only construct in a browser environment. */
export function createDocumentScrollLockPort(
  doc: {
    body: {
      style: {
        setProperty(name: string, value: string): void
        removeProperty(name: string): void
        getPropertyValue(name: string): string
      }
    }
    documentElement: { clientWidth: number }
  },
  win: { scrollY: number; innerWidth: number; scrollTo(options: { top: number }): void; ontouchstart?: unknown },
): ScrollLockDocumentPort {
  return {
    getScrollY: () => win.scrollY,
    setScrollY: (y) => win.scrollTo({ top: y }),
    getBodyStyle: () => doc.body.style,
    getViewportWidth: () => doc.documentElement.clientWidth,
    getInnerWidth: () => win.innerWidth,
    isTouchDevice: () => "ontouchstart" in win,
  }
}
