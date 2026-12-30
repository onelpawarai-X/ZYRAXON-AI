// Copyright (c) 2026 onelpawarai. All rights reserved.

export interface AnnouncementContext {
  activeId: string
  overId: string | null
  position?: number
  total?: number
}

export interface DragAnnouncements {
  onDragStart(context: AnnouncementContext): string
  onDragOver(context: AnnouncementContext): string
  onDragEnd(context: AnnouncementContext): string
  onDragCancel(context: AnnouncementContext): string
}

const positionText = (context: AnnouncementContext): string =>
  context.position !== undefined && context.total !== undefined ? ` (${context.position} of ${context.total})` : ""

export const defaultAnnouncements: DragAnnouncements = {
  onDragStart: ({ activeId }) => `Picked up draggable item ${activeId}.`,
  onDragOver: ({ activeId, overId, position, total }) =>
    overId
      ? `Draggable item ${activeId} was moved over droppable area ${overId}${positionText({ activeId, overId, position, total })}.`
      : `Draggable item ${activeId} is no longer over a droppable area.`,
  onDragEnd: ({ activeId, overId }) =>
    overId
      ? `Draggable item ${activeId} was dropped over droppable area ${overId}.`
      : `Draggable item ${activeId} was dropped.`,
  onDragCancel: ({ activeId }) => `Dragging was cancelled. Draggable item ${activeId} was dropped.`,
}

export interface LiveRegionPort {
  announce(message: string, priority?: "polite" | "assertive"): void
}

export const screenReaderInstructions =
  "To pick up a draggable item, press Enter or Space. While dragging, use the arrow keys to move the item. Press Enter to drop, or Escape to cancel."

/** Announcer that de-duplicates repeated messages, which screen readers otherwise re-read. */
export class DragAnnouncer {
  private lastMessage = ""
  private readonly messages: DragAnnouncements

  constructor(
    private readonly port: LiveRegionPort,
    messages: Partial<DragAnnouncements> = {},
  ) {
    this.messages = { ...defaultAnnouncements, ...messages }
  }

  announce(
    event: keyof DragAnnouncements,
    context: AnnouncementContext,
    priority: "polite" | "assertive" = "polite",
  ): void {
    const message = this.messages[event](context)
    if (message === this.lastMessage) return
    this.lastMessage = message
    this.port.announce(message, priority)
  }

  get last(): string {
    return this.lastMessage
  }

  reset(): void {
    this.lastMessage = ""
  }
}

/** In-memory live region used by tests and non-DOM adapters. */
export function createMemoryLiveRegion(): LiveRegionPort & {
  readonly history: string[]
  readonly lastMessage: string
} {
  const history: string[] = []
  return {
    announce(message: string) {
      history.push(message)
    },
    get history() {
      return history
    },
    get lastMessage() {
      return history[history.length - 1] ?? ""
    },
  }
}
