// Copyright (c) 2026 onelpawarai. All rights reserved.

import { bandScale } from "@zyraxon-ai/own-scale"
import { angleWithin, barRect, bubbleRadius, distance, pieArcs, pointInRect, type Arc } from "./geometry.ts"
import { buildAxis, datasetValue, stackOffsets, valueExtent } from "./scales.ts"
import {
  DEFAULT_COLORS,
  extent,
  formatTickLabel,
  interpolateData,
  normalizePadding,
  numericValues,
  resolveColor,
  toNumber,
  toPoint,
  type ChartData,
  type ChartDataset,
  type ChartElement,
  type ChartLayout,
  type ChartOptions,
  type ChartType,
  type HitResult,
  type LegendItem,
  type Rect,
} from "./types.ts"

export interface ChartConfig {
  type?: ChartType
  data: ChartData
  options?: ChartOptions
}

const DEFAULT_WIDTH = 640
const DEFAULT_HEIGHT = 360

/** Headless chart model: layout, geometry, hit-testing and animation state. */
export class Chart {
  data: ChartData
  options: ChartOptions
  readonly type: ChartType
  width: number
  height: number
  private previousData: ChartData | null = null
  private progress = 1

  constructor(config: ChartConfig) {
    this.type = config.type ?? config.options?.type ?? "line"
    this.data = config.data
    this.options = config.options ?? {}
    this.width = this.options.width ?? DEFAULT_WIDTH
    this.height = this.options.height ?? DEFAULT_HEIGHT
  }

  resize(width: number, height: number): void {
    this.width = Math.max(80, width)
    this.height = Math.max(60, height)
  }

  update(data: ChartData, options?: ChartOptions): void {
    this.previousData = this.progress < 1 ? (this.previousData ?? this.data) : this.data
    this.data = data
    if (options) this.options = { ...this.options, ...options }
    this.progress = 0
  }

  setProgress(progress: number): void {
    this.progress = Math.min(1, Math.max(0, progress))
  }

  get animationProgress(): number {
    return this.progress
  }

  /** Data currently rendered (interpolated while animating). */
  get renderData(): ChartData {
    if (this.progress >= 1 || !this.previousData) return this.data
    return interpolateData(this.previousData, this.data, this.progress)
  }

  setDatasetVisibility(index: number, visible: boolean): void {
    const dataset = this.data.datasets[index]
    if (dataset) dataset.hidden = !visible
  }

  toggleDataset(index: number): boolean {
    const dataset = this.data.datasets[index]
    if (!dataset) return false
    dataset.hidden = !dataset.hidden
    return !dataset.hidden
  }

  private isRadial(): boolean {
    return this.type === "pie" || this.type === "doughnut"
  }

  private legendSize(items: number): { width: number; height: number; rows: number } {
    const legend = this.options.legend ?? {}
    if (legend.display === false || items === 0) return { width: 0, height: 0, rows: 0 }
    const gap = legend.gap ?? 12
    const itemSize = legend.itemSize ?? 10
    const perRow = Math.max(1, Math.floor((this.width - 32) / 120))
    const rows = Math.ceil(items / perRow)
    const position = legend.position ?? "top"
    const vertical = position === "left" || position === "right"
    if (vertical) return { width: 140, height: rows * (itemSize + gap), rows }
    return { width: 0, height: rows * (itemSize + gap) + 8, rows }
  }

  layout(): ChartLayout {
    const data = this.renderData
    const padding = normalizePadding(this.options.padding ?? 16)
    const titleVisible = this.options.title?.display !== false && Boolean(this.options.title?.text)
    const titleHeight = titleVisible ? (this.options.title?.fontSize ?? 14) + 14 : 0
    const legendItems = data.datasets.filter((dataset) => !dataset.hidden).length
    const legendBox = this.legendSize(this.isRadial() ? (data.labels?.length ?? 1) : legendItems)
    const legendPosition = this.options.legend?.position ?? "top"
    const outer: Rect = {
      x: padding.x,
      y: padding.y,
      width: Math.max(10, this.width - padding.x - padding.width),
      height: Math.max(10, this.height - padding.y - padding.height),
    }

    const plot: Rect = { ...outer }
    if (titleVisible) {
      plot.y += titleHeight
      plot.height -= titleHeight
    }
    if (legendPosition === "top" && legendBox.height > 0) {
      plot.y += legendBox.height
      plot.height -= legendBox.height
    } else if (legendPosition === "bottom" && legendBox.height > 0) {
      plot.height -= legendBox.height
    } else if (legendPosition === "left" && legendBox.width > 0) {
      plot.x += legendBox.width
      plot.width -= legendBox.width
    } else if (legendPosition === "right" && legendBox.width > 0) {
      plot.width -= legendBox.width
    }

    const title = titleVisible
      ? {
          text: this.options.title!.text!,
          x: outer.x + outer.width / 2,
          y: outer.y + (this.options.title?.fontSize ?? 14),
        }
      : null

    if (this.isRadial()) {
      const radius = Math.max(10, Math.min(plot.width, plot.height) / 2 - 12)
      const innerRatio = this.type === "doughnut" ? (this.options.doughnut?.innerRadiusRatio ?? 0.55) : 0
      const center = {
        x: plot.x + plot.width / 2,
        y: plot.y + plot.height / 2,
        innerRadius: radius * innerRatio,
        outerRadius: radius,
      }
      return {
        width: this.width,
        height: this.height,
        plot,
        xAxis: null,
        yAxis: null,
        legend: this.buildLegend(data, outer, legendBox, legendPosition, true),
        title,
        center,
      }
    }

    const indexAxis = this.options.indexAxis ?? "x"
    const xAxisHeight = 28
    const yAxisWidth = 52
    const xAxisOptions = this.options.scales?.x ?? {}
    const yAxisOptions = this.options.scales?.y ?? {}
    const xDisplay = xAxisOptions.display ?? true
    const yDisplay = yAxisOptions.display ?? true
    const innerPlot: Rect = {
      x: plot.x + (yDisplay ? yAxisWidth : 0),
      y: plot.y,
      width: Math.max(10, plot.width - (yDisplay ? yAxisWidth : 0)),
      height: Math.max(10, plot.height - (xDisplay ? xAxisHeight : 0)),
    }
    const stacked = this.options.stacked ?? false
    const xAxis = buildAxis({
      axis: "x",
      type: this.type,
      options: xAxisOptions,
      data,
      length: innerPlot.width,
      stacked,
      indexAxis,
    })
    const yAxis = buildAxis({
      axis: "y",
      type: this.type,
      options: yAxisOptions,
      data,
      length: innerPlot.height,
      stacked,
      indexAxis,
    })
    xAxis.rect = { x: innerPlot.x, y: innerPlot.y + innerPlot.height, width: innerPlot.width, height: xAxisHeight }
    yAxis.rect = { x: plot.x, y: innerPlot.y, width: yAxisWidth, height: innerPlot.height }
    return {
      width: this.width,
      height: this.height,
      plot: innerPlot,
      xAxis,
      yAxis,
      legend: this.buildLegend(data, outer, legendBox, legendPosition, false),
      title,
    }
  }

  private buildLegend(
    data: ChartData,
    outer: Rect,
    legendBox: { width: number; height: number; rows: number },
    position: string,
    radial: boolean,
  ): LegendItem[] {
    const legend = this.options.legend ?? {}
    if (legend.display === false) return []
    const gap = legend.gap ?? 12
    const itemSize = legend.itemSize ?? 10
    const items: LegendItem[] = []
    const colors = this.options.colors ?? DEFAULT_COLORS
    const entries = radial
      ? (data.labels ?? []).map((label, index) => ({
          label: String(label),
          index,
          color: colors[index % colors.length]!,
        }))
      : data.datasets.map((dataset, index) => ({
          label: dataset.label ?? `Series ${index + 1}`,
          index,
          color: resolveColor(this.options, index, dataset),
        }))
    const perRow = position === "left" || position === "right" ? 1 : Math.max(1, Math.floor((this.width - 32) / 120))
    entries.forEach((entry, entryIndex) => {
      const row = Math.floor(entryIndex / perRow)
      const column = entryIndex % perRow
      const itemWidth = Math.min(116, 20 + entry.label.length * 7)
      items.push({
        label: entry.label,
        color: entry.color,
        datasetIndex: entry.index,
        x:
          position === "left"
            ? outer.x + 8
            : position === "right"
              ? outer.x + outer.width - 132 + column * 120
              : outer.x + 8 + column * 120,
        y:
          position === "left" || position === "right"
            ? outer.y + 16 + row * (itemSize + gap)
            : outer.y + (position === "top" ? 4 : outer.height - legendBox.height + 4) + row * (itemSize + gap),
        width: itemWidth,
        height: itemSize + 4,
        hidden: radial ? false : Boolean(data.datasets[entry.index]?.hidden),
      })
    })
    return items
  }

  /** Geometries for the current frame, in pixel space. */
  getElements(): ChartElement[] {
    const layout = this.layout()
    const data = this.renderData
    const elements: ChartElement[] = []
    const colors = this.options.colors ?? DEFAULT_COLORS
    if (this.isRadial()) {
      const values = data.datasets[0]?.data.map((datum) => toNumber(datum) ?? 0) ?? []
      const arcs = pieArcs(values, {
        centerX: layout.center!.x,
        centerY: layout.center!.y,
        outerRadius: layout.center!.outerRadius,
        innerRadius: layout.center!.innerRadius,
      })
      arcs.forEach((arc: Arc, index) => {
        elements.push({
          type: "arc",
          datasetIndex: 0,
          index,
          value: values[index] ?? null,
          startAngle: arc.startAngle,
          endAngle: arc.endAngle,
          innerRadius: arc.innerRadius,
          outerRadius: arc.outerRadius,
          color: colors[index % colors.length]!,
        })
      })
      return elements
    }

    const xAxis = layout.xAxis!
    const yAxis = layout.yAxis!
    const stacked = this.options.stacked ?? false
    const visibleDatasets = data.datasets.filter((dataset) => !dataset.hidden)
    const groupCount = stacked ? 1 : Math.max(1, visibleDatasets.length)
    const band = bandScale((data.labels ?? []).map(String), [0, layout.plot.width], { padding: 0.2 })
    const bubbleMax = Math.max(1, ...numericValues(data.datasets).map((value) => Math.abs(value)))

    data.datasets.forEach((dataset, datasetIndex) => {
      if (dataset.hidden) return
      const groupIndex = stacked ? 0 : visibleDatasets.indexOf(dataset)
      dataset.data.forEach((datum, index) => {
        const value = toNumber(datum)
        if (value === null) return
        const color = resolveColor(this.options, datasetIndex, dataset)
        if (this.type === "bar") {
          const center = xAxis.scale(String(data.labels?.[index] ?? index))
          if (center === undefined) return
          const offset = stacked ? stackOffsets(data, index, datasetIndex) : 0
          const start = yAxis.scale(offset) ?? yAxis.baseline
          const end = yAxis.scale(offset + value) ?? yAxis.baseline
          const rect = barRect({
            center,
            bandwidth: band.bandwidth,
            valueStart: Math.min(start, end),
            valueEnd: Math.max(start, end),
            groupIndex,
            groupCount,
            thickness: this.options.bar?.thickness,
            maxThickness: this.options.bar?.maxThickness,
            gap: this.options.bar?.gap,
          })
          elements.push({
            type: "bar",
            datasetIndex,
            index,
            value,
            x: layout.plot.x + rect.x,
            y: layout.plot.y + layout.plot.height - (rect.y + rect.height),
            width: rect.width,
            height: rect.height,
            color,
          })
          return
        }
        const point = toPoint(datum, index, data.labels)
        if (!point) return
        const xValue =
          this.type === "scatter" || this.type === "bubble" ? point.x : String(data.labels?.[index] ?? index)
        const x = xAxis.scale(xValue as number | string)
        const y = yAxis.scale(point.y)
        if (x === undefined || y === undefined) return
        const radius = this.type === "bubble" && point.r !== undefined ? bubbleRadius(point.r, 0, bubbleMax) : 3.5
        elements.push({
          type: "point",
          datasetIndex,
          index,
          value,
          x: layout.plot.x + x,
          y: layout.plot.y + layout.plot.height - y,
          width: radius * 2,
          height: radius * 2,
          color,
        })
      })
    })
    return elements
  }

  /** Nearest element to a point in chart coordinates. */
  hitTest(point: { x: number; y: number }, radius = 10): HitResult | null {
    const layout = this.layout()
    const elements = this.getElements()
    let best: HitResult | null = null
    if (this.isRadial()) {
      const center = layout.center!
      const dx = point.x - center.x
      const dy = point.y - center.y
      const rho = Math.hypot(dx, dy)
      if (rho < center.innerRadius || rho > center.outerRadius) return null
      const angle = Math.atan2(dy, dx)
      for (const element of elements) {
        if (angleWithin(angle, element.startAngle!, element.endAngle!)) {
          return { datasetIndex: element.datasetIndex, index: element.index, element, distance: 0 }
        }
      }
      return null
    }
    for (const element of elements) {
      if (element.type === "bar") {
        const rect = { x: element.x!, y: element.y!, width: element.width!, height: element.height! }
        if (pointInRect(point, rect))
          return { datasetIndex: element.datasetIndex, index: element.index, element, distance: 0 }
        continue
      }
      const center = { x: element.x!, y: element.y! }
      const gap = distance(point, center)
      if (gap <= Math.max(radius, (element.width ?? 0) / 2)) {
        if (!best || gap < best.distance)
          best = { datasetIndex: element.datasetIndex, index: element.index, element, distance: gap }
      }
    }
    return best
  }

  /** Tooltip payload for a hover position. */
  tooltip(point: {
    x: number
    y: number
  }): { title: string; label: string; value: number; color: string; datasetIndex: number; index: number } | null {
    const hit = this.hitTest(point)
    if (!hit) return null
    const data = this.renderData
    const dataset = data.datasets[hit.datasetIndex]
    const label = dataset?.label ?? `Series ${hit.datasetIndex + 1}`
    const title = this.isRadial()
      ? String(data.labels?.[hit.index] ?? "")
      : String(data.labels?.[hit.index] ?? `${hit.index}`)
    return {
      title,
      label,
      value: hit.element.value ?? 0,
      color: hit.element.color,
      datasetIndex: hit.datasetIndex,
      index: hit.index,
    }
  }

  /** Human readable summary used for screen readers and SSR fallbacks. */
  describe(): string {
    const data = this.renderData
    const visible = data.datasets.filter((dataset) => !dataset.hidden)
    const parts: string[] = [`${this.type} chart with ${visible.length} series`]
    if (data.labels && data.labels.length > 0) {
      parts.push(
        `${data.labels.length} categories from ${String(data.labels[0])} to ${String(data.labels[data.labels.length - 1])}`,
      )
    }
    const values = numericValues(data.datasets, this.options.stacked ?? false)
    if (values.length > 0) {
      const [min, max] = extent(values)
      parts.push(`values range from ${formatTickLabel(min)} to ${formatTickLabel(max)}`)
    }
    for (const dataset of visible) {
      const seriesValues = dataset.data
        .map((datum) => toNumber(datum))
        .filter((value): value is number => value !== null)
      if (seriesValues.length === 0) continue
      const [min, max] = extent(seriesValues)
      const total = seriesValues.reduce((sum, value) => sum + value, 0)
      parts.push(
        `${dataset.label ?? "series"}: min ${formatTickLabel(min)}, max ${formatTickLabel(max)}, total ${formatTickLabel(total)}`,
      )
    }
    return parts.join("; ")
  }

  get ariaLabel(): string {
    return this.options.ariaLabel ?? this.describe()
  }

  /** Value at a dataset/index pair (post-animation). */
  valueAt(datasetIndex: number, index: number): number | null {
    return datasetValue(this.renderData, datasetIndex, index)
  }

  get datasets(): ChartDataset[] {
    return this.data.datasets
  }

  clone(): Chart {
    return new Chart({ type: this.type, data: structuredClone(this.data), options: structuredClone(this.options) })
  }
}

export function createChart(config: ChartConfig): Chart {
  return new Chart(config)
}

export { valueExtent }
