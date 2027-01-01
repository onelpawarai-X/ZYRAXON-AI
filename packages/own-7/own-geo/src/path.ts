// Copyright (c) 2027 onelpawarai. All rights reserved.

import {
  angularDistance,
  interpolateGreatCircle,
  type GeoGeometry,
  type GeoLineString,
  type GeoMultiLineString,
  type GeoMultiPoint,
  type GeoMultiPolygon,
  type GeoObject,
  type GeoPoint,
  type GeoPointGeometry,
  type GeoPolygon,
  type GeoSphere,
  type Projection,
} from "./projection.ts"

export interface GeoPath {
  (object: GeoObject | null | undefined): string
  bounds(object: GeoObject): [[number, number], [number, number]] | null
  centroid(object: GeoObject): [number, number] | null
  pointRadius(): number
  pointRadius(value: number): GeoPath
}

const identity = (point: GeoPoint): [number, number] => [point[0], -point[1]]

/** Serialises GeoJSON to an SVG path, resampling long segments on great circles. */
export function geoPath(projection?: Projection | null): GeoPath {
  const project = projection ?? identity
  const precision = projection?.precision() ?? 2.5
  let radius = 4.5

  const resample = (from: GeoPoint, to: GeoPoint): GeoPoint[] => {
    const distance = angularDistance(from, to)
    const steps = Math.max(1, Math.ceil(distance / ((precision * Math.PI) / 180)))
    if (steps === 1) return [from, to]
    const points: GeoPoint[] = [from]
    for (let step = 1; step < steps; step++) points.push(interpolateGreatCircle(from, to, step / steps))
    points.push(to)
    return points
  }

  const ringPath = (ring: GeoPoint[], closed: boolean): string => {
    const projected: Array<[number, number]> = []
    for (let index = 0; index < ring.length - 1; index++) {
      const segment = resample(ring[index]!, ring[index + 1]!)
      for (let step = 0; step < segment.length - 1; step++) {
        const point = project(segment[step]!)
        if (point) projected.push(point)
      }
    }
    const last = project(ring[ring.length - 1]!)
    if (last) projected.push(last)
    if (projected.length === 0) return ""
    let path = `M${format(projected[0]!)}`
    for (let index = 1; index < projected.length; index++) path += `L${format(projected[index]!)}`
    return closed ? `${path}Z` : path
  }

  const spherePath = (): string => {
    const clip = projection?.clipAngle?.()
    if (clip !== null && clip !== undefined) {
      const [cx, cy] = projection!.translate()
      const radius = projection!.scale() * Math.sin((Math.min(90, clip) * Math.PI) / 180)
      return `M${format([cx - radius, cy])}A${radius},${radius} 0 1,0 ${format([cx + radius, cy])}A${radius},${radius} 0 1,0 ${format([cx - radius, cy])}Z`
    }
    const ring: GeoPoint[] = []
    for (let longitude = -180; longitude <= 180; longitude += 2) ring.push([longitude, 84])
    for (let latitude = 84; latitude >= -84; latitude -= 2) ring.push([180, latitude])
    for (let longitude = 180; longitude >= -180; longitude -= 2) ring.push([longitude, -84])
    for (let latitude = -84; latitude <= 84; latitude += 2) ring.push([-180, latitude])
    ring.push(ring[0]!)
    return ringPath(ring, true)
  }

  const geometryPath = (geometry: GeoGeometry): string => {
    switch (geometry.type) {
      case "Point": {
        const point = project(geometry.coordinates)
        if (!point) return ""
        const [x, y] = point
        return `M${round(x - radius)},${round(y)}a${radius},${radius} 0 1,0 ${radius * 2},0a${radius},${radius} 0 1,0 ${-radius * 2},0Z`
      }
      case "MultiPoint":
        return geometry.coordinates
          .map((coordinate) => geometryPath({ type: "Point", coordinates: coordinate } as GeoPointGeometry))
          .filter(Boolean)
          .join("")
      case "LineString":
        return ringPath(geometry.coordinates, false)
      case "MultiLineString":
        return geometry.coordinates
          .map((line) => ringPath(line, false))
          .filter(Boolean)
          .join("")
      case "Polygon":
        return geometry.coordinates
          .map((ring) => ringPath(ring, true))
          .filter(Boolean)
          .join("")
      case "MultiPolygon":
        return geometry.coordinates.map((polygon) => polygon.map((ring) => ringPath(ring, true)).join("")).join("")
      case "GeometryCollection":
        return geometry.geometries.map((entry) => geometryPath(entry)).join("")
      case "Sphere":
        return spherePath()
      default:
        return ""
    }
  }

  const path = ((object: GeoObject | null | undefined): string => {
    if (!object) return ""
    if (object.type === "FeatureCollection")
      return object.features
        .map((feature) => path(feature))
        .filter(Boolean)
        .join("")
    if (object.type === "Feature") return object.geometry ? geometryPath(object.geometry) : ""
    return geometryPath(object)
  }) as GeoPath

  Object.assign(path, {
    bounds(object: GeoObject): [[number, number], [number, number]] | null {
      let minX = Number.POSITIVE_INFINITY
      let minY = Number.POSITIVE_INFINITY
      let maxX = Number.NEGATIVE_INFINITY
      let maxY = Number.NEGATIVE_INFINITY
      let found = false
      forEachProjected(object, project, (point) => {
        found = true
        minX = Math.min(minX, point[0])
        minY = Math.min(minY, point[1])
        maxX = Math.max(maxX, point[0])
        maxY = Math.max(maxY, point[1])
      })
      return found
        ? [
            [minX, minY],
            [maxX, maxY],
          ]
        : null
    },
    centroid(object: GeoObject): [number, number] | null {
      let totalX = 0
      let totalY = 0
      let count = 0
      forEachProjected(object, project, (point) => {
        totalX += point[0]
        totalY += point[1]
        count++
      })
      return count === 0 ? null : [totalX / count, totalY / count]
    },
    pointRadius(value?: number): number | GeoPath {
      if (value === undefined) return radius
      radius = value
      return path
    },
  })
  return path
}

function forEachProjected(
  object: GeoObject,
  project: Projection | ((point: GeoPoint) => [number, number]),
  callback: (point: [number, number]) => void,
): void {
  const visit = (geometry: GeoObject | null): void => {
    if (!geometry) return
    if (geometry.type === "FeatureCollection") {
      for (const feature of geometry.features) visit(feature)
      return
    }
    if (geometry.type === "Feature") {
      visit(geometry.geometry)
      return
    }
    if (geometry.type === "GeometryCollection") {
      for (const entry of geometry.geometries) visit(entry)
      return
    }
    if (geometry.type === "Sphere") {
      const clip = (project as Projection).clipAngle?.()
      if (clip !== null && clip !== undefined) {
        const [cx, cy] = (project as Projection).translate()
        const r = (project as Projection).scale() * Math.sin((clip * Math.PI) / 180)
        callback([cx - r, cy - r])
        callback([cx + r, cy + r])
      } else {
        callback([0, 0])
      }
      return
    }
    const walk = (coordinates: unknown): void => {
      if (!Array.isArray(coordinates)) return
      if (typeof coordinates[0] === "number" && typeof coordinates[1] === "number") {
        const point = (project as Projection)([coordinates[0], coordinates[1]])
        if (point) callback(point)
        return
      }
      for (const entry of coordinates) walk(entry)
    }
    walk(geometry.coordinates)
  }
  visit(object)
}

function format(point: [number, number]): string {
  return `${round(point[0])},${round(point[1])}`
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000
}

export interface GraticuleOptions {
  stepMinor?: [number, number]
  stepMajor?: [number, number]
  extentMajor?: [[number, number], [number, number]]
  extentMinor?: [[number, number], [number, number]]
  precision?: number
}

export interface Graticule {
  (): GeoMultiLineString
  lines(): GeoMultiLineString
  outline(): GeoPolygon
  step(value?: [number, number]): [number, number] | Graticule
  extent(value?: [[number, number], [number, number]]): [[number, number], [number, number]] | Graticule
  precision(value?: number): number | Graticule
}

/** Longitude/latitude grid generator. */
export function geoGraticule(options: GraticuleOptions = {}): Graticule {
  let stepMinor: [number, number] = options.stepMinor ?? [10, 10]
  let stepMajor: [number, number] = options.stepMajor ?? [90, 360]
  let extent: [[number, number], [number, number]] = options.extentMajor ?? [
    [-180, -80],
    [180, 80],
  ]

  const graticule = (() => graticule.lines()) as Graticule
  const lines = (): GeoMultiLineString => {
    const coordinates: GeoPoint[][] = []
    const [[x0, y0], [x1, y1]] = extent
    for (let longitude = Math.ceil(x0 / stepMinor[0]) * stepMinor[0]; longitude <= x1; longitude += stepMinor[0]) {
      coordinates.push([
        [longitude, y0],
        [longitude, y1],
      ])
    }
    for (let latitude = Math.ceil(y0 / stepMinor[1]) * stepMinor[1]; latitude <= y1; latitude += stepMinor[1]) {
      coordinates.push([
        [x0, latitude],
        [x1, latitude],
      ])
    }
    void stepMajor
    return { type: "MultiLineString", coordinates }
  }
  const outline = (): GeoPolygon => {
    const [[x0, y0], [x1, y1]] = extent
    return {
      type: "Polygon",
      coordinates: [
        [
          [x0, y0],
          [x1, y0],
          [x1, y1],
          [x0, y1],
          [x0, y0],
        ],
      ],
    }
  }
  Object.assign(graticule, {
    lines,
    outline,
    step(value?: [number, number]): [number, number] | Graticule {
      if (!value) return [...stepMinor]
      stepMinor = [...value]
      return graticule
    },
    extent(value?: [[number, number], [number, number]]): [[number, number], [number, number]] | Graticule {
      if (!value) return extent
      extent = value
      return graticule
    },
    precision(value?: number): number | Graticule {
      if (value === undefined) return options.precision ?? 2.5
      options.precision = value
      return graticule
    },
  })
  return graticule
}

export function geoSphere(): GeoSphere {
  return { type: "Sphere" }
}

/** Circle of a given angular radius around a centre point. */
export function geoCircle(center: GeoPoint, radiusDegrees: number, precision = 2): GeoPolygon {
  const ring: GeoPoint[] = []
  const steps = Math.max(8, Math.ceil(360 / precision))
  for (let index = 0; index <= steps; index++) {
    const bearing = (index / steps) * 360
    ring.push(destination(center, radiusDegrees, bearing))
  }
  return { type: "Polygon", coordinates: [ring] }
}

export function destination(origin: GeoPoint, distanceDegrees: number, bearingDegrees: number): GeoPoint {
  const [lambda0, phi0] = [(origin[0] * Math.PI) / 180, (origin[1] * Math.PI) / 180]
  const delta = (distanceDegrees * Math.PI) / 180
  const theta = (bearingDegrees * Math.PI) / 180
  const phi1 = Math.asin(Math.sin(phi0) * Math.cos(delta) + Math.cos(phi0) * Math.sin(delta) * Math.cos(theta))
  const lambda1 =
    lambda0 +
    Math.atan2(Math.sin(theta) * Math.sin(delta) * Math.cos(phi0), Math.cos(delta) - Math.sin(phi0) * Math.sin(phi1))
  return [(lambda1 * 180) / Math.PI, (phi1 * 180) / Math.PI]
}

export type {
  GeoLineString,
  GeoMultiLineString,
  GeoMultiPoint,
  GeoMultiPolygon,
  GeoPointGeometry,
  GeoPolygon,
  GeoPoint,
}
