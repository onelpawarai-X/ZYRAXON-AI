// Copyright (c) 2026 onelpawarai. All rights reserved.

export type ChartType = "line" | "area" | "bar" | "scatter" | "bubble" | "pie" | "doughnut"

export interface PointDatum {
  x: number
  y: number
  r?: number
}

export type Datum = number | null | PointDatum

export interface ChartDataset {
  label?: string
  data: Datum[]
  color?: string
  fill?: boolean
  tension?: number
  hidden?: boolean
  borderDash?: number[]
  stack?: string
}

export interface ChartData {
  labels?: Array<string | number>
  datasets: ChartDataset[]
}

export type AxisType = "linear" | "category" | "log" | "time"

export interface AxisOptions {
  display?: boolean
  type?: AxisType
  min?: number
  max?: number
  ticks?: { count?: number; format?: (value: number | string) => string; maxRotation?: number }
  grid?: { display?: boolean; color?: string }
  title?: string
  beginAtZero?: boolean
  stacked?: boolean
}

export interface LegendOptions {
  display?: boolean
  position?: "top" | "bottom" | "left" | "right"
  itemSize?: number
  gap?: number
}

export interface ChartOptions {
  width?: number
  height?: number
  padding?: number | { top?: number; right?: number; bottom?: number; left?: number }
  type?: ChartType
  legend?: LegendOptions
  title?: { display?: boolean; text?: string; fontSize?: number; color?: string }
  scales?: { x?: AxisOptions; y?: AxisOptions }
  indexAxis?: "x" | "y"
  stacked?: boolean
  animation?: { duration?: number; easing?: (progress: number) => number }
  bar?: { thickness?: number; maxThickness?: number; gap?: number }
  doughnut?: { innerRadiusRatio?: number }
  colors?: string[]
  grid?: { display?: boolean; color?: string }
  tooltip?: { enabled?: boolean }
  ariaLabel?: string
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface TickMark {
  value: number | string
  position: number
  label: string
}

export interface AxisLayout {
  type: AxisType
  rect: Rect
  ticks: TickMark[]
  scale(value: number | string): number | undefined
  invert(position: number): number | string | undefined
  baseline: number
  title?: string
}

export interface LegendItem {
  label: string
  color: string
  datasetIndex: number
  x: number
  y: number
  width: number
  height: number
  hidden: boolean
}

export interface ChartElement {
  type: "point" | "bar" | "arc"
  datasetIndex: number
  index: number
  value: number | null
  x?: number
  y?: number
  width?: number
  height?: number
  startAngle?: number
  endAngle?: number
  innerRadius?: number
  outerRadius?: number
  color: string
}

export interface ChartLayout {
  width: number
  height: number
  plot: Rect
  xAxis: AxisLayout | null
  yAxis: AxisLayout | null
  legend: LegendItem[]
  title: { text: string; x: number; y: number } | null
  center?: { x: number; y: number; innerRadius: number; outerRadius: number }
}

export interface HitResult {
  datasetIndex: number
  index: number
  element: ChartElement
  distance: number
}

export const DEFAULT_COLORS = ["#4f8ef7", "#f7784f", "#4ff7a1", "#f7e24f", "#c04ff7", "#f74f8e", "#4ff7f0", "#9af74f"]

export function resolveColor(options: ChartOptions, index: number, dataset?: ChartDataset): string {
  if (dataset?.color) return dataset.color
  const palette = options.colors && options.colors.length > 0 ? options.colors : DEFAULT_COLORS
  return palette[index % palette.length]!
}

export function normalizePadding(padding: ChartOptions["padding"]): Required<Rect> {
  if (typeof padding === "number") return { x: padding, y: padding, width: padding, height: padding }
  return {
    x: padding?.left ?? 0,
    y: padding?.top ?? 0,
    width: padding?.right ?? 0,
    height: padding?.bottom ?? 0,
  }
}

export function numericValues(datasets: readonly ChartDataset[], stacked = false): number[] {
  const values: number[] = []
  if (stacked) {
    const totals = new Map<number, number>()
    for (const dataset of datasets) {
      if (dataset.hidden) continue
      dataset.data.forEach((datum, index) => {
        const value = toNumber(datum)
        if (value === null) return
        totals.set(index, (totals.get(index) ?? 0) + value)
      })
    }
    for (const total of totals.values()) values.push(total)
    return values
  }
  for (const dataset of datasets) {
    if (dataset.hidden) continue
    for (const datum of dataset.data) {
      const value = toNumber(datum)
      if (value !== null) values.push(value)
    }
  }
  return values
}

export function toNumber(datum: Datum): number | null {
  if (datum === null || datum === undefined) return null
  if (typeof datum === "number") return Number.isFinite(datum) ? datum : null
  return Number.isFinite(datum.y) ? datum.y : null
}

export function toPoint(datum: Datum, index: number, labels?: Array<string | number>): PointDatum | null {
  if (datum === null || datum === undefined) return null
  if (typeof datum === "number") return { x: index, y: datum }
  if (typeof datum === "object") return { x: datum.x, y: datum.y, r: datum.r }
  void labels
  return null
}

export function extent(values: readonly number[]): [number, number] {
  if (values.length === 0) return [0, 1]
  let min = Number.POSITIVE_INFINITY
  let max = Number.NEGATIVE_INFINITY
  for (const value of values) {
    min = Math.min(min, value)
    max = Math.max(max, value)
  }
  return [min, max]
}

export function formatTickLabel(value: number | string): string {
  if (typeof value === "string") return value
  if (Number.isInteger(value)) return String(value)
  if (Math.abs(value) >= 1000) return value.toLocaleString("en-US", { maximumFractionDigits: 1 })
  return String(Math.round(value * 1000) / 1000)
}

export function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
}

export function easeOutCubic(progress: number): number {
  return 1 - (1 - progress) ** 3
}

export function easeInOutQuad(progress: number): number {
  return progress < 0.5 ? 2 * progress * progress : 1 - (-2 * progress + 2) ** 2 / 2
}

export function interpolateData(previous: ChartData | null, next: ChartData, progress: number): ChartData {
  if (!previous) return next
  return {
    labels: next.labels,
    datasets: next.datasets.map((dataset, datasetIndex) => {
      const before = previous.datasets[datasetIndex]
      return {
        ...dataset,
        data: dataset.data.map((datum, index) => {
          const from = before ? toNumber(before.data[index] ?? null) : null
          const to = toNumber(datum)
          if (to === null) return null
          if (from === null) return to * progress
          return from + (to - from) * progress
        }),
      }
    }),
  }
}
