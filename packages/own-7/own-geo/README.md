# @zyraxon-ai/own-geo

Replaces `d3-geo`. Geographic projections and GeoJSON path generation: mercator, orthographic, azimuthal, albers, conic, graticules and spherical measurement.

## Features

- **Projections** — `geoMercator`, `geoEquirectangular`, `geoOrthographic` (horizon clipping), `geoAzimuthalEqualArea`, `geoAlbers`, `geoStereographic`, `geoConicEquidistant` with `scale`/`translate`/`rotate`/`center`/`clipAngle`/`precision`, `project`/`unproject` and `fitExtent`/`fitSize`/`fitWidth`/`fitHeight`.
- **Paths** — `geoPath(projection)` serialises Point/MultiPoint/LineString/MultiLineString/Polygon/MultiPolygon/GeometryCollection/Sphere and Features/FeatureCollections with great-circle resampling, `bounds`, `centroid` and `pointRadius`.
- **Shapes** — `geoGraticule` (step/extent/lines/outline), `geoSphere` and `geoCircle`/`destination`.
- **Measurement** — `geoDistance`/`geoDistanceKm`, `geoBounds`, `geoCentroid` (area-weighted), `geoArea` (steradians, hole-aware), `geoLength`, `geoContains`, `angularDistance`, `interpolateGreatCircle`, `geoRotation`.

## API

| Area        | Exports                                                                                                                                 |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Projections | `geoMercator`, `geoOrthographic`, `geoAzimuthalEqualArea`, `geoAlbers`, `geoStereographic`, `geoConicEquidistant`, `geoEquirectangular` |
| Paths       | `geoPath`, `GeoPath`, `geoSphere`, `geoCircle`, `geoGraticule`                                                                          |
| Measurement | `geoDistance`, `geoDistanceKm`, `geoBounds`, `geoCentroid`, `geoArea`, `geoLength`, `geoContains`                                       |
| Math        | `interpolateGreatCircle`, `angularDistance`, `destination`, `geoRotation`                                                               |

## Usage

```ts
import { geoMercator, geoPath, geoGraticule, geoSphere } from "@zyraxon-ai/own-geo"

const projection = geoMercator().fitExtent(
  [
    [0, 0],
    [800, 500],
  ],
  land,
)
const path = geoPath(projection)
svg.innerHTML = [
  `<path d="${path(geoSphere())}" fill="#0b0f1a"/>`,
  `<path d="${path(geoGraticule()())}" fill="none" stroke="#334"/>`,
  `<path d="${path(land)}" fill="#4f8ef7"/>`,
].join("")
```

## Design notes

- Long segments are resampled along great circles, so projections stay correct away from vertices.
- `fitExtent` measures projected bounds rather than raw lon/lat, avoiding distortion errors.
- Antimeridian-safe rotation helpers are provided for world-scale views.

## Guarantees

- **Zero third-party runtime dependencies** — only Bun/Node built-ins and other `@zyraxon-ai/*` packages.
- **Strictly typed** — `tsgo --noEmit -p tsconfig.json` passes against the shared `@tsconfig/bun` base.
- **Real tests** — `bun test` exercises real code paths; the module under test is never mocked.
- **Behaviour coverage** — 15 tests / 87 assertions in this package.

## Commands

```bash
bun test
tsgo --noEmit -p tsconfig.json
```
