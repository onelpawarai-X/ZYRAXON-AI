// Copyright (c) 2027 onelpawarai. All rights reserved.

import {
  centerDistance,
  closestRectEdge,
  cornerDistance,
  distanceToRect,
  intersectionArea,
  rectContainsPoint,
  type Point,
  type Rect,
  type RectEdge,
} from "./geometry.ts"

export interface Collision {
  id: string
  rect: Rect
  /** Intersection ratio against the active rect (0–1). */
  ratio: number
  distance: number
  edge?: RectEdge
  data?: unknown
}

export interface CollisionArgs {
  activeRect: Rect
  droppableRects: ReadonlyMap<string, Rect>
  pointer?: Point
  activeId?: string
}

export type CollisionStrategy =
  "rectIntersection" | "closestCenter" | "closestCorners" | "pointerWithin" | "closestEdge" | "pointerProximity"

export type CollisionDetector = (args: CollisionArgs) => Collision[]

function activeArea(rect: Rect): number {
  return Math.max(1, rect.width * rect.height)
}

export const rectIntersection: CollisionDetector = ({ activeRect, droppableRects }) => {
  const collisions: Collision[] = []
  for (const [id, rect] of droppableRects) {
    const area = intersectionArea(activeRect, rect)
    if (area <= 0) continue
    collisions.push({ id, rect, ratio: area / activeArea(activeRect), distance: 0 })
  }
  return collisions.sort((a, b) => b.ratio - a.ratio)
}

export const closestCenter: CollisionDetector = ({ activeRect, droppableRects }) => {
  const collisions: Collision[] = []
  for (const [id, rect] of droppableRects)
    collisions.push({ id, rect, ratio: 0, distance: centerDistance(activeRect, rect) })
  return collisions.sort((a, b) => a.distance - b.distance)
}

export const closestCorners: CollisionDetector = ({ activeRect, droppableRects }) => {
  const collisions: Collision[] = []
  for (const [id, rect] of droppableRects)
    collisions.push({ id, rect, ratio: 0, distance: cornerDistance(activeRect, rect) })
  return collisions.sort((a, b) => a.distance - b.distance)
}

export const pointerWithin: CollisionDetector = ({ droppableRects, pointer, activeRect }) => {
  const point = pointer ?? { x: activeRect.left + activeRect.width / 2, y: activeRect.top + activeRect.height / 2 }
  const collisions: Collision[] = []
  for (const [id, rect] of droppableRects) {
    if (!rectContainsPoint(rect, point)) continue
    collisions.push({ id, rect, ratio: 1, distance: distanceToRect(point, rect) })
  }
  return collisions.sort((a, b) => a.distance - b.distance)
}

export const closestEdge: CollisionDetector = (args) => {
  const point = args.pointer ?? {
    x: args.activeRect.left + args.activeRect.width / 2,
    y: args.activeRect.top + args.activeRect.height / 2,
  }
  const collisions: Collision[] = []
  for (const [id, rect] of args.droppableRects) {
    const { edge, distance } = closestRectEdge(rect, point)
    collisions.push({ id, rect, ratio: rectContainsPoint(rect, point) ? 1 : 0, distance, edge })
  }
  return collisions.sort((a, b) => a.distance - b.distance)
}

/** Pointer distance with a small bias towards rects already under the pointer. */
export const pointerProximity: CollisionDetector = (args) => {
  const point = args.pointer ?? {
    x: args.activeRect.left + args.activeRect.width / 2,
    y: args.activeRect.top + args.activeRect.height / 2,
  }
  const collisions: Collision[] = []
  for (const [id, rect] of args.droppableRects) {
    const inside = rectContainsPoint(rect, point)
    collisions.push({ id, rect, ratio: inside ? 1 : 0, distance: distanceToRect(point, rect) - (inside ? 1 : 0) })
  }
  return collisions.sort((a, b) => a.distance - b.distance)
}

const DETECTORS: Record<CollisionStrategy, CollisionDetector> = {
  rectIntersection,
  closestCenter,
  closestCorners,
  pointerWithin,
  closestEdge,
  pointerProximity,
}

export function detectCollisions(strategy: CollisionStrategy | CollisionDetector, args: CollisionArgs): Collision[] {
  const detector = typeof strategy === "function" ? strategy : DETECTORS[strategy]
  return detector(args)
}

/** Filters out the dragged element so a card never collides with itself. */
export function withoutActive(collisions: readonly Collision[], activeId?: string): Collision[] {
  if (!activeId) return [...collisions]
  return collisions.filter((collision) => collision.id !== activeId)
}
