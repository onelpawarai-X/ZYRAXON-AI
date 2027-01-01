// Copyright (c) 2027 onelpawarai. All rights reserved.

import { areaPath, linePath, pieArcs, polar } from "./geometry.ts"
import { datasetPoints } from "./scales.ts"
import { escapeXml, resolveColor, toNumber, toPoint, type ChartElement, type ChartLayout } from "./types.ts"
import type { Chart } from "./chart.ts"

export interface SvgOptions {
  fontFamily?: string
  background?: string
  gridColor?: string
  axisColor?: string
  textColor?: string
  lineWidth?: number
  pointRadius?: number
}

const DEFAULTS: Required<SvgOptions> = {
  fontFamily: "'Inter', system-ui, -apple-system, sans-serif",
  background: "transparent",
  gridColor: "#e5e7eb",
  axisColor: "#9ca3af",
  textColor: "#374151",
  lineWidth: 2,
  pointRadius: 3,
}

/** Renders the chart to a standalone SVG string (SSR-safe, no DOM required). */
export function renderChart(chart: Chart, options: SvgOptions = {}): string {
  const settings = { ...DEFAULTS, ...options }
  const layout = chart.layout()
  const elements = chart.getElements()
  const parts: string[] = []
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${layout.width}" height="${layout.height}" viewBox="0 0 ${layout.width} ${layout.height}" role="img" aria-label="${escapeXml(chart.ariaLabel)}" font-family="${escapeXml(settings.fontFamily)}">`,
  )
  parts.push(`<title>${escapeXml(chart.options.title?.text ?? `${chart.type} chart`)}</title>`)
  parts.push(`<desc>${escapeXml(chart.describe())}</desc>`)
  if (settings.background !== "transparent")
    parts.push(`<rect width="${layout.width}" height="${layout.height}" fill="${settings.background}"/>`)

  if (layout.title) {
    parts.push(
      `<text x="${layout.title.x}" y="${layout.title.y}" text-anchor="middle" font-size="${chart.options.title?.fontSize ?? 14}" font-weight="600" fill="${chart.options.title?.color ?? settings.textColor}">${escapeXml(layout.title.text)}</text>`,
    )
  }

  if (layout.xAxis && layout.yAxis) {
    parts.push(renderAxes(chart, layout, settings))
  }

  if (chart.type === "bar") {
    parts.push(...elements.filter((element) => element.type === "bar").map((element) => renderBar(element, layout)))
  } else if (chart.type === "pie" || chart.type === "doughnut") {
    parts.push(...renderArcs(elements, layout, settings))
  } else {
    parts.push(renderSeries(chart, layout, settings))
  }

  parts.push(renderLegend(layout, settings))
  parts.push("</svg>")
  return parts.join("")
}

function renderAxes(chart: Chart, layout: ChartLayout, settings: Required<SvgOptions>): string {
  const parts: string[] = []
  const xAxis = layout.xAxis!
  const yAxis = layout.yAxis!
  const gridDisplay = chart.options.grid?.display ?? true
  const gridColor = chart.options.grid?.color ?? settings.gridColor

  if (gridDisplay) {
    for (const tick of yAxis.ticks) {
      const y = layout.plot.y + layout.plot.height - tick.position
      parts.push(
        `<line x1="${layout.plot.x}" y1="${y}" x2="${layout.plot.x + layout.plot.width}" y2="${y}" stroke="${gridColor}" stroke-width="1" stroke-dasharray="2,3"/>`,
      )
    }
  }
  parts.push(
    `<line x1="${layout.plot.x}" y1="${layout.plot.y + layout.plot.height}" x2="${layout.plot.x + layout.plot.width}" y2="${layout.plot.y + layout.plot.height}" stroke="${settings.axisColor}"/>`,
  )
  parts.push(
    `<line x1="${layout.plot.x}" y1="${layout.plot.y}" x2="${layout.plot.x}" y2="${layout.plot.y + layout.plot.height}" stroke="${settings.axisColor}"/>`,
  )

  for (const tick of yAxis.ticks) {
    const y = layout.plot.y + layout.plot.height - tick.position
    parts.push(
      `<text x="${layout.plot.x - 8}" y="${y + 4}" text-anchor="end" font-size="11" fill="${settings.textColor}">${escapeXml(tick.label)}</text>`,
    )
  }
  for (const tick of xAxis.ticks) {
    const x = layout.plot.x + tick.position
    parts.push(
      `<text x="${x}" y="${layout.plot.y + layout.plot.height + 18}" text-anchor="middle" font-size="11" fill="${settings.textColor}">${escapeXml(tick.label)}</text>`,
    )
  }
  if (xAxis.title)
    parts.push(
      `<text x="${layout.plot.x + layout.plot.width / 2}" y="${layout.plot.y + layout.plot.height + 40}" text-anchor="middle" font-size="11" fill="${settings.textColor}">${escapeXml(xAxis.title)}</text>`,
    )
  if (yAxis.title)
    parts.push(
      `<text x="${layout.plot.x - 40}" y="${layout.plot.y + layout.plot.height / 2}" text-anchor="middle" transform="rotate(-90 ${layout.plot.x - 40} ${layout.plot.y + layout.plot.height / 2})" font-size="11" fill="${settings.textColor}">${escapeXml(yAxis.title)}</text>`,
    )
  return parts.join("")
}

function renderSeries(chart: Chart, layout: ChartLayout, settings: Required<SvgOptions>): string {
  const parts: string[] = []
  const data = chart.renderData
  const xAxis = layout.xAxis!
  const yAxis = layout.yAxis!
  data.datasets.forEach((dataset, datasetIndex) => {
    if (dataset.hidden) return
    const color = resolveColor(chart.options, datasetIndex, dataset)
    const points = dataset.data
      .map((datum, index) => {
        const point = toPoint(datum, index, data.labels)
        if (!point) return null
        const xValue =
          chart.type === "scatter" || chart.type === "bubble" ? point.x : String(data.labels?.[index] ?? index)
        const x = xAxis.scale(xValue as number | string)
        const y = yAxis.scale(point.y)
        if (x === undefined || y === undefined) return null
        return { x: layout.plot.x + x, y: layout.plot.y + layout.plot.height - y, r: point.r }
      })
      .filter((point): point is { x: number; y: number; r: number | undefined } => point !== null)
    if (points.length === 0) return
    const tension = dataset.tension ?? (chart.type === "line" || chart.type === "area" ? 0 : 0)
    if (chart.type === "line" || chart.type === "area") {
      if (dataset.fill || chart.type === "area") {
        parts.push(
          `<path d="${areaPath(points, layout.plot.y + layout.plot.height, tension)}" fill="${color}" fill-opacity="0.18" stroke="none"/>`,
        )
      }
      parts.push(
        `<path d="${linePath(points, tension)}" fill="none" stroke="${color}" stroke-width="${settings.lineWidth}" stroke-linecap="round" stroke-linejoin="round"${dataset.borderDash ? ` stroke-dasharray="${dataset.borderDash.join(",")}"` : ""}/>`,
      )
    }
    for (const point of points) {
      const radius =
        chart.type === "bubble" && point.r !== undefined ? Math.max(3, Math.sqrt(point.r) * 2) : settings.pointRadius
      parts.push(
        `<circle cx="${round(point.x)}" cy="${round(point.y)}" r="${round(radius)}" fill="${color}" stroke="#fff" stroke-width="1"/>`,
      )
    }
  })
  return parts.join("")
}

function renderBar(element: ChartElement, layout: ChartLayout): string {
  void layout
  return `<rect x="${round(element.x!)}" y="${round(element.y!)}" width="${round(element.width!)}" height="${round(element.height!)}" fill="${element.color}" rx="2"/>`
}

function renderArcs(elements: ChartElement[], layout: ChartLayout, settings: Required<SvgOptions>): string[] {
  const center = layout.center!
  return elements.map((element) => {
    const values = element.value ?? 0
    const arcs = pieArcs([values], {
      centerX: center.x,
      centerY: center.y,
      outerRadius: element.outerRadius!,
      innerRadius: element.innerRadius!,
      startAngle: element.startAngle,
      totalAngle: element.endAngle! - element.startAngle!,
    })
    const mid = polar(
      center.x,
      center.y,
      (element.innerRadius! + element.outerRadius!) / 2,
      (element.startAngle! + element.endAngle!) / 2,
    )
    void settings
    return `<path d="${arcs[0]?.path ?? ""}" fill="${element.color}" stroke="#fff" stroke-width="1"><title>${escapeXml(String(values))}</title></path><text x="${round(mid.x)}" y="${round(mid.y)}" text-anchor="middle" font-size="10" fill="#fff">${escapeXml(String(values))}</text>`
  })
}

function renderLegend(layout: ChartLayout, settings: Required<SvgOptions>): string {
  if (layout.legend.length === 0) return ""
  const parts: string[] = []
  for (const item of layout.legend) {
    parts.push(
      `<rect x="${item.x}" y="${item.y}" width="10" height="10" rx="2" fill="${item.color}" opacity="${item.hidden ? 0.3 : 1}"/>`,
    )
    parts.push(
      `<text x="${item.x + 16}" y="${item.y + 9}" font-size="11" fill="${settings.textColor}" opacity="${item.hidden ? 0.4 : 1}">${escapeXml(item.label)}</text>`,
    )
  }
  return parts.join("")
}

function round(value: number): number {
  return Math.round(value * 100) / 100
}

export { datasetPoints, toNumber }
