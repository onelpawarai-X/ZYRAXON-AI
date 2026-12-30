// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import {
  angularDistance,
  destination,
  geoAlbers,
  geoArea,
  geoAzimuthalEqualArea,
  geoBounds,
  geoCentroid,
  geoCircle,
  geoConicEquidistant,
  geoContains,
  geoDistance,
  geoDistanceKm,
  geoEquirectangular,
  geoGraticule,
  geoLength,
  geoMercator,
  geoOrthographic,
  geoPath,
  geoSphere,
  geoStereographic,
  interpolateGreatCircle,
  radians,
} from "../src/index.ts"

const point = (coordinates: [number, number]) => ({ type: "Point" as const, coordinates })
const line = (coordinates: Array<[number, number]>) => ({ type: "LineString" as const, coordinates })
const polygon = (rings: Array<Array<[number, number]>>) => ({ type: "Polygon" as const, coordinates: rings })

describe("projections", () => {
  test("mercator projects and inverts", () => {
    const projection = geoMercator({ scale: 100, translate: [0, 0] })
    const origin = projection([0, 0])!
    expect(origin[0]).toBeCloseTo(0, 10)
    expect(origin[1]).toBeCloseTo(0, 10)
    const london = projection([0, 51.5])!
    expect(london[1]).toBeLessThan(0)
    const inverted = projection.unproject(london)!
    expect(inverted[0]).toBeCloseTo(0, 6)
    expect(inverted[1]).toBeCloseTo(51.5, 6)
    const east = projection([90, 0])!
    expect(east[0]).toBeCloseTo(100 * (Math.PI / 2), 6)
  })

  test("scale, translate, rotate and center are chainable", () => {
    const projection = geoEquirectangular({ scale: 1, translate: [0, 0] })
    expect(projection.scale()).toBe(1)
    projection.scale(10).translate([100, 50])
    expect(projection([0, 0])).toEqual([100, 50])
    expect(projection([180, 0])![0]).toBeCloseTo(100 + 10 * Math.PI, 6)
    projection.rotate([-90, 0, 0])
    expect(projection([90, 0])![0]).toBeCloseTo(100, 6)
    expect(projection.rotate()).toEqual([-90, 0, 0])
    projection.center([10, 10])
    expect(projection.center()).toEqual([10, 10])
    expect(projection.precision(1)).toBe(projection)
    expect(projection.precision()).toBe(1)
  })

  test("orthographic clips the far hemisphere", () => {
    const projection = geoOrthographic({ scale: 100, translate: [0, 0] })
    expect(projection([0, 0])).not.toBeNull()
    expect(projection([180, 0])).toBeNull()
    expect(projection.clipAngle()).toBe(90)
    expect(projection([90, 0])).not.toBeNull()
    const inverted = projection.unproject([0, 0])!
    expect(inverted[0]).toBeCloseTo(0, 6)
  })

  test("azimuthal, albers, stereographic and conic projections round-trip", () => {
    for (const projection of [
      geoAzimuthalEqualArea({ scale: 100 }),
      geoAlbers({ scale: 500 }),
      geoStereographic({ scale: 100 }),
      geoConicEquidistant({ scale: 100 }),
    ]) {
      const projected = projection([10, 20])
      expect(projected).not.toBeNull()
      const inverted = projection.unproject(projected!)!
      expect(inverted[0]).toBeCloseTo(10, 4)
      expect(inverted[1]).toBeCloseTo(20, 4)
    }
  })

  test("fitExtent and fitSize scale to bounds", () => {
    const world = polygon([
      [
        [-180, -80],
        [180, -80],
        [180, 80],
        [-180, 80],
        [-180, -80],
      ],
    ])
    const projection = geoMercator().fitExtent(
      [
        [0, 0],
        [200, 100],
      ],
      world,
    )
    const path = geoPath(projection)
    const bounds = path.bounds(world)!
    expect(bounds[0][0]).toBeGreaterThanOrEqual(-1)
    expect(bounds[1][0]).toBeLessThanOrEqual(201)
    expect(bounds[0][1]).toBeGreaterThanOrEqual(-1)
    expect(bounds[1][1]).toBeLessThanOrEqual(101)
    const sized = geoEquirectangular().fitSize([300, 150], world)
    const sizeBounds = geoPath(sized).bounds(world)!
    expect(sizeBounds[1][0] - sizeBounds[0][0]).toBeLessThanOrEqual(301)
    const fittedWidth = geoEquirectangular().fitWidth(400, world)
    const widthBounds = geoPath(fittedWidth).bounds(world)!
    expect(widthBounds[1][0] - widthBounds[0][0]).toBeCloseTo(400, 0)
    const fittedHeight = geoEquirectangular().fitHeight(200, world)
    const heightBounds = geoPath(fittedHeight).bounds(world)!
    expect(heightBounds[1][1] - heightBounds[0][1]).toBeCloseTo(200, 0)
  })
})

describe("geoPath", () => {
  test("points become circles", () => {
    const path = geoPath(geoMercator({ scale: 100, translate: [0, 0] }))
    const output = path(point([0, 0]))
    expect(output.startsWith("M-4.5,0a4.5,4.5")).toBe(true)
    path.pointRadius(10)
    expect(path.pointRadius()).toBe(10)
    expect(path(point([0, 0])).startsWith("M-10,0")).toBe(true)
  })

  test("lines and polygons", () => {
    const projection = geoEquirectangular({ scale: 1, translate: [0, 0] })
    const path = geoPath(projection)
    const precise = geoPath(geoEquirectangular({ scale: 1, translate: [0, 0], precision: 90 }))
    expect(
      precise(
        line([
          [0, 0],
          [90, 0],
        ]),
      ),
    ).toBe("M0,0L1.571,0")
    expect(
      path(
        line([
          [0, 0],
          [90, 0],
        ]),
      ).startsWith("M0,0L"),
    ).toBe(true)
    const precisePath = geoPath(geoEquirectangular({ scale: 1, translate: [0, 0], precision: 90 }))
    const triangle = precisePath(
      polygon([
        [
          [0, 0],
          [10, 0],
          [10, 10],
          [0, 0],
        ],
      ]),
    )
    expect(triangle.endsWith("Z")).toBe(true)
    expect(triangle.split("L").length).toBe(4)
    expect(
      path(
        polygon([
          [
            [0, 0],
            [10, 0],
            [10, 10],
            [0, 0],
          ],
        ]),
      ).endsWith("Z"),
    ).toBe(true)
    const multi = path({
      type: "MultiPolygon",
      coordinates: [
        [
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 0],
          ],
        ],
        [
          [
            [5, 5],
            [6, 5],
            [6, 6],
            [5, 5],
          ],
        ],
      ],
    })
    expect(multi.split("Z").length).toBe(3)
  })

  test("features, collections and empty geometry", () => {
    const path = geoPath(geoMercator())
    const collection = {
      type: "FeatureCollection" as const,
      features: [
        { type: "Feature" as const, geometry: point([0, 0]), properties: { name: "a" } },
        { type: "Feature" as const, geometry: null, properties: null },
      ],
    }
    expect(path(collection)).toContain("a")
    expect(path({ type: "Feature", geometry: null })).toBe("")
    expect(path(null)).toBe("")
    expect(path({ type: "GeometryCollection", geometries: [] })).toBe("")
    expect(
      path({
        type: "Feature",
        geometry: {
          type: "MultiPoint",
          coordinates: [
            [0, 0],
            [10, 10],
          ],
        },
      }).split("a").length,
    ).toBe(5)
  })

  test("sphere renders a horizon circle with clipping", () => {
    const orthographic = geoOrthographic({ scale: 100, translate: [200, 200] })
    const output = geoPath(orthographic)(geoSphere())
    expect(output.startsWith("M100,200A100,100")).toBe(true)
    const mercator = geoMercator({ scale: 100 })
    expect(geoPath(mercator)(geoSphere())).toContain("Z")
  })

  test("bounds and centroid", () => {
    const path = geoPath(geoEquirectangular({ scale: 1, translate: [0, 0] }))
    const bounds = path.bounds(
      line([
        [0, 0],
        [10, 0],
      ]),
    )!
    expect(bounds[0][0]).toBeCloseTo(0, 6)
    expect(bounds[1][0]).toBeCloseTo(radians(10), 6)
    const centroid = path.centroid(
      polygon([
        [
          [0, 0],
          [10, 0],
          [10, 10],
          [0, 0],
        ],
      ]),
    )!
    expect(centroid[0]).toBeGreaterThan(0)
    expect(path.centroid({ type: "GeometryCollection", geometries: [] })).toBeNull()
    expect(path.bounds({ type: "GeometryCollection", geometries: [] })).toBeNull()
  })

  test("great-circle resampling densifies long segments", () => {
    const path = geoPath(geoMercator({ scale: 100, translate: [0, 0] }))
    const segments = path(
      line([
        [0, 0],
        [180, 0],
      ]),
    ).split("L").length
    expect(segments).toBeGreaterThan(50)
    const midpoint = interpolateGreatCircle([0, 0], [90, 0], 0.5)
    expect(midpoint[0]).toBeCloseTo(45, 6)
    expect(angularDistance([0, 0], [90, 0])).toBeCloseTo(Math.PI / 2, 6)
  })
})

describe("graticule, circles and measurements", () => {
  test("graticule lines and outline", () => {
    const graticule = geoGraticule({ stepMinor: [30, 30] })
    const lines = graticule.lines()
    expect(lines.coordinates.length).toBeGreaterThan(10)
    expect(graticule.outline().coordinates[0]!.length).toBe(5)
    graticule.step([10, 10])
    graticule.extent([
      [-90, -45],
      [90, 45],
    ])
    expect(graticule.step()).toEqual([10, 10])
    expect(graticule.extent()).toEqual([
      [-90, -45],
      [90, 45],
    ])
    expect(geoGraticule()().type).toBe("MultiLineString")
  })

  test("circle and destination", () => {
    const circle = geoCircle([0, 0], 10, 10)
    expect(circle.coordinates[0]!.length).toBeGreaterThan(30)
    const east = destination([0, 0], 90, 90)
    expect(east[0]).toBeCloseTo(90, 6)
    expect(east[1]).toBeCloseTo(0, 6)
  })

  test("distance, bounds, centroid, area, length and containment", () => {
    expect(geoDistance([0, 0], [0, 90])).toBeCloseTo(Math.PI / 2, 6)
    expect(geoDistanceKm([0, 0], [0, 0])).toBe(0)
    const square = polygon([
      [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
        [0, 0],
      ],
    ])
    expect(geoBounds(square)).toEqual({ min: [0, 0], max: [10, 10] })
    const centroid = geoCentroid(square)
    expect(centroid[0]).toBeCloseTo(5, 1)
    expect(centroid[1]).toBeCloseTo(5, 1)
    expect(geoArea(square)).toBeGreaterThan(0)
    expect(geoArea(square)).toBeLessThan(4 * Math.PI)
    expect(geoLength(square)).toBeGreaterThan(0)
    expect(geoContains(square, [5, 5])).toBe(true)
    expect(geoContains(square, [50, 50])).toBe(false)
    expect(geoContains(point([1, 2]), [1, 2])).toBe(true)
    expect(geoContains(geoSphere(), [1, 2])).toBe(true)
    expect(geoContains({ type: "Feature", geometry: square }, [5, 5])).toBe(true)
    expect(geoContains({ type: "FeatureCollection", features: [{ type: "Feature", geometry: square }] }, [5, 5])).toBe(
      true,
    )
  })

  test("holes are excluded from area and containment", () => {
    const donut = polygon([
      [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
        [0, 0],
      ],
      [
        [4, 4],
        [4, 6],
        [6, 6],
        [6, 4],
        [4, 4],
      ],
    ])
    expect(geoContains(donut, [5, 5])).toBe(false)
    expect(geoContains(donut, [1, 1])).toBe(true)
    const solid = polygon([
      [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
        [0, 0],
      ],
    ])
    expect(geoArea(donut)).toBeLessThan(geoArea(solid))
  })
})
