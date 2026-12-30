// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import {
  Chart,
  DEFAULT_COLORS,
  areaPath,
  arcPath,
  barRect,
  bubbleRadius,
  createChart,
  easeInOutQuad,
  easeOutCubic,
  interpolateData,
  linePath,
  monotoneCubicPath,
  pieArcs,
  pointInRect,
  renderChart,
  stepPath,
} from "../src/index.ts"

const lineData = {
  labels: ["Jan", "Feb", "Mar", "Apr"],
  datasets: [
    { label: "Revenue", data: [10, 20, 15, 30] },
    { label: "Costs", data: [5, 8, 12, 9] },
  ],
}

describe("geometry", () => {
  test("line paths", () => {
    expect(linePath([])).toBe("")
    expect(linePath([{ x: 1, y: 2 }])).toBe("M1,2")
    expect(
      linePath([
        { x: 0, y: 0 },
        { x: 10, y: 20 },
      ]),
    ).toBe("M0,0L10,20")
    const smooth = monotoneCubicPath([
      { x: 0, y: 0 },
      { x: 10, y: 10 },
      { x: 20, y: 0 },
    ])
    expect(smooth.startsWith("M0,0C")).toBe(true)
    expect(smooth).not.toContain("NaN")
    const flat = monotoneCubicPath([
      { x: 0, y: 5 },
      { x: 10, y: 5 },
      { x: 20, y: 5 },
    ])
    expect(flat).not.toContain("NaN")
  })

  test("step and area paths", () => {
    const points = [
      { x: 0, y: 0 },
      { x: 10, y: 10 },
    ]
    expect(stepPath(points, "after")).toBe("M0,0L10,0L10,10")
    expect(stepPath(points, "before")).toBe("M0,0L0,10L10,10")
    expect(stepPath(points, "middle")).toBe("M0,0L5,0L5,10L10,10")
    expect(areaPath(points, 100)).toBe("M0,0L10,10L10,100L0,100Z")
    expect(areaPath([], 0)).toBe("")
    expect(stepPath([])).toBe("")
  })

  test("bar rectangles respect grouping", () => {
    const first = barRect({ center: 100, bandwidth: 40, valueStart: 200, valueEnd: 100, groupIndex: 0, groupCount: 2 })
    const second = barRect({ center: 100, bandwidth: 40, valueStart: 200, valueEnd: 120, groupIndex: 1, groupCount: 2 })
    expect(first.x).toBeLessThan(second.x)
    expect(first.y).toBe(100)
    expect(first.height).toBe(100)
    expect(first.width).toBeCloseTo(second.width, 6)
    const capped = barRect({
      center: 100,
      bandwidth: 40,
      valueStart: 0,
      valueEnd: 50,
      groupIndex: 0,
      groupCount: 1,
      maxThickness: 8,
    })
    expect(capped.width).toBe(8)
  })

  test("pie arcs", () => {
    const arcs = pieArcs([1, 1, 2], { centerX: 100, centerY: 100, outerRadius: 50 })
    expect(arcs.length).toBe(3)
    const total = arcs.reduce((sum, arc) => sum + (arc.endAngle - arc.startAngle), 0)
    expect(total).toBeCloseTo(Math.PI * 2, 6)
    expect(arcs[2]!.endAngle - arcs[2]!.startAngle).toBeCloseTo(Math.PI, 6)
    expect(arcs[0]!.path).toContain("A50,50")
    const doughnut = pieArcs([1, 1], { centerX: 100, centerY: 100, outerRadius: 50, innerRadius: 25 })
    expect(doughnut[0]!.path).toContain("A25,25")
    expect(pieArcs([0, 0], { centerX: 0, centerY: 0, outerRadius: 10 })).toEqual([])
    const full = arcPath(0, 0, 0, 10, 0, Math.PI * 2)
    expect(full).toContain("A10,10")
  })

  test("hit helpers", () => {
    expect(pointInRect({ x: 5, y: 5 }, { x: 0, y: 0, width: 10, height: 10 })).toBe(true)
    expect(pointInRect({ x: 15, y: 5 }, { x: 0, y: 0, width: 10, height: 10 })).toBe(false)
    expect(bubbleRadius(50, 0, 100, 5, 25)).toBeCloseTo(5 + Math.sqrt(0.5) * 20, 6)
    expect(bubbleRadius(10, 5, 5, 3, 9)).toBe(3)
  })
})

describe("chart model", () => {
  test("line chart layout and elements", () => {
    const chart = new Chart({ type: "line", data: lineData, options: { title: { text: "Sales" } } })
    const layout = chart.layout()
    expect(layout.plot.width).toBeGreaterThan(0)
    expect(layout.xAxis!.ticks.map((tick) => tick.label)).toEqual(["Jan", "Feb", "Mar", "Apr"])
    expect(layout.yAxis!.ticks.length).toBeGreaterThan(2)
    expect(layout.title!.text).toBe("Sales")
    const elements = chart.getElements()
    expect(elements.length).toBe(8)
    expect(elements.every((element) => element.type === "point")).toBe(true)
    expect(elements[0]!.x).toBeGreaterThan(0)
  })

  test("bar chart with stacking and grouping", () => {
    const grouped = new Chart({ type: "bar", data: lineData })
    const groupedElements = grouped.getElements()
    expect(groupedElements.every((element) => element.type === "bar")).toBe(true)
    expect(groupedElements[0]!.x!).not.toBeCloseTo(groupedElements[1]!.x!, 1)
    const stacked = new Chart({ type: "bar", data: lineData, options: { stacked: true } })
    const stackedElements = stacked.getElements()
    expect(stackedElements[2]!.y!).toBeLessThan(stackedElements[0]!.y!)
  })

  test("pie and doughnut charts", () => {
    const chart = new Chart({ type: "pie", data: { labels: ["A", "B", "C"], datasets: [{ data: [3, 2, 1] }] } })
    const elements = chart.getElements()
    expect(elements.length).toBe(3)
    expect(elements[0]!.type).toBe("arc")
    expect(chart.layout().center!.innerRadius).toBe(0)
    const doughnut = new Chart({ type: "doughnut", data: { labels: ["A", "B"], datasets: [{ data: [1, 1] }] } })
    expect(doughnut.layout().center!.innerRadius).toBeGreaterThan(0)
  })

  test("hit testing and tooltips", () => {
    const chart = new Chart({ type: "bar", data: lineData, options: { legend: { display: false } } })
    const bar = chart.getElements()[0]!
    const hit = chart.hitTest({ x: bar.x! + bar.width! / 2, y: bar.y! + bar.height! / 2 })!
    expect(hit.datasetIndex).toBe(0)
    expect(hit.index).toBe(0)
    expect(chart.hitTest({ x: -100, y: -100 })).toBeNull()
    const tooltip = chart.tooltip({ x: bar.x! + bar.width! / 2, y: bar.y! + bar.height! / 2 })!
    expect(tooltip.label).toBe("Revenue")
    expect(tooltip.value).toBe(10)
    expect(tooltip.title).toBe("Jan")
    expect(chart.tooltip({ x: -100, y: -100 })).toBeNull()
  })

  test("pie hit testing uses angle and radius", () => {
    const chart = new Chart({
      type: "pie",
      data: { labels: ["A", "B"], datasets: [{ data: [1, 1] }] },
      options: { legend: { display: false } },
    })
    const center = chart.layout().center!
    const hit = chart.hitTest({ x: center.x + center.outerRadius / 2, y: center.y - 1 })
    expect(hit!.index).toBe(0)
    expect(chart.hitTest({ x: center.x, y: center.y - center.outerRadius - 20 })).toBeNull()
  })

  test("dataset visibility and toggle", () => {
    const chart = new Chart({ type: "line", data: structuredClone(lineData) })
    expect(chart.getElements().length).toBe(8)
    expect(chart.toggleDataset(0)).toBe(false)
    expect(chart.getElements().length).toBe(4)
    expect(chart.toggleDataset(0)).toBe(true)
    chart.setDatasetVisibility(1, false)
    expect(chart.datasets[1]!.hidden).toBe(true)
    expect(chart.layout().legend.find((item) => item.datasetIndex === 1)!.hidden).toBe(true)
  })

  test("animation interpolation", () => {
    const chart = new Chart({ type: "line", data: structuredClone(lineData) })
    chart.update({
      labels: lineData.labels,
      datasets: [
        { label: "Revenue", data: [20, 40, 30, 60] },
        { label: "Costs", data: [10, 16, 24, 18] },
      ],
    })
    expect(chart.animationProgress).toBe(0)
    chart.setProgress(0.5)
    expect(chart.valueAt(0, 0)).toBeCloseTo(15, 6)
    chart.setProgress(1)
    expect(chart.valueAt(0, 0)).toBe(20)
    const blended = interpolateData(
      { labels: ["a"], datasets: [{ data: [0] }] },
      { labels: ["a"], datasets: [{ data: [10] }] },
      0.25,
    )
    expect(blended.datasets[0]!.data[0]).toBe(2.5)
    expect(interpolateData(null, lineData, 0.5)).toBe(lineData)
    expect(easeOutCubic(0.5)).toBeCloseTo(0.875, 6)
    expect(easeInOutQuad(0.25)).toBeCloseTo(0.125, 6)
  })

  test("describe and aria label", () => {
    const chart = new Chart({ type: "line", data: lineData })
    const description = chart.describe()
    expect(description).toContain("line chart with 2 series")
    expect(description).toContain("Revenue")
    expect(description).toContain("values range")
    expect(chart.ariaLabel).toBe(description)
    const labelled = new Chart({ type: "line", data: lineData, options: { ariaLabel: "custom" } })
    expect(labelled.ariaLabel).toBe("custom")
  })

  test("resize, clone and scatter", () => {
    const chart = createChart({
      type: "scatter",
      data: {
        datasets: [
          {
            data: [
              { x: 1, y: 2 },
              { x: 2, y: 4 },
            ],
          },
        ],
      },
    })
    expect(chart.getElements().length).toBe(2)
    chart.resize(320, 200)
    expect(chart.width).toBe(320)
    const clone = chart.clone()
    clone.resize(500, 500)
    expect(chart.width).toBe(320)
    expect(clone.width).toBe(500)
    const bubble = new Chart({
      type: "bubble",
      data: {
        datasets: [
          {
            data: [
              { x: 1, y: 1, r: 10 },
              { x: 2, y: 2, r: 40 },
            ],
          },
        ],
      },
    })
    const elements = bubble.getElements()
    expect(elements[1]!.width!).toBeGreaterThan(elements[0]!.width!)
  })

  test("legend layout positions", () => {
    const top = new Chart({ type: "line", data: lineData, options: { legend: { position: "top" } } }).layout()
    expect(top.legend.length).toBe(2)
    expect(top.legend[0]!.y).toBeLessThan(top.plot.y + 1)
    const right = new Chart({ type: "line", data: lineData, options: { legend: { position: "right" } } }).layout()
    expect(right.legend[0]!.x).toBeGreaterThan(right.plot.x + right.plot.width)
    const none = new Chart({ type: "line", data: lineData, options: { legend: { display: false } } }).layout()
    expect(none.legend).toEqual([])
  })
})

describe("SVG renderer", () => {
  test("renders accessible line chart", () => {
    const chart = new Chart({ type: "line", data: lineData, options: { title: { text: "Revenue vs Costs" } } })
    const svg = renderChart(chart)
    expect(svg.startsWith("<svg")).toBe(true)
    expect(svg).toContain('role="img"')
    expect(svg).toContain("<title>Revenue vs Costs</title>")
    expect(svg).toContain("<desc>")
    expect(svg).toContain("<path")
    expect(svg.endsWith("</svg>")).toBe(true)
    expect(svg).toContain(DEFAULT_COLORS[0]!)
  })

  test("renders bars, arcs and legend", () => {
    const bar = renderChart(new Chart({ type: "bar", data: lineData, options: { legend: { position: "bottom" } } }))
    expect(bar).toContain("<rect")
    expect(bar).toContain("Revenue")
    const pie = renderChart(new Chart({ type: "pie", data: { labels: ["A", "B"], datasets: [{ data: [1, 3] }] } }))
    expect(pie).toContain("<path")
    expect(pie).toContain("A")
    const empty = renderChart(new Chart({ type: "line", data: { datasets: [] } }))
    expect(empty).toContain("</svg>")
  })

  test("escapes titles and supports backgrounds", () => {
    const chart = new Chart({ type: "line", data: lineData, options: { title: { text: "A & B <script>" } } })
    const svg = renderChart(chart, { background: "#ffffff" })
    expect(svg).toContain("A &amp; B &lt;script&gt;")
    expect(svg).toContain('fill="#ffffff"')
  })
})
