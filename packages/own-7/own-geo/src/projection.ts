// Copyright (c) 2026 onelpawarai. All rights reserved.

export type GeoPoint = [number, number]
export type GeoCoordinates = GeoPoint
export interface GeoLineString {
  type: "LineString"
  coordinates: GeoPoint[]
}
export interface GeoMultiLineString {
  type: "MultiLineString"
  coordinates: GeoPoint[][]
}
export interface GeoPolygon {
  type: "Polygon"
  coordinates: GeoPoint[][]
}
export interface GeoMultiPolygon {
  type: "MultiPolygon"
  coordinates: GeoPoint[][][]
}
export interface GeoPointGeometry {
  type: "Point"
  coordinates: GeoPoint
}
export interface GeoMultiPoint {
  type: "MultiPoint"
  coordinates: GeoPoint[]
}
export interface GeoGeometryCollection {
  type: "GeometryCollection"
  geometries: GeoGeometry[]
}
export interface GeoSphere {
  type: "Sphere"
}
export interface GeoFeature<G = GeoGeometry> {
  type: "Feature"
  geometry: G | null
  properties?: Record<string, unknown> | null
  id?: string | number
}
export interface GeoFeatureCollection<G = GeoGeometry> {
  type: "FeatureCollection"
  features: Array<GeoFeature<G>>
}
export type GeoGeometry =
  | GeoPointGeometry
  | GeoMultiPoint
  | GeoLineString
  | GeoMultiLineString
  | GeoPolygon
  | GeoMultiPolygon
  | GeoGeometryCollection
  | GeoSphere
export type GeoObject = GeoGeometry | GeoFeature | GeoFeatureCollection

export const DEG_TO_RAD = Math.PI / 180
export const RAD_TO_DEG = 180 / Math.PI

export function radians(degrees: number): number {
  return degrees * DEG_TO_RAD
}

export function degrees(radiansValue: number): number {
  return radiansValue * RAD_TO_DEG
}

export interface Projection {
  (point: GeoPoint): [number, number] | null
  readonly name: string
  scale(): number
  scale(value: number): Projection
  translate(): [number, number]
  translate(value: [number, number]): Projection
  rotate(): [number, number, number]
  rotate(value: [number, number] | [number, number, number]): Projection
  center(): GeoPoint
  center(value: GeoPoint): Projection
  clipAngle(): number | null
  clipAngle(value: number | null): Projection
  precision(): number
  precision(value: number): Projection
  project(point: GeoPoint): [number, number] | null
  unproject(point: [number, number]): GeoPoint | null
  fitExtent(extent: [[number, number], [number, number]], object: GeoObject): Projection
  fitSize(size: [number, number], object: GeoObject): Projection
  fitWidth(width: number, object: GeoObject): Projection
  fitHeight(height: number, object: GeoObject): Projection
}

interface RawProjection {
  (lambda: number, phi: number): [number, number] | null
  invert?(x: number, y: number): [number, number] | null
  clipAngle?: number
  scale?: number
}

function rotatePoint(point: GeoPoint, rotation: [number, number, number]): GeoPoint {
  const [deltaLambda, deltaPhi, deltaGamma] = rotation.map(radians) as [number, number, number]
  let [lambda, phi] = [radians(point[0]), radians(point[1])]
  lambda += deltaLambda
  phi += deltaPhi
  const cosPhi = Math.cos(phi)
  const x = Math.cos(lambda) * cosPhi
  const y = Math.sin(lambda) * cosPhi
  const z = Math.sin(phi)
  if (deltaGamma) {
    const cosGamma = Math.cos(deltaGamma)
    const sinGamma = Math.sin(deltaGamma)
    const rotatedX = x * cosGamma - z * sinGamma
    const rotatedZ = x * sinGamma + z * cosGamma
    lambda = Math.atan2(y, rotatedX)
    phi = Math.asin(Math.max(-1, Math.min(1, rotatedZ)))
    return [degrees(lambda), degrees(phi)]
  }
  lambda = Math.atan2(y, x)
  phi = Math.asin(Math.max(-1, Math.min(1, z)))
  return [degrees(lambda), degrees(phi)]
}

function unrotatePoint(point: GeoPoint, rotation: [number, number, number]): GeoPoint {
  const [deltaLambda, deltaPhi, deltaGamma] = rotation.map(radians) as [number, number, number]
  let lambda = radians(point[0])
  let phi = radians(point[1])
  if (deltaGamma) {
    const x = Math.cos(lambda) * Math.cos(phi)
    const y = Math.sin(lambda) * Math.cos(phi)
    const z = Math.sin(phi)
    const cosGamma = Math.cos(-deltaGamma)
    const sinGamma = Math.sin(-deltaGamma)
    const rotatedX = x * cosGamma - z * sinGamma
    const rotatedZ = x * sinGamma + z * cosGamma
    lambda = Math.atan2(y, rotatedX)
    phi = Math.asin(Math.max(-1, Math.min(1, rotatedZ)))
  }
  lambda -= deltaLambda
  phi -= deltaPhi
  return [degrees(lambda), degrees(phi)]
}

export interface ProjectionOptions {
  scale?: number
  translate?: [number, number]
  rotate?: [number, number, number]
  center?: GeoPoint
  clipAngle?: number | null
  precision?: number
}

function createProjection(name: string, raw: RawProjection, options: ProjectionOptions = {}): Projection {
  let scaleValue = options.scale ?? 150
  let translateValue: [number, number] = options.translate ?? [480, 250]
  let rotateValue: [number, number, number] = options.rotate ?? [0, 0, 0]
  let centerValue: GeoPoint = options.center ?? [0, 0]
  let clipAngleValue: number | null = options.clipAngle ?? raw.clipAngle ?? null
  let precisionValue = options.precision ?? 2.5

  const project = (point: GeoPoint): [number, number] | null => {
    const rotated = rotatePoint([point[0] - centerValue[0], point[1] - centerValue[1]], rotateValue)
    const projected = raw(radians(rotated[0]), radians(rotated[1]))
    if (!projected) return null
    return [translateValue[0] + scaleValue * projected[0], translateValue[1] - scaleValue * projected[1]]
  }

  const projection = ((point: GeoPoint): [number, number] | null => project(point)) as Projection

  const api = {
    scale(value?: number): number | Projection {
      if (value === undefined) return scaleValue
      scaleValue = value
      return projection
    },
    translate(value?: [number, number]): [number, number] | Projection {
      if (!value) return [...translateValue]
      translateValue = [...value]
      return projection
    },
    rotate(value?: [number, number] | [number, number, number]): [number, number, number] | Projection {
      if (!value) return [...rotateValue]
      rotateValue = [value[0], value[1], (value as [number, number, number])[2] ?? 0]
      return projection
    },
    center(value?: GeoPoint): GeoPoint | Projection {
      if (!value) return [...centerValue]
      centerValue = [...value]
      return projection
    },
    clipAngle(value?: number | null): number | null | Projection {
      if (value === undefined) return clipAngleValue
      clipAngleValue = value
      return projection
    },
    precision(value?: number): number | Projection {
      if (value === undefined) return precisionValue
      precisionValue = Math.max(0.1, value)
      return projection
    },
    project,
    unproject(point: [number, number]): GeoPoint | null {
      if (!raw.invert) return null
      const rawPoint = [(point[0] - translateValue[0]) / scaleValue, (translateValue[1] - point[1]) / scaleValue]
      const spherical = raw.invert(rawPoint[0], rawPoint[1])
      if (!spherical) return null
      const unrotated = unrotatePoint([degrees(spherical[0]), degrees(spherical[1])], rotateValue)
      return [unrotated[0] + centerValue[0], unrotated[1] + centerValue[1]]
    },
    fitExtent(extent: [[number, number], [number, number]], object: GeoObject): Projection {
      const [[x0, y0], [x1, y1]] = extent
      const width = x1 - x0
      const height = y1 - y0
      const bounds = projectionBounds(projection, object)
      if (!bounds) return projection
      const [[bx0, by0], [bx1, by1]] = bounds
      const objectWidth = Math.max(1e-9, bx1 - bx0)
      const objectHeight = Math.max(1e-9, by1 - by0)
      const k = Math.min(width / objectWidth, height / objectHeight)
      scaleValue = scaleValue * k
      const centerX = (bx0 + bx1) / 2
      const centerY = (by0 + by1) / 2
      translateValue = [
        translateValue[0] + (x0 + x1) / 2 - (translateValue[0] + (centerX - translateValue[0]) * k),
        translateValue[1] + (y0 + y1) / 2 - (translateValue[1] + (centerY - translateValue[1]) * k),
      ]
      return projection
    },
    fitSize(size: [number, number], object: GeoObject): Projection {
      return api.fitExtent([[0, 0], size], object)
    },
    fitWidth(width: number, object: GeoObject): Projection {
      const bounds = projectionBounds(projection, object)
      if (!bounds) return projection
      const [[bx0], [,]] = bounds
      const objectWidth = Math.max(1e-9, bounds[1][0] - bx0)
      return api.fitExtent(
        [
          [0, 0],
          [width, (width * (bounds[1][1] - bounds[0][1])) / objectWidth],
        ],
        object,
      )
    },
    fitHeight(height: number, object: GeoObject): Projection {
      const bounds = projectionBounds(projection, object)
      if (!bounds) return projection
      const objectHeight = Math.max(1e-9, bounds[1][1] - bounds[0][1])
      return api.fitExtent(
        [
          [0, 0],
          [(height * (bounds[1][0] - bounds[0][0])) / objectHeight, height],
        ],
        object,
      )
    },
  }
  Object.assign(projection, api)
  Object.defineProperty(projection, "name", { value: name, configurable: true })
  return projection
}

function projectionBounds(projection: Projection, object: GeoObject): [[number, number], [number, number]] | null {
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  let found = false
  forEachCoordinate(object, (coordinate) => {
    const projected = projection(coordinate)
    if (!projected) return
    found = true
    minX = Math.min(minX, projected[0])
    minY = Math.min(minY, projected[1])
    maxX = Math.max(maxX, projected[0])
    maxY = Math.max(maxY, projected[1])
  })
  return found
    ? [
        [minX, minY],
        [maxX, maxY],
      ]
    : null
}

export function forEachCoordinate(object: GeoObject, callback: (point: GeoPoint) => void): void {
  if (!object) return
  if (object.type === "FeatureCollection") {
    for (const feature of object.features) forEachCoordinate(feature, callback)
    return
  }
  if (object.type === "Feature") {
    if (object.geometry) forEachCoordinate(object.geometry, callback)
    return
  }
  if (object.type === "GeometryCollection") {
    for (const geometry of object.geometries) forEachCoordinate(geometry, callback)
    return
  }
  if (object.type === "Sphere") return
  const walk = (coordinates: unknown): void => {
    if (!Array.isArray(coordinates)) return
    if (typeof coordinates[0] === "number" && typeof coordinates[1] === "number") {
      callback([coordinates[0], coordinates[1]])
      return
    }
    for (const entry of coordinates) walk(entry)
  }
  walk(object.coordinates)
}

export function geoMercator(options: ProjectionOptions = {}): Projection {
  const raw: RawProjection = (lambda, phi) => [lambda, Math.log(Math.tan(Math.PI / 4 + phi / 2)) || 0]
  raw.invert = (x, y) => [x, 2 * Math.atan(Math.exp(y)) - Math.PI / 2]
  return createProjection("mercator", raw, options)
}

export function geoEquirectangular(options: ProjectionOptions = {}): Projection {
  const raw: RawProjection = (lambda, phi) => [lambda, phi]
  raw.invert = (x, y) => [x, y]
  return createProjection("equirectangular", raw, options)
}

export function geoOrthographic(options: ProjectionOptions = {}): Projection {
  const raw: RawProjection = (lambda, phi) => {
    const cosPhi = Math.cos(phi)
    const x = cosPhi * Math.sin(lambda)
    const y = Math.sin(phi)
    const z = cosPhi * Math.cos(lambda)
    return z >= 0 ? [x, y] : null
  }
  raw.invert = (x, y) => {
    const rho = Math.hypot(x, y)
    if (rho > 1) return null
    const c = Math.asin(Math.min(1, rho))
    const lambda = Math.atan2(x, Math.sqrt(1 - rho * rho) || 0)
    const phi = rho === 0 ? 0 : (Math.asin(Math.min(1, Math.max(-1, y / rho))) * Math.cos(c)) / Math.cos(c)
    return [lambda, rho === 0 ? 0 : phi]
  }
  raw.clipAngle = 90
  return createProjection("orthographic", raw, options)
}

export function geoAzimuthalEqualArea(options: ProjectionOptions = {}): Projection {
  const raw: RawProjection = (lambda, phi) => {
    const cosPhi = Math.cos(phi)
    const k = Math.sqrt(2 / (1 + cosPhi * Math.cos(lambda)))
    return [k * cosPhi * Math.sin(lambda), k * Math.sin(phi)]
  }
  raw.invert = (x, y) => {
    const rho = Math.hypot(x, y)
    if (rho > 2) return null
    const c = 2 * Math.asin(Math.min(1, rho / 2))
    const sinc = Math.sin(c)
    const cosc = Math.cos(c)
    return [Math.atan2(x * sinc, rho * cosc), rho === 0 ? 0 : Math.asin(Math.min(1, Math.max(-1, (y * sinc) / rho)))]
  }
  return createProjection("azimuthalEqualArea", raw, options)
}

export function geoAlbers(options: ProjectionOptions & { parallels?: [number, number] } = {}): Projection {
  const [phi0, phi1] = (options.parallels ?? [29.5, 45.5]).map(radians) as [number, number]
  const n = (Math.sin(phi0) + Math.sin(phi1)) / 2
  const c = 1 + Math.sin(phi0) * (2 * n - Math.sin(phi0))
  const rho0 = Math.sqrt(c) / n
  const raw: RawProjection = (lambda, phi) => {
    const rho = Math.sqrt(c - 2 * n * Math.sin(phi)) / n
    return [rho * Math.sin(lambda * n), rho0 - rho * Math.cos(lambda * n)]
  }
  raw.invert = (x, y) => {
    const rho = Math.hypot(x, rho0 - y)
    const theta = Math.atan2(x, rho0 - y)
    return [theta / n, Math.asin(Math.min(1, Math.max(-1, (c - (rho * n) ** 2) / (2 * n))))]
  }
  return createProjection("albers", raw, { rotate: [-96, 0, 0], scale: 1000, ...options })
}

export function geoStereographic(options: ProjectionOptions = {}): Projection {
  const raw: RawProjection = (lambda, phi) => {
    const cosPhi = Math.cos(phi)
    const k = 1 / (1 + cosPhi * Math.cos(lambda))
    return [k * cosPhi * Math.sin(lambda), k * Math.sin(phi)]
  }
  raw.invert = (x, y) => {
    const rho = Math.hypot(x, y)
    const c = 2 * Math.atan(rho)
    return [
      Math.atan2(x * Math.sin(c), rho * Math.cos(c)),
      Math.asin(Math.min(1, Math.max(-1, rho === 0 ? 0 : (y * Math.sin(c)) / rho))),
    ]
  }
  raw.clipAngle = 90
  return createProjection("stereographic", raw, options)
}

export function geoConicEquidistant(options: ProjectionOptions & { parallels?: [number, number] } = {}): Projection {
  const [phi0, phi1] = (options.parallels ?? [0, 60]).map(radians) as [number, number]
  const n = phi1 === phi0 ? Math.sin(phi0) : (Math.cos(phi0) - Math.cos(phi1)) / (phi1 - phi0)
  const g = Math.cos(phi0) / n + phi0
  const raw: RawProjection = (lambda, phi) => {
    const rho = g - phi
    return [rho * Math.sin(lambda * n), g - rho * Math.cos(lambda * n)]
  }
  raw.invert = (x, y) => {
    const rho = Math.sign(n) * Math.hypot(x, g - y)
    return [Math.atan2(x, g - y) / n, g - rho]
  }
  return createProjection("conicEquidistant", raw, options)
}

/** Great-circle interpolation between two points (degrees). */
export function interpolateGreatCircle(a: GeoPoint, b: GeoPoint, t: number): GeoPoint {
  const [lambda0, phi0] = [radians(a[0]), radians(a[1])]
  const [lambda1, phi1] = [radians(b[0]), radians(b[1])]
  const d =
    2 *
    Math.asin(
      Math.sqrt(
        Math.sin((phi1 - phi0) / 2) ** 2 + Math.cos(phi0) * Math.cos(phi1) * Math.sin((lambda1 - lambda0) / 2) ** 2,
      ),
    )
  if (d === 0) return [...a]
  const A = Math.sin((1 - t) * d) / Math.sin(d)
  const B = Math.sin(t * d) / Math.sin(d)
  const x = A * Math.cos(phi0) * Math.cos(lambda0) + B * Math.cos(phi1) * Math.cos(lambda1)
  const y = A * Math.cos(phi0) * Math.sin(lambda0) + B * Math.cos(phi1) * Math.sin(lambda1)
  const z = A * Math.sin(phi0) + B * Math.sin(phi1)
  return [degrees(Math.atan2(y, x)), degrees(Math.atan2(z, Math.hypot(x, y)))]
}

export function angularDistance(a: GeoPoint, b: GeoPoint): number {
  const [lambda0, phi0] = [radians(a[0]), radians(a[1])]
  const [lambda1, phi1] = [radians(b[0]), radians(b[1])]
  const value =
    Math.sin((phi1 - phi0) / 2) ** 2 + Math.cos(phi0) * Math.cos(phi1) * Math.sin((lambda1 - lambda0) / 2) ** 2
  return 2 * Math.asin(Math.min(1, Math.sqrt(value)))
}
