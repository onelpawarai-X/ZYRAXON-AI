// Copyright (c) 2026 onelpawarai. All rights reserved.

export interface Point {
  x: number
  y: number
}

export interface Rect {
  top: number
  left: number
  width: number
  height: number
}

export interface Transform {
  x: number
  y: number
  scaleX: number
  scaleY: number
}

export interface Edges {
  top: number
  right: number
  bottom: number
  left: number
}

export const zeroPoint = (): Point => ({ x: 0, y: 0 })
export const identityTransform = (): Transform => ({ x: 0, y: 0, scaleX: 1, scaleY: 1 })

export function rectFromPoint(point: Point, width = 0, height = 0): Rect {
  return { top: point.y, left: point.x, width, height }
}

export function rectCenter(rect: Rect): Point {
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
}

export function rectRight(rect: Rect): number {
  return rect.left + rect.width
}

export function rectBottom(rect: Rect): number {
  return rect.top + rect.height
}

export function rectCorners(rect: Rect): Point[] {
  return [
    { x: rect.left, y: rect.top },
    { x: rectRight(rect), y: rect.top },
    { x: rectRight(rect), y: rectBottom(rect) },
    { x: rect.left, y: rectBottom(rect) },
  ]
}

export function translateRect(rect: Rect, delta: Point): Rect {
  return { ...rect, left: rect.left + delta.x, top: rect.top + delta.y }
}

export function intersectionArea(a: Rect, b: Rect): number {
  const left = Math.max(a.left, b.left)
  const top = Math.max(a.top, b.top)
  const right = Math.min(rectRight(a), rectRight(b))
  const bottom = Math.min(rectBottom(a), rectBottom(b))
  if (right <= left || bottom <= top) return 0
  return (right - left) * (bottom - top)
}

export function intersects(a: Rect, b: Rect): boolean {
  return intersectionArea(a, b) > 0
}

export function rectContainsPoint(rect: Rect, point: Point): boolean {
  return point.x >= rect.left && point.x <= rectRight(rect) && point.y >= rect.top && point.y <= rectBottom(rect)
}

export function distanceBetween(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

export function distanceToRect(point: Point, rect: Rect): number {
  const clampedX = Math.min(Math.max(point.x, rect.left), rectRight(rect))
  const clampedY = Math.min(Math.max(point.y, rect.top), rectBottom(rect))
  return distanceBetween(point, { x: clampedX, y: clampedY })
}

export function centerDistance(a: Rect, b: Rect): number {
  return distanceBetween(rectCenter(a), rectCenter(b))
}

export function cornerDistance(a: Rect, b: Rect): number {
  let best = Infinity
  for (const from of rectCorners(a)) for (const to of rectCorners(b)) best = Math.min(best, distanceBetween(from, to))
  return best
}

export type RectEdge = "top" | "right" | "bottom" | "left"

export function closestRectEdge(rect: Rect, point: Point): { edge: RectEdge; distance: number } {
  const distances: Array<{ edge: RectEdge; distance: number }> = [
    { edge: "top", distance: Math.abs(point.y - rect.top) },
    { edge: "bottom", distance: Math.abs(point.y - rectBottom(rect)) },
    { edge: "left", distance: Math.abs(point.x - rect.left) },
    { edge: "right", distance: Math.abs(point.x - rectRight(rect)) },
  ]
  distances.sort((a, b) => a.distance - b.distance)
  return distances[0]!
}

export function rectEquals(a: Rect, b: Rect, tolerance = 0.1): boolean {
  return (
    Math.abs(a.top - b.top) <= tolerance &&
    Math.abs(a.left - b.left) <= tolerance &&
    Math.abs(a.width - b.width) <= tolerance &&
    Math.abs(a.height - b.height) <= tolerance
  )
}

export function applyTransform(rect: Rect, transform: Transform): Rect {
  return {
    top: rect.top + transform.y,
    left: rect.left + transform.x,
    width: rect.width * transform.scaleX,
    height: rect.height * transform.scaleY,
  }
}

export function unionRects(rects: readonly Rect[]): Rect {
  if (rects.length === 0) return { top: 0, left: 0, width: 0, height: 0 }
  let top = Infinity
  let left = Infinity
  let right = -Infinity
  let bottom = -Infinity
  for (const rect of rects) {
    top = Math.min(top, rect.top)
    left = Math.min(left, rect.left)
    right = Math.max(right, rectRight(rect))
    bottom = Math.max(bottom, rectBottom(rect))
  }
  return { top, left, width: right - left, height: bottom - top }
}

/** Chooses the axis with the largest movement, used by axis-locked sensors. */
export function dominantAxis(delta: Point): "x" | "y" | "none" {
  if (delta.x === 0 && delta.y === 0) return "none"
  return Math.abs(delta.x) >= Math.abs(delta.y) ? "x" : "y"
}

export function clampPoint(point: Point, bounds: Rect): Point {
  return {
    x: Math.min(Math.max(point.x, bounds.left), rectRight(bounds)),
    y: Math.min(Math.max(point.y, bounds.top), rectBottom(bounds)),
  }
}

export function offsetRectTo(rect: Rect, point: Point): Rect {
  return { ...rect, left: point.x, top: point.y }
}

export function edgesOf(rect: Rect): Edges {
  return { top: rect.top, right: rectRight(rect), bottom: rectBottom(rect), left: rect.left }
}

export function expandRect(rect: Rect, padding: number): Rect {
  return {
    top: rect.top - padding,
    left: rect.left - padding,
    width: rect.width + padding * 2,
    height: rect.height + padding * 2,
  }
}
