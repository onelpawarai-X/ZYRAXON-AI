// Copyright (c) 2027 onelpawarai. All rights reserved.

export interface TabbableInfo {
  tagName?: string
  type?: string
  disabled?: boolean
  hidden?: boolean
  tabIndex?: number
  isContentEditable?: boolean
  hasNegativeTabIndex?: boolean
  focusable?: boolean
}

const NON_TABBABLE_TAGS = new Set(["div", "span", "section", "p", "img", "svg", "canvas", "audio", "video"])
const NON_TABBABLE_INPUT_TYPES = new Set(["hidden", "file"])

export function isTabbable(info: TabbableInfo): boolean {
  if (info.disabled || info.hidden) return false
  if (info.tabIndex !== undefined && info.tabIndex < 0) return false
  if (info.hasNegativeTabIndex) return false
  if (info.focusable) return true
  if (info.isContentEditable) return true
  if (info.tagName && NON_TABBABLE_TAGS.has(info.tagName)) return info.tabIndex !== undefined && info.tabIndex >= 0
  if (info.tagName === "input" && info.type && NON_TABBABLE_INPUT_TYPES.has(info.type)) return false
  if (info.tagName === "a" || info.tagName === "button" || info.tagName === "select" || info.tagName === "textarea")
    return true
  if (info.tagName === "input") return true
  return info.tabIndex !== undefined && info.tabIndex >= 0
}

export interface FocusHost {
  getElements(): readonly unknown[]
  describe(element: unknown): TabbableInfo
  focus(element: unknown): void
  getActiveElement(): unknown
}

export interface FocusTrapOptions {
  initialFocus?: unknown
  returnFocus?: unknown
  loop?: boolean
}

/** Focus containment for modal drawers, driven by an injected host abstraction. */
export class FocusTrap {
  private active = false
  private previouslyFocused: unknown = null
  private readonly loop: boolean

  constructor(
    private readonly host: FocusHost,
    private readonly options: FocusTrapOptions = {},
  ) {
    this.loop = options.loop ?? true
  }

  get isActive(): boolean {
    return this.active
  }

  tabbables(): unknown[] {
    return this.host.getElements().filter((element) => isTabbable(this.host.describe(element)))
  }

  activate(): void {
    if (this.active) return
    this.active = true
    this.previouslyFocused = this.options.returnFocus ?? this.host.getActiveElement()
    const initial = this.options.initialFocus ?? this.tabbables()[0]
    if (initial) this.host.focus(initial)
  }

  deactivate(): void {
    if (!this.active) return
    this.active = false
    const target = this.options.returnFocus ?? this.previouslyFocused
    if (target) this.host.focus(target)
    this.previouslyFocused = null
  }

  /** Moves focus inside the trap, wrapping at both ends. */
  handleTab(shift: boolean): void {
    if (!this.active) return
    const tabbables = this.tabbables()
    if (tabbables.length === 0) return
    const current = this.host.getActiveElement()
    const index = tabbables.indexOf(current)
    if (index === -1) {
      this.host.focus(shift ? tabbables[tabbables.length - 1] : tabbables[0])
      return
    }
    const nextIndex = shift ? index - 1 : index + 1
    if (nextIndex < 0) {
      if (this.loop) this.host.focus(tabbables[tabbables.length - 1])
      return
    }
    if (nextIndex >= tabbables.length) {
      if (this.loop) this.host.focus(tabbables[0])
      return
    }
    this.host.focus(tabbables[nextIndex])
  }

  /** True when focus currently sits outside the trap and must be pulled back. */
  shouldRestoreFocus(): boolean {
    if (!this.active) return false
    return !this.tabbables().includes(this.host.getActiveElement())
  }
}

export interface DrawerAriaOptions {
  id: string
  open: boolean
  modal?: boolean
  side?: "bottom" | "top" | "left" | "right"
  hasTitle?: boolean
  hasDescription?: boolean
  triggerId?: string
  contentId?: string
}

export interface DrawerAria {
  trigger: Record<string, string>
  content: Record<string, string>
  overlay: Record<string, string>
  title: Record<string, string>
  description: Record<string, string>
  handle: Record<string, string>
}

/** ARIA wiring shared by every drawer surface, so adapters stay declarative. */
export function buildDrawerAria(options: DrawerAriaOptions): DrawerAria {
  const contentId = options.contentId ?? `${options.id}-content`
  const triggerId = options.triggerId ?? `${options.id}-trigger`
  const titleId = `${options.id}-title`
  const descriptionId = `${options.id}-description`
  const modal = options.modal ?? true
  return {
    trigger: {
      id: triggerId,
      "aria-haspopup": "dialog",
      "aria-expanded": String(options.open),
      "aria-controls": contentId,
      "data-state": options.open ? "open" : "closed",
    },
    content: {
      id: contentId,
      role: "dialog",
      "aria-modal": String(modal),
      "aria-labelledby": options.hasTitle === false ? "" : titleId,
      "aria-describedby": options.hasDescription === false ? "" : descriptionId,
      tabindex: "-1",
      "data-state": options.open ? "open" : "closed",
      "data-side": options.side ?? "bottom",
    },
    overlay: {
      "aria-hidden": "true",
      "data-state": options.open ? "open" : "closed",
    },
    title: { id: titleId },
    description: { id: descriptionId },
    handle: {
      "aria-hidden": "true",
      role: "presentation",
      "data-state": options.open ? "open" : "closed",
    },
  }
}

/** Removes empty aria-labelledby/describedby attributes, which some screen readers announce. */
export function cleanAria(aria: Record<string, string>): Record<string, string> {
  const output: Record<string, string> = {}
  for (const [key, value] of Object.entries(aria)) {
    if (value === "" && (key === "aria-labelledby" || key === "aria-describedby")) continue
    output[key] = value
  }
  return output
}

export interface LiveRegion {
  announce(message: string, priority?: "polite" | "assertive"): void
  readonly message: string
}

/** Polite live-region announcer for snap changes and dismissals. */
export function createLiveRegion(): LiveRegion {
  let message = ""
  return {
    get message() {
      return message
    },
    announce(next, priority = "polite") {
      message = `${priority === "assertive" ? "! " : ""}${next}`
    },
  }
}
