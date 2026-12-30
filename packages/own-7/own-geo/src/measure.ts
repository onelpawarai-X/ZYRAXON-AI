// Copyright (c) 2026 onelpawarai. All rights reserved.

import { forEachCoordinate, radians, degrees, type GeoObject, type GeoPoint } from "./projection.ts"

const EARTH_RADIUS_KM = 6371.0088

/** Great-circle distance in radians between two lon/lat points. */
export function geoDistance(a: GeoPoint, b: GeoPoint): number {
  const [lambda0, phi0] = [radians(a[0]), radians(a[1])]
  const [lambda1, phi1] = [radians(b[0]), radians(b[1])]
  const value =
    Math.sin((phi1 - phi0) / 2) ** 2 + Math.cos(phi0) * Math.cos(phi1) * Math.sin((lambda1 - lambda0) / 2) ** 2
  return 2 * Math.asin(Math.min(1, Math.sqrt(value)))
}

export function geoDistanceKm(a: GeoPoint, b: GeoPoint): number {
  return geoDistance(a, b) * EARTH_RADIUS_KM
}

export interface Bounds {
  min: GeoPoint
  max: GeoPoint
}

export function geoBounds(object: GeoObject): Bounds {
  const min: GeoPoint = [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY]
  const max: GeoPoint = [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY]
  forEachCoordinate(object, (point) => {
    min[0] = Math.min(min[0], point[0])
    min[1] = Math.min(min[1], point[1])
    max[0] = Math.max(max[0], point[0])
    max[1] = Math.max(max[1], point[1])
  })
  return { min, max }
}

/** Area-weighted centroid for polygons; mean position for points and lines. */
export function geoCentroid(object: GeoObject): GeoPoint {
  let weightedX = 0
  let weightedY = 0
  let weight = 0
  const addAverage = (coordinates: GeoPoint[]): void => {
    for (const point of coordinates) {
      weightedX += point[0]
      weightedY += point[1]
      weight += 1
    }
  }
  const addRing = (ring: GeoPoint[]): void => {
    const { cx, cy, area } = planarRingCentroid(ring)
    if (!Number.isFinite(cx) || area <= 0) return
    weightedX += cx * area
    weightedY += cy * area
    weight += area
  }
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
      weightedX += 0
      weightedY += 0
      weight += 1
      return
    }
    if (geometry.type === "Polygon") {
      for (const ring of geometry.coordinates) addRing(ring)
      return
    }
    if (geometry.type === "MultiPolygon") {
      for (const polygon of geometry.coordinates) for (const ring of polygon) addRing(ring)
      return
    }
    if (geometry.type === "LineString") {
      addAverage(geometry.coordinates)
      return
    }
    if (geometry.type === "MultiLineString") {
      for (const line of geometry.coordinates) addAverage(line)
      return
    }
    if (geometry.type === "MultiPoint") {
      addAverage(geometry.coordinates)
      return
    }
    addAverage([geometry.coordinates])
  }
  visit(object)
  if (weight === 0) return [Number.NaN, Number.NaN]
  return [weightedX / weight, weightedY / weight]
}

function planarRingCentroid(ring: GeoPoint[]): { cx: number; cy: number; area: number } {
  let twiceArea = 0
  let cx = 0
  let cy = 0
  for (let index = 0; index < ring.length; index++) {
    const [x0, y0] = ring[index]!
    const [x1, y1] = ring[(index + 1) % ring.length]!
    const cross = x0 * y1 - x1 * y0
    twiceArea += cross
    cx += (x0 + x1) * cross
    cy += (y0 + y1) * cross
  }
  if (twiceArea === 0) return { cx: Number.NaN, cy: Number.NaN, area: 0 }
  return { cx: cx / (3 * twiceArea), cy: cy / (3 * twiceArea), area: Math.abs(twiceArea) / 2 }
}

function ringArea(ring: GeoPoint[]): number {
  let total = 0
  for (let index = 0; index < ring.length; index++) {
    const [lambda0, phi0] = [radians(ring[index]![0]), radians(ring[index]![1])]
    const next = ring[(index + 1) % ring.length]!
    const [lambda1, phi1] = [radians(next[0]), radians(next[1])]
    total += (lambda1 - lambda0) * (2 + Math.sin(phi0) + Math.sin(phi1))
  }
  return total * 0.5
}

/** Spherical area in steradians (multiply by R² for km²). */
export function geoArea(object: GeoObject): number {
  let area = 0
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
      area += 4 * Math.PI
      return
    }
    if (geometry.type === "Polygon") {
      area += Math.abs(ringArea(geometry.coordinates[0] ?? []))
      for (const hole of geometry.coordinates.slice(1)) area -= Math.abs(ringArea(hole))
      return
    }
    if (geometry.type === "MultiPolygon") {
      for (const polygon of geometry.coordinates) {
        area += Math.abs(ringArea(polygon[0] ?? []))
        for (const hole of polygon.slice(1)) area -= Math.abs(ringArea(hole))
      }
    }
  }
  visit(object)
  return Math.abs(area)
}

/** Total length in radians along lines and polygon rings. */
export function geoLength(object: GeoObject): number {
  let length = 0
  const addLine = (line: GeoPoint[]): void => {
    for (let index = 0; index < line.length - 1; index++) length += geoDistance(line[index]!, line[index + 1]!)
  }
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
    if (geometry.type === "Sphere") return
    if (geometry.type === "LineString") addLine(geometry.coordinates)
    else if (geometry.type === "MultiLineString") for (const line of geometry.coordinates) addLine(line)
    else if (geometry.type === "Polygon") for (const ring of geometry.coordinates) addLine([...ring, ring[0]!])
    else if (geometry.type === "MultiPolygon")
      for (const polygon of geometry.coordinates) for (const ring of polygon) addLine([...ring, ring[0]!])
  }
  visit(object)
  return length
}

/** Point-in-polygon test using spherical winding numbers. */
export function geoContains(object: GeoObject, point: GeoPoint): boolean {
  const visit = (geometry: GeoObject | null): boolean => {
    if (!geometry) return false
    if (geometry.type === "FeatureCollection") return geometry.features.some((feature) => visit(feature))
    if (geometry.type === "Feature") return visit(geometry.geometry)
    if (geometry.type === "GeometryCollection") return geometry.geometries.some((entry) => visit(entry))
    if (geometry.type === "Sphere") return true
    if (geometry.type === "Point") return distanceSquared(geometry.coordinates, point) < 1e-9
    if (geometry.type === "MultiPoint")
      return geometry.coordinates.some((candidate) => distanceSquared(candidate, point) < 1e-9)
    if (geometry.type === "LineString")
      return geometry.coordinates.some((candidate) => distanceSquared(candidate, point) < 1e-9)
    if (geometry.type === "MultiLineString")
      return geometry.coordinates.some((line) => line.some((candidate) => distanceSquared(candidate, point) < 1e-9))
    if (geometry.type === "Polygon") return polygonContains(geometry.coordinates, point)
    if (geometry.type === "MultiPolygon") return geometry.coordinates.some((polygon) => polygonContains(polygon, point))
    return false
  }
  return visit(object)
}

function distanceSquared(a: GeoPoint, b: GeoPoint): number {
  return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2
}

function polygonContains(rings: GeoPoint[][], point: GeoPoint): boolean {
  if (!ringContains(rings[0] ?? [], point)) return false
  for (const hole of rings.slice(1)) if (ringContains(hole, point)) return false
  return true
}

function ringContains(ring: GeoPoint[], point: GeoPoint): boolean {
  let inside = false
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
    const [xi, yi] = ring[index]!
    const [xj, yj] = ring[previous]!
    const intersects =
      yi > point[1] !== yj > point[1] && point[0] < ((xj - xi) * (point[1] - yi)) / (yj - yi || Number.EPSILON) + xi
    if (intersects) inside = !inside
  }
  return inside
}

/** Rotation matrix helper for antimeridian-safe bounds. */
export function geoRotation(angles: [number, number, number]): (point: GeoPoint) => GeoPoint {
  const [lambda0, phi0, gamma0] = angles.map(radians) as [number, number, number]
  return (point: GeoPoint): GeoPoint => {
    const lambda = radians(point[0]) + lambda0
    const phi = radians(point[1]) + phi0
    const cosPhi = Math.cos(phi)
    const x = Math.cos(lambda) * cosPhi
    const y = Math.sin(lambda) * cosPhi
    const z = Math.sin(phi)
    const cosGamma = Math.cos(gamma0)
    const sinGamma = Math.sin(gamma0)
    const rotatedX = x * cosGamma - z * sinGamma
    const rotatedZ = x * sinGamma + z * cosGamma
    return [degrees(Math.atan2(y, rotatedX)), degrees(Math.asin(Math.max(-1, Math.min(1, rotatedZ))))]
  }
}
