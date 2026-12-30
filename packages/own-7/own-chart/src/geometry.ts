// Copyright (c) 2026 onelpawarai. All rights reserved.

export interface XYPoint {
  x: number
  y: number
}

function fmt(value: number): string {
  return String(Math.round(value * 1000) / 1000)
}

/** Straight or monotone-cubic line path. */
export function linePath(points: readonly XYPoint[], tension = 0): string {
  if (points.length === 0) return ""
  if (points.length === 1) return `M${fmt(points[0]!.x)},${fmt(points[0]!.y)}`
  if (tension <= 0)
    return points.map((point, index) => `${index === 0 ? "M" : "L"}${fmt(point.x)},${fmt(point.y)}`).join("")
  return monotoneCubicPath(points)
}

/** Monotone cubic interpolation that never overshoots the data (Fritsch–Carlson). */
export function monotoneCubicPath(points: readonly XYPoint[]): string {
  const count = points.length
  if (count < 3) return linePath(points, 0)
  const slopes: number[] = []
  const tangents: number[] = []
  for (let index = 0; index < count - 1; index++) {
    const dx = points[index + 1]!.x - points[index]!.x
    const dy = points[index + 1]!.y - points[index]!.y
    slopes.push(dx === 0 ? 0 : dy / dx)
  }
  tangents.push(slopes[0]!)
  for (let index = 1; index < count - 1; index++) {
    const previous = slopes[index - 1]!
    const current = slopes[index]!
    if (previous * current <= 0) tangents.push(0)
    else tangents.push((previous + current) / 2)
  }
  tangents.push(slopes[count - 2]!)
  for (let index = 0; index < count - 1; index++) {
    const slope = slopes[index]!
    if (slope === 0) {
      tangents[index] = 0
      tangents[index + 1] = 0
      continue
    }
    const alpha = tangents[index]! / slope
    const beta = tangents[index + 1]! / slope
    const magnitude = Math.hypot(alpha, beta)
    if (magnitude > 3) {
      tangents[index] = (3 * alpha * slope) / magnitude
      tangents[index + 1] = (3 * beta * slope) / magnitude
    }
  }
  let path = `M${fmt(points[0]!.x)},${fmt(points[0]!.y)}`
  for (let index = 0; index < count - 1; index++) {
    const p0 = points[index]!
    const p1 = points[index + 1]!
    const dx = (p1.x - p0.x) / 3
    const c1 = { x: p0.x + dx, y: p0.y + dx * tangents[index]! }
    const c2 = { x: p1.x - dx, y: p1.y - dx * tangents[index + 1]! }
    path += `C${fmt(c1.x)},${fmt(c1.y)} ${fmt(c2.x)},${fmt(c2.y)} ${fmt(p1.x)},${fmt(p1.y)}`
  }
  return path
}

/** Stepped line path (after/before/middle). */
export function stepPath(points: readonly XYPoint[], mode: "before" | "after" | "middle" = "after"): string {
  if (points.length === 0) return ""
  let path = `M${fmt(points[0]!.x)},${fmt(points[0]!.y)}`
  for (let index = 1; index < points.length; index++) {
    const previous = points[index - 1]!
    const current = points[index]!
    if (mode === "middle") {
      const midX = (previous.x + current.x) / 2
      path += `L${fmt(midX)},${fmt(previous.y)}L${fmt(midX)},${fmt(current.y)}L${fmt(current.x)},${fmt(current.y)}`
    } else if (mode === "before") {
      path += `L${fmt(previous.x)},${fmt(current.y)}L${fmt(current.x)},${fmt(current.y)}`
    } else {
      path += `L${fmt(current.x)},${fmt(previous.y)}L${fmt(current.x)},${fmt(current.y)}`
    }
  }
  return path
}

/** Closed area between the line and a baseline. */
export function areaPath(points: readonly XYPoint[], baseline: number, tension = 0): string {
  if (points.length === 0) return ""
  const top = tension > 0 ? monotoneCubicPath(points) : linePath(points, 0)
  const first = points[0]!
  const last = points[points.length - 1]!
  return `${top}L${fmt(last.x)},${fmt(baseline)}L${fmt(first.x)},${fmt(baseline)}Z`
}

export interface BarRect {
  x: number
  y: number
  width: number
  height: number
}

export interface BarLayoutOptions {
  center: number
  bandwidth: number
  valueStart: number
  valueEnd: number
  groupIndex: number
  groupCount: number
  thickness?: number
  maxThickness?: number
  gap?: number
}

/** Computes a bar rectangle inside a category band, honouring grouping and stacking. */
export function barRect(options: BarLayoutOptions): BarRect {
  const gap = options.gap ?? 2
  const groupCount = Math.max(1, options.groupCount)
  const available = Math.max(1, options.bandwidth - gap * 2)
  let width = available / groupCount
  if (options.thickness !== undefined) width = Math.min(width, options.thickness)
  if (options.maxThickness !== undefined) width = Math.min(width, options.maxThickness)
  const offset = (available - width * groupCount) / 2 + options.groupIndex * width
  const x = options.center - options.bandwidth / 2 + gap + offset
  const start = Math.min(options.valueStart, options.valueEnd)
  const end = Math.max(options.valueStart, options.valueEnd)
  return { x, y: start, width: Math.max(1, width), height: Math.max(0, end - start) }
}

export interface Arc {
  startAngle: number
  endAngle: number
  innerRadius: number
  outerRadius: number
  path: string
  midAngle: number
}

export interface ArcOptions {
  centerX: number
  centerY: number
  outerRadius: number
  innerRadius?: number
  startAngle?: number
  totalAngle?: number
  padAngle?: number
}

/** Pie/doughnut arcs computed from raw values. */
export function pieArcs(values: readonly number[], options: ArcOptions): Arc[] {
  const total = values.reduce((sum, value) => sum + Math.max(0, value), 0)
  if (total <= 0) return []
  const startAngle = options.startAngle ?? -Math.PI / 2
  const totalAngle = options.totalAngle ?? Math.PI * 2
  const padAngle = options.padAngle ?? 0
  const innerRadius = options.innerRadius ?? 0
  let angle = startAngle
  return values.map((value) => {
    const sweep = (Math.max(0, value) / total) * totalAngle
    const from = angle + padAngle / 2
    const to = angle + sweep - padAngle / 2
    angle += sweep
    const path = arcPath(options.centerX, options.centerY, innerRadius, options.outerRadius, from, to)
    return {
      startAngle: from,
      endAngle: to,
      innerRadius,
      outerRadius: options.outerRadius,
      path,
      midAngle: (from + to) / 2,
    }
  })
}

export function arcPath(
  cx: number,
  cy: number,
  innerRadius: number,
  outerRadius: number,
  startAngle: number,
  endAngle: number,
): string {
  const sweep = endAngle - startAngle
  const largeArc = sweep > Math.PI ? 1 : 0
  const outerStart = polar(cx, cy, outerRadius, startAngle)
  const outerEnd = polar(cx, cy, outerRadius, endAngle)
  if (innerRadius <= 0) {
    if (sweep >= Math.PI * 2 - 1e-6) {
      return `M${fmt(cx - outerRadius)},${fmt(cy)}A${fmt(outerRadius)},${fmt(outerRadius)} 0 1,1 ${fmt(cx + outerRadius)},${fmt(cy)}A${fmt(outerRadius)},${fmt(outerRadius)} 0 1,1 ${fmt(cx - outerRadius)},${fmt(cy)}Z`
    }
    return `M${fmt(cx)},${fmt(cy)}L${fmt(outerStart.x)},${fmt(outerStart.y)}A${fmt(outerRadius)},${fmt(outerRadius)} 0 ${largeArc},1 ${fmt(outerEnd.x)},${fmt(outerEnd.y)}Z`
  }
  const innerEnd = polar(cx, cy, innerRadius, endAngle)
  const innerStart = polar(cx, cy, innerRadius, startAngle)
  return `M${fmt(outerStart.x)},${fmt(outerStart.y)}A${fmt(outerRadius)},${fmt(outerRadius)} 0 ${largeArc},1 ${fmt(outerEnd.x)},${fmt(outerEnd.y)}L${fmt(innerEnd.x)},${fmt(innerEnd.y)}A${fmt(innerRadius)},${fmt(innerRadius)} 0 ${largeArc},0 ${fmt(innerStart.x)},${fmt(innerStart.y)}Z`
}

export function polar(cx: number, cy: number, radius: number, angle: number): XYPoint {
  return { x: cx + radius * Math.cos(angle), y: cy + radius * Math.sin(angle) }
}

/** Normalises an angle into [0, 2π). */
export function normalizeAngle(angle: number): number {
  const tau = Math.PI * 2
  return ((angle % tau) + tau) % tau
}

export function angleWithin(angle: number, start: number, end: number): boolean {
  const from = normalizeAngle(start)
  const to = normalizeAngle(end)
  const target = normalizeAngle(angle)
  if (from <= to) return target >= from && target <= to
  return target >= from || target <= to
}

export function distance(a: XYPoint, b: XYPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

export function pointInRect(point: XYPoint, rect: { x: number; y: number; width: number; height: number }): boolean {
  return point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height
}

/** Bubble radius scaled by sqrt of the value between min/max radii. */
export function bubbleRadius(value: number, minValue: number, maxValue: number, minRadius = 3, maxRadius = 20): number {
  if (maxValue <= minValue) return minRadius
  const ratio = Math.sqrt(Math.max(0, (value - minValue) / (maxValue - minValue)))
  return minRadius + ratio * (maxRadius - minRadius)
}
