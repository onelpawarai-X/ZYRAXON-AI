// Copyright (c) 2026 onelpawarai. All rights reserved.

import {
  clampPoint,
  identityTransform,
  rectBottom,
  rectRight,
  type Point,
  type Rect,
  type Transform,
} from "./geometry.ts"

export interface ModifierArgs {
  transform: Transform
  activeRect: Rect
  containerRect?: Rect
  pointer?: Point
}

export type Modifier = (args: ModifierArgs) => Transform

export const restrictToVerticalAxis: Modifier = ({ transform }) => ({ ...transform, x: 0 })

export const restrictToHorizontalAxis: Modifier = ({ transform }) => ({ ...transform, y: 0 })

export function snapToGrid(grid: number | readonly [number, number]): Modifier {
  const [stepX, stepY] = typeof grid === "number" ? [grid, grid] : grid
  return ({ transform }) => ({
    ...transform,
    x: Math.round(transform.x / stepX) * stepX,
    y: Math.round(transform.y / stepY) * stepY,
  })
}

/** Keeps the dragged rect inside the container, clamping the translation. */
export function restrictToRect(containerRect: Rect): Modifier {
  return ({ transform, activeRect }) => {
    const moved = { ...activeRect, left: activeRect.left + transform.x, top: activeRect.top + transform.y }
    const clamped = clampPoint(
      { x: moved.left, y: moved.top },
      {
        top: containerRect.top,
        left: containerRect.left,
        width: Math.max(0, containerRect.width - activeRect.width),
        height: Math.max(0, containerRect.height - activeRect.height),
      },
    )
    return { ...transform, x: clamped.x - activeRect.left, y: clamped.y - activeRect.top }
  }
}

/** Keeps the dragged rect inside a viewport-like bounds rect. */
export function restrictToWindowEdges(bounds: Rect): Modifier {
  return ({ transform, activeRect }) => clampTransformToBounds(transform, activeRect, bounds)
}

export function createModifier(fn: (args: ModifierArgs) => Partial<Transform>): Modifier {
  return (args) => ({ ...args.transform, ...fn(args) })
}

export function applyModifiers(
  transform: Transform,
  modifiers: readonly Modifier[],
  args: Omit<ModifierArgs, "transform">,
): Transform {
  let current = transform
  for (const modifier of modifiers) current = modifier({ ...args, transform: current })
  return current
}

export function clampTransformToBounds(transform: Transform, activeRect: Rect, bounds: Rect): Transform {
  const maxX = Math.max(0, rectRight(bounds) - rectRight(activeRect))
  const minX = Math.min(0, bounds.left - activeRect.left)
  const maxY = Math.max(0, rectBottom(bounds) - rectBottom(activeRect))
  const minY = Math.min(0, bounds.top - activeRect.top)
  return {
    ...transform,
    x: Math.min(Math.max(transform.x, minX), maxX),
    y: Math.min(Math.max(transform.y, minY), maxY),
  }
}

export const identityModifier: Modifier = ({ transform }) => transform ?? identityTransform()
