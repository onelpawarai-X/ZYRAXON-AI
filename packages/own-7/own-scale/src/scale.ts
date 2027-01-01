// Copyright (c) 2027 onelpawarai. All rights reserved.

export interface TickOptions {
  count?: number
  /** Force specific tick values. */
  values?: readonly number[]
  min?: number
  max?: number
}

const E10 = Math.sqrt(50)
const E5 = Math.sqrt(10)
const E2 = Math.sqrt(2)

/** Positive step between ticks for a domain span and desired count. */
export function tickIncrement(start: number, stop: number, count: number): number {
  const step = Math.abs(stop - start) / Math.max(1, count)
  if (!(step > 0) || !Number.isFinite(step)) return 1
  const power = Math.floor(Math.log10(step))
  const error = step / 10 ** power
  const factor = error >= E10 ? 10 : error >= E5 ? 5 : error >= E2 ? 2 : 1
  return factor * 10 ** power
}

export function tickStep(start: number, stop: number, count: number): number {
  return tickIncrement(start, stop, count)
}

/** Evenly spaced, human-friendly ticks inside [start, stop]. */
export function ticks(start: number, stop: number, count = 10): number[] {
  if (!(Number.isFinite(start) && Number.isFinite(stop)) || count <= 0) return []
  if (start === stop) return [start]
  const reverse = stop < start
  const [lo, hi] = reverse ? [stop, start] : [start, stop]
  const step = tickStep(lo, hi, count)
  if (!Number.isFinite(step) || step <= 0) return [start, stop]
  const first = Math.ceil(lo / step - 1e-12)
  const last = Math.floor(hi / step + 1e-12)
  const values: number[] = []
  for (let index = first; index <= last; index++) values.push(round(index * step))
  if (reverse) values.reverse()
  return values
}

function round(value: number): number {
  const rounded = Math.round(value * 1e12) / 1e12
  return Object.is(rounded, -0) ? 0 : rounded
}

/** Extends the domain outwards to the nearest tick boundaries. */
export function niceDomain(domain: readonly [number, number], count = 10): [number, number] {
  let [start, stop] = domain
  if (stop < start) [start, stop] = [stop, start]
  const step = tickStep(start, stop, count)
  if (step <= 0 || !Number.isFinite(step)) return [start, stop]
  const lo = Math.floor(start / step) * step
  const hi = Math.ceil(stop / step) * step
  return [round(lo), round(hi)]
}

export type Interpolator = (t: number) => number

export const interpolateNumber: Interpolator = (t) => t

export interface ContinuousScaleOptions {
  clamp?: boolean
  nice?: boolean | number
  round?: boolean
  interpolate?: Interpolator
}

export interface ContinuousScale {
  (value: number): number
  domain(): [number, number]
  domain(values: readonly number[]): ContinuousScale
  range(): [number, number]
  range(values: readonly number[]): ContinuousScale
  invert(value: number): number
  ticks(count?: number): number[]
  tickFormat(count?: number, specifier?: string): (value: number) => string
  nice(count?: number): ContinuousScale
  clamp(enabled?: boolean): ContinuousScale
  copy(): ContinuousScale
}

/** Linear scale with invert, ticks, nice and clamping. */
export function linearScale(
  domain: readonly number[],
  range: readonly number[],
  options: ContinuousScaleOptions = {},
): ContinuousScale {
  let domainValues: [number, number] = [domain[0] ?? 0, domain[1] ?? 1]
  let rangeValues: [number, number] = [range[0] ?? 0, range[1] ?? 1]
  let clampEnabled = options.clamp ?? false
  let roundOutput = options.round ?? false
  const interpolate = options.interpolate ?? interpolateNumber

  const normalize = (value: number): number => {
    const [d0, d1] = domainValues
    if (d0 === d1) return 0.5
    const t = (value - d0) / (d1 - d0)
    return clampEnabled ? Math.min(1, Math.max(0, t)) : t
  }

  const scale = ((value: number): number => {
    const t = normalize(value)
    const output = interpolate(t)
    const [r0, r1] = rangeValues
    const result = r0 + output * (r1 - r0)
    return roundOutput ? Math.round(result) : result
  }) as ContinuousScale

  const api = {
    invert(value: number): number {
      const [r0, r1] = rangeValues
      if (r0 === r1) return domainValues[0]
      const t = (value - r0) / (r1 - r0)
      const clamped = clampEnabled ? Math.min(1, Math.max(0, t)) : t
      return domainValues[0] + clamped * (domainValues[1] - domainValues[0])
    },
    ticks(count = 10): number[] {
      return ticks(domainValues[0], domainValues[1], count)
    },
    tickFormat(count = 10, specifier?: string): (value: number) => string {
      return createTickFormatter(api.ticks(count), specifier)
    },
    nice(count = 10): ContinuousScale {
      domainValues = niceDomain(domainValues, count)
      return scale
    },
    clamp(enabled = true): ContinuousScale {
      clampEnabled = enabled
      return scale
    },
    domain(values?: readonly number[]): ContinuousScale | [number, number] {
      if (!values) return [...domainValues] as [number, number]
      if (values.length < 2) throw new RangeError("Continuous domain needs two values")
      domainValues = [values[0]!, values[values.length - 1]!]
      if (options.nice) api.nice(typeof options.nice === "number" ? options.nice : 10)
      return scale
    },
    range(values?: readonly number[]): ContinuousScale | [number, number] {
      if (!values) return [...rangeValues] as [number, number]
      if (values.length < 2) throw new RangeError("Continuous range needs two values")
      rangeValues = [values[0]!, values[values.length - 1]!]
      return scale
    },
    copy(): ContinuousScale {
      return linearScale(domainValues, rangeValues, { clamp: clampEnabled, round: roundOutput, interpolate })
    },
  }
  Object.assign(scale, api)
  if (options.nice) api.nice(typeof options.nice === "number" ? options.nice : 10)
  return scale
}

/** Formats tick values with consistent decimals derived from their step. */
export function createTickFormatter(values: readonly number[], specifier?: string): (value: number) => string {
  if (specifier) return (value) => applySpecifier(value, specifier)
  if (values.length === 0) return (value) => String(value)
  const step = values.length > 1 ? Math.abs(values[1]! - values[0]!) : Math.abs(values[0]!) || 1
  const decimals = Math.max(0, -Math.floor(Math.log10(step) + 1e-9))
  return (value) => {
    if (Math.abs(value) >= 1e6 || (Math.abs(value) < 1e-4 && value !== 0)) return formatSI(value)
    return value.toFixed(decimals)
  }
}

export function applySpecifier(value: number, specifier: string): string {
  const match = /^(,)?(\+)?(\d*)(?:\.(\d+))?([a-z%])?$/i.exec(specifier.trim())
  if (!match) return String(value)
  const [, group, sign, width, precision, type] = match
  let output: string
  if (type === "%") output = (value * 100).toFixed(precision ? Number(precision) : 0) + "%"
  else if (type === "s") output = formatSI(value, precision ? Number(precision) : 3)
  else if (type === "e") output = value.toExponential(precision ? Number(precision) : 6)
  else if (type === "f") output = value.toFixed(precision ? Number(precision) : 6)
  else if (type === "d") output = String(Math.round(value))
  else if (type === "r") output = formatNumber(value, { precision: precision ? Number(precision) : 6 })
  else output = precision ? value.toFixed(Number(precision)) : String(value)
  if (group === ",") output = groupThousands(output)
  if (sign === "+" && value >= 0) output = `+${output}`
  if (width) output = output.padStart(Number(width), " ")
  return output
}

function groupThousands(text: string): string {
  const [integer, decimals] = text.split(".")
  const grouped = integer!.replace(/\B(?=(\d{3})+(?!\d))/g, ",")
  return decimals === undefined ? grouped : `${grouped}.${decimals}`
}

export interface FormatNumberOptions {
  precision?: number
  trim?: boolean
  sign?: boolean
  grouping?: boolean
}

export function formatNumber(value: number, options: FormatNumberOptions = {}): string {
  if (!Number.isFinite(value)) return String(value)
  const precision = options.precision ?? 6
  let output = value.toPrecision(Math.max(1, precision))
  if (output.includes("e")) output = String(Number(output))
  if (output.includes(".") && options.trim !== false) output = output.replace(/\.?0+$/, "")
  if (options.grouping) output = groupThousands(output)
  if (options.sign && value >= 0) output = `+${output}`
  return output
}

export function formatSI(value: number, precision = 3): string {
  if (value === 0) return "0"
  if (!Number.isFinite(value)) return String(value)
  const units = ["", "k", "M", "G", "T", "P", "E"]
  const negativeUnits = ["", "m", "µ", "n", "p", "f"]
  const sign = value < 0 ? "-" : ""
  const absolute = Math.abs(value)
  if (absolute >= 1) {
    const exponent = Math.min(units.length - 1, Math.floor(Math.log10(absolute) / 3))
    const scaled = absolute / 1000 ** exponent
    return `${sign}${formatNumber(scaled, { precision })}${units[exponent]}`
  }
  const exponent = Math.min(negativeUnits.length - 1, Math.ceil(-Math.log10(absolute) / 3))
  const scaled = absolute * 1000 ** exponent
  return `${sign}${formatNumber(scaled, { precision })}${negativeUnits[exponent]}`
}

export function formatPercent(value: number, precision = 1): string {
  return `${(value * 100).toFixed(precision)}%`
}

export interface BandScaleOptions {
  padding?: number
  paddingInner?: number
  paddingOuter?: number
  align?: number
  round?: boolean
}

export interface BandScale {
  (value: string): number | undefined
  readonly domain: readonly string[]
  readonly range: [number, number]
  bandwidth: number
  step: number
  ticks(): string[]
  invert(position: number): string | undefined
  copy(): BandScale
}

/** Band scale for categorical axes (bar charts). */
export function bandScale(
  domain: readonly string[],
  range: readonly [number, number],
  options: BandScaleOptions = {},
): BandScale {
  const values = [...domain]
  const padding = options.padding ?? 0
  const inner = options.paddingInner ?? padding
  const outer = options.paddingOuter ?? padding
  const align = options.align ?? 0.5
  const roundOutput = options.round ?? false
  const start = range[0]
  const stop = range[1]
  const reverse = stop < start
  const [lo, hi] = reverse ? [stop, start] : [start, stop]
  const step = (hi - lo) / Math.max(1, values.length - inner + outer * 2)
  const bandwidth = step * (1 - inner)
  const offset = lo + step * outer + (hi - lo - step * (values.length - inner)) * align
  const positions = new Map<string, number>()
  values.forEach((value, index) => {
    const position = offset + index * step
    positions.set(value, roundOutput ? Math.round(position) : position)
  })

  const scale = ((value: string): number | undefined => positions.get(value)) as BandScale
  Object.defineProperties(scale, {
    domain: { get: () => values, enumerable: true },
    range: { get: () => [start, stop] as [number, number], enumerable: true },
  })
  Object.assign(scale, {
    bandwidth: roundOutput ? Math.round(bandwidth) : bandwidth,
    step: roundOutput ? Math.round(step) : step,
    ticks: () => [...values],
    invert(position: number): string | undefined {
      const index = Math.floor((position - offset + step * inner * 0.5) / step)
      return values[Math.min(values.length - 1, Math.max(0, index))]
    },
    copy(): BandScale {
      return bandScale(values, [start, stop], options)
    },
  })
  return scale
}

export interface PointScale {
  (value: string): number | undefined
  readonly domain: readonly string[]
  readonly range: [number, number]
  step: number
  ticks(): string[]
  invert(position: number): string | undefined
}

/** Point scale: band scale with zero bandwidth. */
export function pointScale(
  domain: readonly string[],
  range: readonly [number, number],
  options: BandScaleOptions = {},
): PointScale {
  const values = [...domain]
  const padding = options.padding ?? 0
  const outer = options.paddingOuter ?? padding
  const align = options.align ?? 0.5
  const start = range[0]
  const stop = range[1]
  const step = values.length > 1 ? (stop - start) / (values.length - 1 + outer * 2) : 0
  const offset =
    values.length > 1 ? start + step * outer + (stop - start - step * (values.length - 1)) * align : (start + stop) / 2
  const positions = new Map<string, number>()
  values.forEach((value, index) => positions.set(value, offset + index * step))
  const scale = ((value: string): number | undefined => positions.get(value)) as PointScale
  Object.defineProperties(scale, {
    domain: { get: () => values, enumerable: true },
    range: { get: () => [start, stop] as [number, number], enumerable: true },
  })
  Object.assign(scale, {
    step,
    ticks: () => [...values],
    invert: (position: number): string | undefined => values[Math.round((position - offset) / (step || 1))],
    copy: () => pointScale(values, [start, stop], options),
  })
  return scale
}

export interface OrdinalScale<T = string> {
  (value: string): T | undefined
  readonly domain: readonly string[]
  readonly range: readonly T[]
  unknown(value?: T): OrdinalScale<T> | T | undefined
  copy(): OrdinalScale<T>
}

/** Ordinal scale mapping categories onto discrete values (colours, shapes). */
export function ordinalScale<T = string>(
  domain: readonly string[],
  range: readonly T[],
  unknownValue?: T,
): OrdinalScale<T> {
  let values = [...domain]
  let outputs = [...range]
  let unknown = unknownValue
  const map = new Map<string, T>()
  const rebuild = (): void => {
    map.clear()
    values.forEach((value, index) => {
      if (outputs.length > 0) map.set(value, outputs[index % outputs.length]!)
    })
  }
  rebuild()
  const scale = ((value: string): T | undefined => {
    if (!map.has(value) && outputs.length > 0) {
      values = [...values, value]
      map.set(value, outputs[(values.length - 1) % outputs.length]!)
    }
    return map.get(value) ?? unknown
  }) as OrdinalScale<T>
  Object.defineProperties(scale, {
    domain: { get: () => values, enumerable: true },
    range: { get: () => outputs, enumerable: true },
  })
  Object.assign(scale, {
    unknown(value?: T): OrdinalScale<T> | T | undefined {
      if (value === undefined) return unknown
      unknown = value
      return scale
    },
    copy: () => ordinalScale(values, outputs, unknown),
  })
  return scale
}

export interface QuantizeScale {
  (value: number): number
  readonly domain: [number, number]
  readonly range: readonly number[]
  invertExtent(value: number): [number, number]
  thresholds(): number[]
  copy(): QuantizeScale
}

/** Quantize scale: maps a continuous domain onto evenly divided discrete range slots. */
export function quantizeScale(domain: readonly [number, number], range: readonly number[]): QuantizeScale {
  const thresholds: number[] = []
  const segments = Math.max(1, range.length)
  for (let index = 1; index < segments; index++) {
    thresholds.push(domain[0] + ((domain[1] - domain[0]) * index) / segments)
  }
  const scale = ((value: number): number => {
    if (thresholds.length === 0 || value < thresholds[0]!) return range[0]!
    for (let index = 0; index < thresholds.length; index++) {
      if (value < thresholds[index]!) return range[index]!
    }
    return range[range.length - 1]!
  }) as QuantizeScale
  Object.assign(scale, {
    invertExtent(value: number): [number, number] {
      const index = range.indexOf(value)
      if (index === -1) return [Number.NaN, Number.NaN]
      const from = index === 0 ? domain[0] : thresholds[index - 1]!
      const to = index === range.length - 1 ? domain[1] : thresholds[index]!
      return [from, to]
    },
    thresholds: () => [...thresholds],
    copy: () => quantizeScale(domain, range),
  })
  return scale
}

export interface ThresholdScale {
  (value: number): number
  readonly domain: readonly number[]
  readonly range: readonly number[]
  invertExtent(value: number): [number, number]
  copy(): ThresholdScale
}

export function thresholdScale(domain: readonly number[], range: readonly number[]): ThresholdScale {
  const thresholds = [...domain].sort((a, b) => a - b)
  const scale = ((value: number): number => {
    for (let index = 0; index < thresholds.length; index++) if (value < thresholds[index]!) return range[index]!
    return range[range.length - 1]!
  }) as ThresholdScale
  Object.assign(scale, {
    invertExtent(value: number): [number, number] {
      const index = range.indexOf(value)
      if (index === -1) return [Number.NaN, Number.NaN]
      return [
        index === 0 ? Number.NEGATIVE_INFINITY : thresholds[index - 1]!,
        index === thresholds.length ? Number.POSITIVE_INFINITY : thresholds[index]!,
      ]
    },
    copy: () => thresholdScale(thresholds, range),
  })
  return scale
}

export interface LogScaleOptions extends ContinuousScaleOptions {
  base?: number
}

export interface LogScale extends ContinuousScale {
  readonly base: number
}

/** Log scale with configurable base and log-spaced ticks. */
export function logScale(domain: readonly number[], range: readonly number[], options: LogScaleOptions = {}): LogScale {
  const base = options.base ?? 10
  const log = (value: number): number => Math.log(value) / Math.log(base)
  const pow = (value: number): number => base ** value
  const linear = linearScale([log(domain[0] ?? 1), log(domain[1] ?? 10)], range, options)
  const scale = ((value: number): number => linear(log(Math.max(value, Number.MIN_VALUE)))) as LogScale
  Object.assign(scale, linear, {
    base,
    invert: (value: number): number => pow(linear.invert(value)),
    ticks(count = 10): number[] {
      const [d0, d1] = linear.domain()
      const startExponent = Math.floor(d0)
      const endExponent = Math.ceil(d1)
      const values: number[] = []
      for (let exponent = startExponent; exponent <= endExponent; exponent++) {
        for (const multiplier of [1, 2, 5]) {
          const value = multiplier * pow(exponent)
          const position = log(value)
          if (position >= d0 - 1e-9 && position <= d1 + 1e-9) values.push(value)
        }
      }
      if (values.length > count * 4)
        return values.filter((_value, index) => index % Math.ceil(values.length / count) === 0)
      return values
    },
    nice(count = 10): LogScale {
      const [d0, d1] = linear.domain()
      linear.domain([Math.floor(d0), Math.ceil(d1)])
      void count
      return scale
    },
    copy(): LogScale {
      return logScale(domain, range, options)
    },
  } as Partial<LogScale>)
  return scale
}

export interface PowScaleOptions extends ContinuousScaleOptions {
  exponent?: number
}

/** Power scale (sqrt is exponent 0.5). */
export function powScale(
  domain: readonly number[],
  range: readonly number[],
  options: PowScaleOptions = {},
): ContinuousScale {
  const exponent = options.exponent ?? 1
  const transform = (value: number): number => Math.sign(value) * Math.abs(value) ** exponent
  const untransform = (value: number): number => Math.sign(value) * Math.abs(value) ** (1 / exponent)
  const linear = linearScale([transform(domain[0] ?? 0), transform(domain[1] ?? 1)], range, options)
  const scale = ((value: number): number => linear(transform(value))) as ContinuousScale
  Object.assign(scale, linear, {
    invert: (value: number): number => untransform(linear.invert(value)),
    copy: () => powScale(domain, range, options),
  } as Partial<ContinuousScale>)
  return scale
}

export function sqrtScale(domain: readonly number[], range: readonly number[]): ContinuousScale {
  return powScale(domain, range, { exponent: 0.5 })
}

export type TimeInterval = "millisecond" | "second" | "minute" | "hour" | "day" | "week" | "month" | "year"

const INTERVAL_MS: Record<TimeInterval, number> = {
  millisecond: 1,
  second: 1000,
  minute: 60_000,
  hour: 3_600_000,
  day: 86_400_000,
  week: 604_800_000,
  month: 2_592_000_000,
  year: 31_536_000_000,
}

export function timeTicks(start: Date | number, stop: Date | number, count = 10): Date[] {
  const from = new Date(start).getTime()
  const to = new Date(stop).getTime()
  if (!(Number.isFinite(from) && Number.isFinite(to)) || count <= 0) return []
  const span = Math.abs(to - from)
  const target = span / count
  const intervals: TimeInterval[] = ["millisecond", "second", "minute", "hour", "day", "week", "month", "year"]
  const interval = intervals.find((entry) => INTERVAL_MS[entry] >= target) ?? "year"
  const step = INTERVAL_MS[interval]
  const values: Date[] = []
  let cursor = Math.ceil(from / step) * step
  while (cursor <= to) {
    values.push(new Date(cursor))
    cursor += step
  }
  if (values.length === 0) values.push(new Date(from), new Date(to))
  return values
}

export interface TimeScale {
  (value: Date | number): number
  domain(): [number, number]
  domain(values: readonly (Date | number)[]): TimeScale
  range(): [number, number]
  range(values: readonly number[]): TimeScale
  invert(value: number): number
  ticks(count?: number): Date[]
  tickFormat(count?: number): (value: Date | number) => string
  nice(count?: number): TimeScale
  copy(): TimeScale
}

/** Time scale over epoch milliseconds with calendar-aware ticks. */
export function timeScale(domain: readonly (Date | number)[], range: readonly number[]): TimeScale {
  const toNumber = (value: Date | number): number => (value instanceof Date ? value.getTime() : value)
  const linear = linearScale([toNumber(domain[0] ?? 0), toNumber(domain[1] ?? 1)], range)
  const scale = ((value: Date | number): number => linear(toNumber(value))) as unknown as TimeScale
  Object.assign(scale, {
    ticks(count = 10): Date[] {
      const [d0, d1] = linear.domain()
      return timeTicks(d0, d1, count)
    },
    tickFormat(count = 10): (value: Date | number) => string {
      const [domainStart, domainEnd] = linear.domain()
      const span = Math.abs(domainEnd - domainStart)
      const format: Intl.DateTimeFormatOptions =
        span > 2 * INTERVAL_MS.year
          ? { year: "numeric" }
          : span > INTERVAL_MS.day * 60
            ? { month: "short", year: "numeric" }
            : span > INTERVAL_MS.day
              ? { month: "short", day: "numeric" }
              : span > INTERVAL_MS.hour
                ? { hour: "2-digit", minute: "2-digit" }
                : { hour: "2-digit", minute: "2-digit", second: "2-digit" }
      const formatter = new Intl.DateTimeFormat(undefined, format)
      return (value: Date | number) => formatter.format(value instanceof Date ? value : new Date(value))
    },
    domain(values?: readonly (Date | number)[]): TimeScale | [number, number] {
      if (!values) return linear.domain()
      linear.domain([toNumber(values[0]!), toNumber(values[values.length - 1]!)])
      return scale
    },
  } as Partial<TimeScale>)
  return scale
}

/** Symmetric log scale that handles zero and negative values. */
export function symlogScale(domain: readonly number[], range: readonly number[], constant = 1): ContinuousScale {
  const transform = (value: number): number => Math.sign(value) * Math.log1p(Math.abs(value) / constant)
  const untransform = (value: number): number => Math.sign(value) * (Math.exp(Math.abs(value)) - 1) * constant
  const linear = linearScale([transform(domain[0] ?? 0), transform(domain[1] ?? 1)], range)
  const scale = ((value: number): number => linear(transform(value))) as ContinuousScale
  Object.assign(scale, linear, {
    invert: (value: number): number => untransform(linear.invert(value)),
    copy: () => symlogScale(domain, range, constant),
  } as Partial<ContinuousScale>)
  return scale
}
