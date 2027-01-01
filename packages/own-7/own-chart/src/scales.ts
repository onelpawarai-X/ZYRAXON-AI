// Copyright (c) 2027 onelpawarai. All rights reserved.

import { bandScale, linearScale, logScale, ticks as generateTicks } from "@zyraxon-ai/own-scale"
import {
  extent,
  formatTickLabel,
  numericValues,
  toNumber,
  toPoint,
  type AxisLayout,
  type AxisOptions,
  type AxisType,
  type ChartData,
  type ChartType,
  type TickMark,
} from "./types.ts"

export interface AxisBuildOptions {
  axis: "x" | "y"
  type: ChartType
  options: AxisOptions
  data: ChartData
  length: number
  stacked: boolean
  indexAxis: "x" | "y"
}

function resolveAxisType(axis: "x" | "y", chartType: ChartType, options: AxisOptions, indexAxis: "x" | "y"): AxisType {
  if (options.type) return options.type
  const isValueAxis = axis !== indexAxis
  if (chartType === "scatter" || chartType === "bubble") return isValueAxis ? "linear" : "linear"
  if (chartType === "pie" || chartType === "doughnut") return "category"
  return isValueAxis ? "linear" : "category"
}

export function buildAxis(build: AxisBuildOptions): AxisLayout {
  const type = resolveAxisType(build.axis, build.type, build.options, build.indexAxis)
  const display = build.options.display ?? true
  const tickCount = build.options.ticks?.count ?? 6
  const format = build.options.ticks?.format ?? ((value: number | string) => formatTickLabel(value))

  if (type === "category") {
    const labels =
      build.data.labels?.map(String) ?? build.data.datasets[0]?.data.map((_datum, index) => String(index)) ?? []
    const scale = bandScale(labels, [0, build.length], { padding: 0.2 })
    const ticks: TickMark[] = labels.map((label) => ({
      value: label,
      position: scale(label)! + scale.bandwidth / 2,
      label: format(label),
    }))
    return {
      type,
      rect: { x: 0, y: 0, width: build.length, height: 0 },
      ticks,
      scale: (value) => {
        const position = scale(String(value))
        return position === undefined ? undefined : position + scale.bandwidth / 2
      },
      invert: (position) => scale.invert(position),
      baseline: 0,
      title: build.options.title,
    }
  }

  if (type === "log") {
    const values = numericValues(build.data.datasets, build.stacked).filter((value) => value > 0)
    const [min, max] = values.length > 0 ? extent(values) : [1, 10]
    const scale = logScale(
      [build.options.min ?? Math.max(0.1, min / 2), build.options.max ?? max * 2],
      [0, build.length],
    )
    const tickValues = scale.ticks(tickCount)
    return {
      type,
      rect: { x: 0, y: 0, width: build.length, height: 0 },
      ticks: tickValues.map((value) => ({ value, position: scale(value), label: format(value) })),
      scale: (value) => (Number(value) > 0 ? scale(Number(value)) : undefined),
      invert: (position) => scale.invert(position),
      baseline: 0,
      title: build.options.title,
    }
  }

  const values = numericValues(build.data.datasets, build.stacked)
  let [min, max] = values.length > 0 ? extent(values) : [0, 1]
  if (build.options.beginAtZero) {
    min = Math.min(0, min)
    max = Math.max(0, max)
  }
  if (build.options.min !== undefined) min = build.options.min
  if (build.options.max !== undefined) max = build.options.max
  if (min === max) {
    min -= 1
    max += 1
  }
  const scale = linearScale([min, max], [0, build.length], { nice: true })
  const [niceMin, niceMax] = scale.domain()
  const tickValues = build.options.ticks?.count ? generateTicks(niceMin, niceMax, tickCount) : scale.ticks(tickCount)
  const baselineValue = niceMin <= 0 && niceMax >= 0 ? 0 : niceMin
  return {
    type,
    rect: { x: 0, y: 0, width: build.length, height: 0 },
    ticks: tickValues.map((value) => ({ value, position: scale(value), label: format(value) })),
    scale: (value) => (Number.isFinite(Number(value)) ? scale(Number(value)) : undefined),
    invert: (position) => scale.invert(position),
    baseline: scale(baselineValue),
    title: build.options.title,
  }
}

export function datasetPoints(data: ChartData, datasetIndex: number): Array<{ x: number; y: number; r?: number }> {
  const dataset = data.datasets[datasetIndex]
  if (!dataset) return []
  return dataset.data
    .map((datum, index) => toPoint(datum, index, data.labels))
    .filter((point): point is { x: number; y: number; r?: number } => point !== null)
}

export function valueExtent(data: ChartData, stacked: boolean): [number, number] {
  const values = numericValues(data.datasets, stacked)
  return values.length > 0 ? extent(values) : [0, 1]
}

export function datasetValue(data: ChartData, datasetIndex: number, index: number): number | null {
  const dataset = data.datasets[datasetIndex]
  if (!dataset) return null
  return toNumber(dataset.data[index] ?? null)
}

export function stackOffsets(data: ChartData, index: number, datasetIndex: number): number {
  let offset = 0
  for (let current = 0; current < datasetIndex; current++) {
    const dataset = data.datasets[current]
    if (!dataset || dataset.hidden) continue
    offset += toNumber(dataset.data[index] ?? null) ?? 0
  }
  return offset
}
