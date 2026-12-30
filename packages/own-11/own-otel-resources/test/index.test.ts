// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import {
  defaultDetectors,
  defaultResource,
  detectResources,
  envDetector,
  hostDetector,
  mergeResources,
  osDetector,
  parseResourceAttributes,
  processDetector,
  Resource,
  resourceFromAttributes,
  sdkDetector,
  serviceDetector,
  SERVICE_NAME,
  TELEMETRY_SDK_NAME,
} from '../src/index.ts'

describe('parseResourceAttributes', () => {
  test('parses pairs, coerces scalars and decodes values', () => {
    expect(
      parseResourceAttributes('service.name=api,deployment.environment=prod,ratio=0.5,flag=true,empty=,bad,=x,text=a%20b'),
    ).toEqual({
      'service.name': 'api',
      'deployment.environment': 'prod',
      ratio: 0.5,
      flag: true,
      text: 'a b',
    })
    expect(parseResourceAttributes(undefined)).toEqual({})
    expect(parseResourceAttributes('')).toEqual({})
    expect(parseResourceAttributes('bad%zz=v')).toEqual({ 'bad%zz': 'v' })
  })
})

describe('Resource', () => {
  test('is immutable and merges with last-writer-wins', () => {
    const base = Resource.fromAttributes({ a: '1', b: '2' }, 'schema:1')
    const merged = base.merge(Resource.fromAttributes({ b: '3', c: '4' }))
    expect(base.getAttributes()).toEqual({ a: '1', b: '2' })
    expect(merged.getAttributes()).toEqual({ a: '1', b: '3', c: '4' })
    expect(merged.schemaUrl).toBe('schema:1')
    expect(base.merge(Resource.fromAttributes({}, 'schema:2')).schemaUrl).toBe('schema:2')
    expect(base.merge(null)).toBe(base)
    expect(base.merge(undefined)).toBe(base)
    expect(Object.isFrozen(base.getAttributes())).toBe(true)
  })

  test('supports equality and serialization', () => {
    const a = Resource.fromAttributes({ a: 1, b: ['x', 'y'] })
    const b = Resource.fromAttributes({ b: ['x', 'y'], a: 1 })
    expect(a.equals(b)).toBe(true)
    expect(a.equals(Resource.fromAttributes({ a: 1 }))).toBe(false)
    expect(a.equals(null)).toBe(false)
    expect(a.equals(Resource.fromAttributes({ a: 1, b: ['x', 'y'] }, 'schema'))).toBe(false)
    expect(a.toJSON()).toEqual({ attributes: { a: 1, b: ['x', 'y'] } })
    expect(Resource.empty().getAttributes()).toEqual({})
    expect(resourceFromAttributes({ x: 'y' }).getAttributes()).toEqual({ x: 'y' })
  })

  test('merges many resources', () => {
    const merged = mergeResources([
      Resource.fromAttributes({ a: 1 }),
      null,
      Resource.fromAttributes({ b: 2 }),
      Resource.fromAttributes({ a: 3 }),
    ])
    expect(merged.getAttributes()).toEqual({ a: 3, b: 2 })
  })
})

describe('detectors', () => {
  test('env and service detectors honour OTEL variables', () => {
    const env = { OTEL_RESOURCE_ATTRIBUTES: 'team=core,service.name=from-env', OTEL_SERVICE_NAME: 'override' }
    const resource = mergeResources([
      envDetector(env).detect() as Resource,
      serviceDetector(env).detect() as Resource,
    ])
    expect(resource.getAttributes()['service.name']).toBe('override')
    expect(resource.getAttributes().team).toBe('core')
    expect((serviceDetector({}).detect() as Resource).getAttributes()).toEqual({})
  })

  test('process, host, os and sdk detectors expose stable keys', () => {
    const processResource = processDetector({ pid: 42, command: 'run.ts', runtimeName: 'bun', runtimeVersion: '1.5.0' })
      .detect() as Resource
    expect(processResource.getAttributes()).toMatchObject({
      'process.pid': 42,
      'process.command': 'run.ts',
      'process.runtime.name': 'bun',
      'process.runtime.version': '1.5.0',
    })
    const hostResource = hostDetector({ hostname: 'box', arch: 'arm64' }).detect() as Resource
    expect(hostResource.getAttributes()).toEqual({ 'host.name': 'box', 'host.arch': 'arm64' })
    const osResource = osDetector({ type: 'linux', version: '6.1', description: 'linux 6.1', totalMemory: 1024 })
      .detect() as Resource
    expect(osResource.getAttributes()).toMatchObject({ 'os.type': 'linux', 'os.memory.total': 1024 })
    expect((sdkDetector().detect() as Resource).getAttributes()[TELEMETRY_SDK_NAME]).toBe('zyraxon-otel')
  })

  test('detectResources merges, times out and reports errors', async () => {
    const errors: string[] = []
    const resource = await detectResources({
      detectors: [
        { name: 'good', detect: () => Resource.fromAttributes({ good: true }) },
        { name: 'async', detect: async () => Resource.fromAttributes({ async: true }) },
        {
          name: 'broken',
          detect: () => {
            throw new Error('boom')
          },
        },
        { name: 'slow', detect: () => new Promise<Resource>(() => {}) },
        { name: 'nullish', detect: () => undefined as unknown as Resource },
      ],
      timeoutMillis: 10,
      onError: (error, detector) => void errors.push(`${detector}:${(error as Error).message}`),
    })
    expect(resource.getAttributes()).toEqual({ good: true, async: true })
    expect(errors.some((entry) => entry.startsWith('broken:boom'))).toBe(true)
    expect(errors.some((entry) => entry.startsWith('slow:') && entry.includes('timed out'))).toBe(true)
  })

  test('defaultResource contains service and sdk identity', () => {
    const resource = defaultResource({ OTEL_SERVICE_NAME: 'zyraxon-test' })
    expect(resource.getAttributes()[SERVICE_NAME]).toBe('zyraxon-test')
    expect(resource.getAttributes()['telemetry.sdk.language']).toBe('nodejs')
    expect(resource.getAttributes()['process.pid']).toBe(process.pid)
    expect(defaultDetectors({}).map((detector) => detector.name)).toEqual([
      'env',
      'service',
      'process',
      'host',
      'os',
      'sdk',
    ])
    expect(Resource.default().getAttributes()[SERVICE_NAME]).toBeDefined()
  })
})
