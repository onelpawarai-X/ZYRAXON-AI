// Copyright (c) 2027 onelpawarai. All rights reserved.

import type { JSONSchema } from "@zyraxon-ai/own-provider"
import { InvalidToolInputError, TypeValidationError } from "@zyraxon-ai/own-provider"

export interface SchemaValidationResult {
  valid: boolean
  errors: string[]
}

interface ValidateContext {
  root: JSONSchema
  errors: string[]
  path: string
}

function typeOf(value: unknown): string {
  if (value === null) return "null"
  if (Array.isArray(value)) return "array"
  if (typeof value === "number") return Number.isInteger(value) ? "integer" : "number"
  return typeof value
}

function matchesType(value: unknown, type: string): boolean {
  const actual = typeOf(value)
  if (type === "number") return actual === "number" || actual === "integer"
  if (type === "integer") return actual === "integer"
  return actual === type
}

function resolveRef(ref: string, root: JSONSchema): JSONSchema | undefined {
  if (!ref.startsWith("#/")) return undefined
  const segments = ref.slice(2).split("/")
  let current: unknown = root
  for (const segment of segments) {
    if (typeof current !== "object" || current === null) return undefined
    current = (current as Record<string, unknown>)[segment.replace(/~1/g, "/").replace(/~0/g, "~")]
  }
  return typeof current === "object" && current !== null ? (current as JSONSchema) : undefined
}

function validate(value: unknown, schema: JSONSchema, ctx: ValidateContext, depth = 0): void {
  if (depth > 64) {
    ctx.errors.push(`${ctx.path}: schema recursion limit exceeded`)
    return
  }
  if (schema.$ref) {
    const resolved = resolveRef(schema.$ref, ctx.root)
    if (!resolved) {
      ctx.errors.push(`${ctx.path}: unresolved $ref ${schema.$ref}`)
      return
    }
    validate(value, resolved, ctx, depth + 1)
    return
  }
  if (schema.const !== undefined && JSON.stringify(schema.const) !== JSON.stringify(value)) {
    ctx.errors.push(`${ctx.path}: expected const ${JSON.stringify(schema.const)}`)
    return
  }
  if (schema.enum && !schema.enum.some((candidate) => JSON.stringify(candidate) === JSON.stringify(value))) {
    ctx.errors.push(`${ctx.path}: expected one of ${JSON.stringify(schema.enum)}`)
  }
  if (schema.allOf) for (const sub of schema.allOf) validate(value, sub, ctx, depth + 1)
  if (schema.anyOf && !schema.anyOf.some((sub) => isValid(value, sub, ctx.root))) ctx.errors.push(`${ctx.path}: does not match anyOf`)
  if (schema.oneOf) {
    const matches = schema.oneOf.filter((sub) => isValid(value, sub, ctx.root)).length
    if (matches !== 1) ctx.errors.push(`${ctx.path}: expected exactly one oneOf match, got ${matches}`)
  }
  if (schema.not && isValid(value, schema.not, ctx.root)) ctx.errors.push(`${ctx.path}: matches forbidden schema`)

  const types = schema.type === undefined ? undefined : Array.isArray(schema.type) ? schema.type : [schema.type]
  if (types && !types.some((type) => matchesType(value, type))) {
    ctx.errors.push(`${ctx.path}: expected ${types.join(" | ")}, received ${typeOf(value)}`)
    return
  }
  if (value === null) return

  if (typeof value === "number") {
    if (schema.minimum !== undefined && value < schema.minimum) ctx.errors.push(`${ctx.path}: must be >= ${schema.minimum}`)
    if (schema.maximum !== undefined && value > schema.maximum) ctx.errors.push(`${ctx.path}: must be <= ${schema.maximum}`)
    if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) ctx.errors.push(`${ctx.path}: must be > ${schema.exclusiveMinimum}`)
    if (schema.exclusiveMaximum !== undefined && value >= schema.exclusiveMaximum) ctx.errors.push(`${ctx.path}: must be < ${schema.exclusiveMaximum}`)
    if (schema.multipleOf !== undefined && schema.multipleOf > 0 && value % schema.multipleOf !== 0) ctx.errors.push(`${ctx.path}: must be a multiple of ${schema.multipleOf}`)
  }

  if (typeof value === "string") {
    if (schema.minLength !== undefined && value.length < schema.minLength) ctx.errors.push(`${ctx.path}: shorter than ${schema.minLength}`)
    if (schema.maxLength !== undefined && value.length > schema.maxLength) ctx.errors.push(`${ctx.path}: longer than ${schema.maxLength}`)
    if (schema.pattern) {
      try {
        if (!new RegExp(schema.pattern, "u").test(value)) ctx.errors.push(`${ctx.path}: does not match pattern ${schema.pattern}`)
      } catch {
        // ignore malformed provider patterns instead of failing the call
      }
    }
  }

  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) ctx.errors.push(`${ctx.path}: fewer than ${schema.minItems} items`)
    if (schema.maxItems !== undefined && value.length > schema.maxItems) ctx.errors.push(`${ctx.path}: more than ${schema.maxItems} items`)
    if (schema.uniqueItems) {
      const seen = new Set(value.map((item) => JSON.stringify(item)))
      if (seen.size !== value.length) ctx.errors.push(`${ctx.path}: items must be unique`)
    }
    if (Array.isArray(schema.prefixItems)) {
      schema.prefixItems.forEach((itemSchema, index) => {
        if (index < value.length) validate(value[index], itemSchema, { ...ctx, path: `${ctx.path}[${index}]` }, depth + 1)
      })
    }
    if (schema.items && !Array.isArray(schema.items)) {
      value.forEach((item, index) => validate(item, schema.items as JSONSchema, { ...ctx, path: `${ctx.path}[${index}]` }, depth + 1))
    }
  }

  if (typeof value === "object" && !Array.isArray(value)) {
    const record = value as Record<string, unknown>
    const properties = schema.properties ?? {}
    for (const required of schema.required ?? []) if (!(required in record)) ctx.errors.push(`${ctx.path}: missing required property "${required}"`)
    for (const [key, propertySchema] of Object.entries(properties)) {
      if (key in record) validate(record[key], propertySchema, { ...ctx, path: `${ctx.path}.${key}` }, depth + 1)
    }
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(record)) if (!(key in properties)) ctx.errors.push(`${ctx.path}: unexpected property "${key}"`)
    } else if (typeof schema.additionalProperties === "object") {
      for (const [key, entry] of Object.entries(record)) {
        if (!(key in properties)) validate(entry, schema.additionalProperties, { ...ctx, path: `${ctx.path}.${key}` }, depth + 1)
      }
    }
    if (schema.minProperties !== undefined && Object.keys(record).length < schema.minProperties) ctx.errors.push(`${ctx.path}: too few properties`)
    if (schema.maxProperties !== undefined && Object.keys(record).length > schema.maxProperties) ctx.errors.push(`${ctx.path}: too many properties`)
  }
}

function isValid(value: unknown, schema: JSONSchema, root: JSONSchema): boolean {
  const errors: string[] = []
  validate(value, schema, { root, errors, path: "$" })
  return errors.length === 0
}

export function validateSchema(value: unknown, schema: JSONSchema, options: { root?: JSONSchema } = {}): SchemaValidationResult {
  const errors: string[] = []
  validate(value, schema, { root: options.root ?? schema, errors, path: "$" })
  return { valid: errors.length === 0, errors }
}

export function assertValidSchema(value: unknown, schema: JSONSchema): void {
  const result = validateSchema(value, schema)
  if (!result.valid) throw new TypeValidationError(value, result.errors)
}

export function assertValidToolInput(toolName: string, value: unknown, schema: JSONSchema, toolCallId?: string): void {
  const result = validateSchema(value, schema)
  if (!result.valid) throw new InvalidToolInputError(toolName, result.errors, toolCallId)
}

/** OpenAI strict mode requires every property listed in `required` and no extras. */
export function toStrictSchema(schema: JSONSchema): JSONSchema {
  const clone = structuredClone(schema) as JSONSchema
  const walk = (node: JSONSchema) => {
    if (node.type === "object" || node.properties) {
      node.additionalProperties = false
      node.required = Object.keys(node.properties ?? {})
      for (const child of Object.values(node.properties ?? {})) walk(child)
    }
    if (node.items && !Array.isArray(node.items)) walk(node.items)
    for (const sub of node.anyOf ?? []) walk(sub)
    for (const sub of node.oneOf ?? []) walk(sub)
    for (const sub of node.allOf ?? []) walk(sub)
  }
  walk(clone)
  return clone
}

const GOOGLE_UNSUPPORTED = new Set([
  "$schema",
  "$id",
  "$ref",
  "$defs",
  "additionalProperties",
  "examples",
  "default",
  "const",
  "prefixItems",
  "uniqueItems",
  "minProperties",
  "maxProperties",
  "not",
  "pattern",
])

/** Google/Gemini accepts an OpenAPI subset; strip the rest and inline types. */
export function toGoogleSchema(schema: JSONSchema): JSONSchema {
  const convert = (node: JSONSchema): JSONSchema => {
    const out: JSONSchema = {}
    for (const [key, value] of Object.entries(node)) {
      if (GOOGLE_UNSUPPORTED.has(key)) continue
      if (key === "type" && Array.isArray(value)) {
        const nonNull = value.filter((entry) => entry !== "null")
        out.type = nonNull.length === 1 ? nonNull[0] : nonNull
        if (value.includes("null")) out.nullable = true
        continue
      }
      if (key === "properties" && typeof value === "object" && value !== null) {
        out.properties = Object.fromEntries(
          Object.entries(value as Record<string, JSONSchema>).map(([prop, propSchema]) => [prop, convert(propSchema)]),
        )
        continue
      }
      if (key === "items" && typeof value === "object" && value !== null && !Array.isArray(value)) {
        out.items = convert(value as JSONSchema)
        continue
      }
      if ((key === "anyOf" || key === "oneOf" || key === "allOf") && Array.isArray(value)) {
        out[key] = (value as JSONSchema[]).map(convert)
        continue
      }
      out[key] = value
    }
    if (Array.isArray(out.enum) && out.enum.length > 0 && out.type === undefined) {
      const kinds = new Set(out.enum.map((entry) => typeOf(entry)))
      if (kinds.size === 1) out.type = [...kinds][0]
    }
    return out
  }
  return convert(schema)
}

/** Minimal JSON-Schema builder used by providers, tools and tests. */
export const s = {
  object(
    properties: Record<string, JSONSchema> = {},
    options: { required?: string[]; additionalProperties?: boolean; description?: string } = {},
  ): JSONSchema {
    return {
      type: "object",
      properties,
      required: options.required ?? Object.keys(properties),
      additionalProperties: options.additionalProperties ?? false,
      ...(options.description ? { description: options.description } : {}),
    }
  },
  array(items: JSONSchema, options: { minItems?: number; maxItems?: number; description?: string } = {}): JSONSchema {
    return { type: "array", items, ...options }
  },
  string(options: { enum?: string[]; description?: string; minLength?: number; maxLength?: number; pattern?: string } = {}): JSONSchema {
    return { type: "string", ...options }
  },
  number(options: { minimum?: number; maximum?: number; description?: string } = {}): JSONSchema {
    return { type: "number", ...options }
  },
  integer(options: { minimum?: number; maximum?: number; description?: string } = {}): JSONSchema {
    return { type: "integer", ...options }
  },
  boolean(options: { description?: string } = {}): JSONSchema {
    return { type: "boolean", ...options }
  },
  literal(value: string | number | boolean | null): JSONSchema {
    return { const: value, type: typeOf(value) === "integer" ? "integer" : typeOf(value) }
  },
  enum(values: Array<string | number | boolean | null>, options: { description?: string } = {}): JSONSchema {
    return { enum: values, ...options }
  },
  union(schemas: JSONSchema[], options: { description?: string } = {}): JSONSchema {
    return { anyOf: schemas, ...options }
  },
  optional(schema: JSONSchema): JSONSchema {
    return { anyOf: [schema, { type: "null" }] }
  },
  ref(name: string): JSONSchema {
    return { $ref: `#/$defs/${name}` }
  },
  any(): JSONSchema {
    return {}
  },
} as const

/** Fills `default` values into an object (non-mutating), used before validation. */
export function applyDefaults(value: unknown, schema: JSONSchema): unknown {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return value
  const record = { ...(value as Record<string, unknown>) }
  for (const [key, propSchema] of Object.entries(schema.properties ?? {})) {
    if (!(key in record) && propSchema.default !== undefined) record[key] = propSchema.default
  }
  return record
}
