// Copyright (c) 2027 onelpawarai. All rights reserved.

import {
  DragEngine,
  DroppableRegistry,
  type CollisionStrategy,
  type DragSnapshot,
  type Modifier,
  type Point,
  type Rect,
  type Transform,
} from "@zyraxon-ai/own-dnd-core"
import {
  SortableContext,
  buildTransform,
  computeSortableTransforms,
  draggableAttributes,
  droppableAttributes,
  type SortableStrategy,
} from "@zyraxon-ai/own-dnd-dom"
import { arrayMove } from "@zyraxon-ai/own-dnd-helpers"

export interface DndContextOptions {
  collisionStrategy?: CollisionStrategy
  modifiers?: readonly Modifier[]
  activationDistance?: number
  activationDelay?: number
  strategy?: SortableStrategy
  columns?: number
  gap?: number
}

export interface DraggableHandle {
  readonly id: string
  readonly attributes: Record<string, string>
  readonly style: Record<string, string>
  readonly isDragging: boolean
  readonly isOver: boolean
  readonly transform: Transform
  setRect(rect: Rect): void
  begin(point?: Point): void
  end(point?: Point): void
  cancel(): void
  dispose(): void
}

export interface DroppableHandle {
  readonly id: string
  readonly attributes: Record<string, string>
  readonly isOver: boolean
  setRect(rect: Rect): void
  dispose(): void
}

export interface SortableListHandle {
  readonly items: string[]
  readonly transforms: Map<string, Transform>
  readonly activeId: string | null
  readonly overId: string | null
  setItems(items: readonly string[]): void
  setRects(rects: ReadonlyMap<string, Rect>): void
  move(activeId: string, overId: string): string[]
  styleFor(id: string): Record<string, string>
}

export interface DndContext {
  readonly engine: DragEngine
  readonly registry: DroppableRegistry
  draggable(id: string, options?: { rect?: Rect; data?: unknown }): DraggableHandle
  droppable(id: string, options?: { rect?: Rect; data?: unknown }): DroppableHandle
  sortable(options: { items: readonly string[]; strategy?: SortableStrategy; columns?: number }): SortableListHandle
  subscribe(listener: (snapshot: DragSnapshot) => void): () => void
  snapshot(): DragSnapshot
  destroy(): void
}

/**
 * Framework-agnostic context with Solid-friendly accessors. Every handle exposes
 * plain objects so a Solid adapter can wrap them in signals without extra glue.
 */
export function createDndContext(options: DndContextOptions = {}): DndContext {
  const registry = new DroppableRegistry()
  const engine = new DragEngine({
    registry,
    collisionStrategy: options.collisionStrategy,
    modifiers: options.modifiers,
    activationDistance: options.activationDistance,
    activationDelay: options.activationDelay,
  })

  const draggable = (id: string, draggableOptions: { rect?: Rect; data?: unknown } = {}): DraggableHandle => {
    if (draggableOptions.rect) registry.register({ id, rect: draggableOptions.rect, data: draggableOptions.data })
    return {
      id,
      get attributes() {
        return draggableAttributes({ id, active: engine.snapshot.activeId === id, over: engine.snapshot.overId === id })
      },
      get style() {
        const transform =
          engine.snapshot.activeId === id ? engine.snapshot.transform : { x: 0, y: 0, scaleX: 1, scaleY: 1 }
        return { transform: buildTransform(transform), "will-change": "transform" }
      },
      get isDragging() {
        return engine.snapshot.activeId === id && engine.snapshot.status === "dragging"
      },
      get isOver() {
        return engine.snapshot.overId === id
      },
      get transform() {
        return engine.snapshot.activeId === id ? engine.snapshot.transform : { x: 0, y: 0, scaleX: 1, scaleY: 1 }
      },
      setRect(rect) {
        registry.register({ id, rect, data: draggableOptions.data })
      },
      begin(point = { x: 0, y: 0 }) {
        engine.pointerDown(id, point)
        engine.pointerMove({ x: point.x + 1, y: point.y + 1 })
      },
      end(point = { x: 0, y: 0 }) {
        engine.pointerUp(point)
      },
      cancel() {
        engine.cancelDrag()
      },
      dispose() {
        registry.unregister(id)
      },
    }
  }

  const droppable = (id: string, droppableOptions: { rect?: Rect; data?: unknown } = {}): DroppableHandle => {
    if (droppableOptions.rect) registry.register({ id, rect: droppableOptions.rect, data: droppableOptions.data })
    return {
      id,
      get attributes() {
        return droppableAttributes({ id, over: engine.snapshot.overId === id, active: engine.snapshot.activeId === id })
      },
      get isOver() {
        return engine.snapshot.overId === id
      },
      setRect(rect) {
        registry.register({ id, rect, data: droppableOptions.data })
      },
      dispose() {
        registry.unregister(id)
      },
    }
  }

  const sortable = (sortableOptions: {
    items: readonly string[]
    strategy?: SortableStrategy
    columns?: number
  }): SortableListHandle => {
    const context = new SortableContext({
      items: sortableOptions.items,
      strategy: sortableOptions.strategy ?? options.strategy,
      columns: sortableOptions.columns ?? options.columns,
      gap: options.gap,
    })
    return {
      get items() {
        return context.itemIds
      },
      get transforms() {
        const snapshot = engine.snapshot
        return context.getTransforms(snapshot.activeId, snapshot.overId)
      },
      get activeId() {
        return engine.snapshot.activeId
      },
      get overId() {
        return engine.snapshot.overId
      },
      setItems(items) {
        context.setItems(items)
      },
      setRects(rects) {
        context.setRects(rects)
      },
      move(activeId, overId) {
        return context.move(activeId, overId)
      },
      styleFor(id) {
        return {
          transform: buildTransform(
            context.getTransforms(engine.snapshot.activeId, engine.snapshot.overId).get(id) ?? {
              x: 0,
              y: 0,
              scaleX: 1,
              scaleY: 1,
            },
          ),
        }
      },
    }
  }

  return {
    engine,
    registry,
    draggable,
    droppable,
    sortable,
    subscribe: (listener) => engine.subscribe(listener),
    snapshot: () => engine.snapshot,
    destroy: () => engine.destroy(),
  }
}

/** Returns the reordered items for a completed drag, or the original array. */
export function reorderOnDrop(items: readonly string[], activeId: string | null, overId: string | null): string[] {
  if (!activeId || !overId || activeId === overId) return [...items]
  const from = items.indexOf(activeId)
  const to = items.indexOf(overId)
  if (from === -1 || to === -1) return [...items]
  return arrayMove(items, from, to)
}

export interface DragOverlayState {
  visible: boolean
  activeId: string | null
  transform: Transform
  style: Record<string, string>
}

export function dragOverlayState(snapshot: DragSnapshot): DragOverlayState {
  const visible = snapshot.status === "dragging" || snapshot.status === "dropping"
  return {
    visible,
    activeId: snapshot.activeId,
    transform: snapshot.transform,
    style: { transform: buildTransform(snapshot.transform), "pointer-events": "none" },
  }
}

export { computeSortableTransforms }
