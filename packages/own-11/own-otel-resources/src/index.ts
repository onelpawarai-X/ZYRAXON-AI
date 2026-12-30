// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Resources: the immutable description of the entity producing telemetry.
 *
 * Detectors read the environment, process, host and OS; merges are
 * last-writer-wins with a single schema URL. Everything is injectable so the
 * default resource can be asserted in tests without touching the real machine.
 */
import { arch, hostname, platform, release, totalmem, type as osType, version as osVersion } from 'node:os'
import type { Attributes, AttributeValue } from '@zyraxon-ai/own-otel-api'

export const SERVICE_NAME = 'service.name'
export const SERVICE_VERSION = 'service.version'
export const TELEMETRY_SDK_NAME = 'telemetry.sdk.name'
export const TELEMETRY_SDK_LANGUAGE = 'telemetry.sdk.language'
export const TELEMETRY_SDK_VERSION = 'telemetry.sdk.version'

export const SDK_NAME = 'zyraxon-otel'
export const SDK_VERSION = '1.0.0'

export interface ResourceAttributes extends Attributes {}

export class Resource {
  readonly attributes: ResourceAttributes
  readonly schemaUrl?: string

  constructor(attributes: ResourceAttributes = {}, schemaUrl?: string) {
    this.attributes = Object.freeze({ ...attributes })
    this.schemaUrl = schemaUrl
  }

  static empty(): Resource {
    return new Resource({})
  }

  static fromAttributes(attributes: ResourceAttributes, schemaUrl?: string): Resource {
    return new Resource(attributes, schemaUrl)
  }

  static default(): Resource {
    return defaultResource()
  }

  getAttributes(): ResourceAttributes {
    return this.attributes
  }

  /** Merge `other` over this resource (`other` wins on conflicts). */
  merge(other: Resource | null | undefined): Resource {
    if (!other) return this
    return new Resource(
      { ...this.attributes, ...other.attributes },
      other.schemaUrl ?? this.schemaUrl,
    )
  }

  equals(other: Resource | null | undefined): boolean {
    if (!other) return false
    if (this.schemaUrl !== other.schemaUrl) return false
    const a = Object.entries(this.attributes)
    const b = Object.entries(other.attributes)
    if (a.length !== b.length) return false
    return a.every(([key, value]) => JSON.stringify(other.attributes[key]) === JSON.stringify(value))
  }

  toJSON(): { attributes: ResourceAttributes; schemaUrl?: string } {
    return { attributes: { ...this.attributes }, ...(this.schemaUrl ? { schemaUrl: this.schemaUrl } : {}) }
  }
}

/** Merge resources left-to-right (later resources win). */
export function mergeResources(resources: Array<Resource | null | undefined>): Resource {
  return resources.reduce<Resource>((accumulator, resource) => accumulator.merge(resource), Resource.empty())
}

/* ---------------------------------------------------------------- detectors */

export interface ResourceDetector {
  readonly name: string
  detect(): Resource | Promise<Resource>
}

export type Env = Record<string, string | undefined>

/** Parse `OTEL_RESOURCE_ATTRIBUTES` (`k=v,k2=v2`, percent-encoded values). */
export function parseResourceAttributes(value: string | undefined): ResourceAttributes {
  if (!value) return {}
  const attributes: ResourceAttributes = {}
  for (const part of value.split(',')) {
    const trimmed = part.trim()
    if (!trimmed) continue
    const separator = trimmed.indexOf('=')
    if (separator <= 0) continue
    const key = trimmed.slice(0, separator).trim()
    if (!key) continue
    let raw = trimmed.slice(separator + 1).trim()
    try {
      raw = decodeURIComponent(raw)
    } catch {
      // keep the raw value when it is not valid percent-encoding
    }
    if (raw === '') continue
    attributes[key] = coerce(raw)
  }
  return attributes
}

function coerce(value: string): AttributeValue {
  if (value === 'true') return true
  if (value === 'false') return false
  if (/^-?\d+(\.\d+)?$/.test(value)) {
    const number = Number(value)
    return Number.isFinite(number) ? number : value
  }
  return value
}

export function envDetector(env: Env = process.env): ResourceDetector {
  return {
    name: 'env',
    detect: () => Resource.fromAttributes(parseResourceAttributes(env.OTEL_RESOURCE_ATTRIBUTES)),
  }
}

export function serviceDetector(env: Env = process.env): ResourceDetector {
  return {
    name: 'service',
    detect: () => {
      const name = env.OTEL_SERVICE_NAME ?? env.ZYRAXON_SERVICE_NAME
      const version = env.OTEL_SERVICE_VERSION ?? env.ZYRAXON_SERVICE_VERSION
      const attributes: ResourceAttributes = {}
      if (name) attributes[SERVICE_NAME] = name
      if (version) attributes[SERVICE_VERSION] = version
      return Resource.fromAttributes(attributes)
    },
  }
}

export interface ProcessInfo {
  pid: number
  command: string
  executablePath: string
  runtimeName: string
  runtimeVersion: string
  runtimeDescription: string
}

export function processDetector(info?: Partial<ProcessInfo>): ResourceDetector {
  return {
    name: 'process',
    detect: () => {
      const runtime = info?.runtimeName ?? (process.versions.bun ? 'bun' : 'node')
      const attributes: ResourceAttributes = {
        'process.pid': info?.pid ?? process.pid,
        'process.command': info?.command ?? process.argv[1] ?? '',
        'process.executable.path': info?.executablePath ?? process.execPath,
        'process.runtime.name': runtime,
        'process.runtime.version': info?.runtimeVersion ?? (runtime === 'bun' ? process.versions.bun! : process.versions.node),
        'process.runtime.description': info?.runtimeDescription ?? `${runtime} ${process.version}`,
      }
      return Resource.fromAttributes(attributes)
    },
  }
}

export interface HostInfo {
  hostname: string
  arch: string
}

export function hostDetector(info: Partial<HostInfo> = {}): ResourceDetector {
  return {
    name: 'host',
    detect: () =>
      Resource.fromAttributes({
        'host.name': info.hostname ?? hostname(),
        'host.arch': info.arch ?? arch(),
      }),
  }
}

export interface OsInfo {
  type: string
  version: string
  description: string
  totalMemory: number
}

export function osDetector(info: Partial<OsInfo> = {}): ResourceDetector {
  return {
    name: 'os',
    detect: () => {
      const type = info.type ?? osType()
      const version = info.version ?? osVersion()
      return Resource.fromAttributes({
        'os.type': type,
        'os.version': version,
        'os.description': info.description ?? `${type} ${release()}`,
        'os.memory.total': info.totalMemory ?? totalmem(),
      })
    },
  }
}

export function sdkDetector(): ResourceDetector {
  return {
    name: 'sdk',
    detect: () =>
      Resource.fromAttributes({
        [TELEMETRY_SDK_NAME]: SDK_NAME,
        [TELEMETRY_SDK_LANGUAGE]: 'nodejs',
        [TELEMETRY_SDK_VERSION]: SDK_VERSION,
      }),
  }
}

export function defaultDetectors(env: Env = process.env): ResourceDetector[] {
  return [envDetector(env), serviceDetector(env), processDetector(), hostDetector(), osDetector(), sdkDetector()]
}

export interface DetectOptions {
  detectors?: ResourceDetector[]
  timeoutMillis?: number
  onError?: (error: unknown, detector: string) => void
}

/** Run detectors concurrently, ignoring failures and honouring a deadline. */
export async function detectResources(options: DetectOptions = {}): Promise<Resource> {
  const detectors = options.detectors ?? defaultDetectors()
  const timeoutMillis = options.timeoutMillis ?? 5000
  const results = await Promise.all(
    detectors.map(async (detector) => {
      try {
        const result = await withTimeout(Promise.resolve(detector.detect()), timeoutMillis)
        return result ?? Resource.empty()
      } catch (error) {
        options.onError?.(error, detector.name)
        return Resource.empty()
      }
    }),
  )
  return mergeResources(results)
}

function withTimeout<A>(promise: Promise<A>, timeoutMillis: number): Promise<A> {
  if (!Number.isFinite(timeoutMillis) || timeoutMillis <= 0) return promise
  return new Promise<A>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`resource detector timed out after ${timeoutMillis}ms`)), timeoutMillis)
    ;(timer as { unref?: () => void }).unref?.()
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        clearTimeout(timer)
        reject(error)
      },
    )
  })
}

/** The resource every provider starts from. */
export function defaultResource(env: Env = process.env): Resource {
  const resource = mergeResources([
    Resource.fromAttributes({
      [SERVICE_NAME]: 'unknown_service',
      [SERVICE_VERSION]: '0.0.0',
    }),
    envDetector(env).detect() as Resource,
    serviceDetector(env).detect() as Resource,
    processDetector().detect() as Resource,
    hostDetector().detect() as Resource,
    osDetector().detect() as Resource,
    sdkDetector().detect() as Resource,
  ])
  return resource
}

export function resourceFromAttributes(attributes: ResourceAttributes, schemaUrl?: string): Resource {
  return Resource.fromAttributes(attributes, schemaUrl)
}
