// Copyright (c) 2027 onelpawarai. All rights reserved.

import { SchemaError } from "./types.ts"

export interface SchemaIssue {
  path: ReadonlyArray<string | number>
  message: string
  code: string
}

export interface Schema<A> {
  readonly _A: (_: never) => A
  readonly description?: string
  readonly jsonSchema: Record<string, unknown>
  decode(input: unknown): A
  safeDecode(input: unknown): { success: true; value: A } | { success: false; issues: SchemaIssue[] }
  encode(value: A): unknown
  optional(): Schema<A | undefined>
  refine(predicate: (value: A) => boolean, message?: string): Schema<A>
}

type AnySchema = Schema<any>

function makeSchema<A>(options: {
  jsonSchema: Record<string, unknown>
  decode: (input: unknown, path: (string | number)[]) => A
  encode?: (value: A) => unknown
  description?: string
}): Schema<A> {
  const schema: Schema<A> & { __decode?: (input: unknown, path: (string | number)[]) => A } = {
    _A: () => undefined as unknown as A,
    description: options.description,
    jsonSchema: options.jsonSchema,
    decode(input) {
      return options.decode(input, [])
    },
    safeDecode(input) {
      try {
        return { success: true, value: options.decode(input, []) }
      } catch (error) {
        if (error instanceof SchemaError) return { success: false, issues: [...error.issues] }
        throw error
      }
    },
    encode(value) {
      return options.encode ? options.encode(value) : value
    },
    optional() {
      return Schema.optional(schema)
    },
    refine(predicate, message = "value failed refinement") {
      return Schema.refine(schema, predicate, message)
    },
  }
  schema.__decode = options.decode
  return schema
}

function fail(path: (string | number)[], message: string, code: string): never {
  throw new SchemaError([{ path, message, code }])
}

export const Schema = {
  unknown(): Schema<unknown> {
    return makeSchema({ jsonSchema: {}, decode: (input) => input })
  },

  any(): Schema<any> {
    return makeSchema({ jsonSchema: {}, decode: (input) => input })
  },

  string(options: { minLength?: number; maxLength?: number; pattern?: RegExp; description?: string } = {}): Schema<string> {
    const jsonSchema: Record<string, unknown> = { type: "string" }
    if (options.minLength !== undefined) jsonSchema.minLength = options.minLength
    if (options.maxLength !== undefined) jsonSchema.maxLength = options.maxLength
    if (options.pattern) jsonSchema.pattern = options.pattern.source
    if (options.description) jsonSchema.description = options.description
    return makeSchema({
      jsonSchema,
      description: options.description,
      decode(input, path) {
        if (typeof input !== "string") fail(path, `expected string, received ${typeName(input)}`, "invalid_type")
        if (options.minLength !== undefined && input.length < options.minLength)
          fail(path, `string shorter than ${options.minLength}`, "min_length")
        if (options.maxLength !== undefined && input.length > options.maxLength)
          fail(path, `string longer than ${options.maxLength}`, "max_length")
        if (options.pattern && !options.pattern.test(input)) fail(path, `string does not match ${options.pattern}`, "pattern")
        return input
      },
    })
  },

  number(options: { min?: number; max?: number; integer?: boolean; description?: string } = {}): Schema<number> {
    const jsonSchema: Record<string, unknown> = { type: options.integer ? "integer" : "number" }
    if (options.min !== undefined) jsonSchema.minimum = options.min
    if (options.max !== undefined) jsonSchema.maximum = options.max
    if (options.description) jsonSchema.description = options.description
    return makeSchema({
      jsonSchema,
      description: options.description,
      decode(input, path) {
        if (typeof input !== "number" || Number.isNaN(input)) fail(path, `expected number, received ${typeName(input)}`, "invalid_type")
        if (options.integer && !Number.isInteger(input)) fail(path, "expected an integer", "not_integer")
        if (options.min !== undefined && input < options.min) fail(path, `number below ${options.min}`, "min")
        if (options.max !== undefined && input > options.max) fail(path, `number above ${options.max}`, "max")
        return input
      },
    })
  },

  boolean(): Schema<boolean> {
    return makeSchema({
      jsonSchema: { type: "boolean" },
      decode(input, path) {
        if (typeof input !== "boolean") fail(path, `expected boolean, received ${typeName(input)}`, "invalid_type")
        return input
      },
    })
  },

  literal<const T extends string | number | boolean>(value: T): Schema<T> {
    return makeSchema({
      jsonSchema: { const: value },
      decode(input, path) {
        if (input !== value) fail(path, `expected literal ${JSON.stringify(value)}`, "invalid_literal")
        return value
      },
    })
  },

  array<A>(item: Schema<A>): Schema<A[]> {
    return makeSchema({
      jsonSchema: { type: "array", items: item.jsonSchema },
      decode(input, path) {
        if (!Array.isArray(input)) fail(path, `expected array, received ${typeName(input)}`, "invalid_type")
        return input.map((entry, index) => decodeAt(item, entry, [...path, index]))
      },
      encode: (value) => value.map((entry) => item.encode(entry)),
    })
  },

  record<A>(valueSchema: Schema<A>): Schema<Record<string, A>> {
    return makeSchema({
      jsonSchema: { type: "object", additionalProperties: valueSchema.jsonSchema },
      decode(input, path) {
        if (typeof input !== "object" || input === null || Array.isArray(input))
          fail(path, `expected object, received ${typeName(input)}`, "invalid_type")
        const out: Record<string, A> = {}
        for (const [key, entry] of Object.entries(input as Record<string, unknown>))
          out[key] = decodeAt(valueSchema, entry, [...path, key])
        return out
      },
      encode: (record) => Object.fromEntries(Object.entries(record).map(([key, entry]) => [key, valueSchema.encode(entry)])),
    })
  },

  struct<Shape extends Record<string, AnySchema>>(
    shape: Shape,
    options: { description?: string; additionalProperties?: boolean } = {},
  ): Schema<{ [K in keyof Shape]: Shape[K] extends Schema<infer T> ? T : never }> {
    type Out = { [K in keyof Shape]: Shape[K] extends Schema<infer T> ? T : never }
    const additionalProperties = options.additionalProperties ?? false
    const properties: Record<string, unknown> = {}
    const required: string[] = []
    for (const [key, schema] of Object.entries(shape)) {
      properties[key] = schema.jsonSchema
      if (!isOptionalSchema(schema)) required.push(key)
    }
    return makeSchema<Out>({
      jsonSchema: {
        type: "object",
        properties,
        required,
        additionalProperties,
        ...(options.description ? { description: options.description } : {}),
      },
      description: options.description,
      decode(input, path) {
        if (typeof input !== "object" || input === null || Array.isArray(input))
          fail(path, `expected object, received ${typeName(input)}`, "invalid_type")
        const record = input as Record<string, unknown>
        const out: Record<string, unknown> = {}
        const issues: SchemaIssue[] = []
        for (const [key, schema] of Object.entries(shape)) {
          if (!(key in record) || record[key] === undefined) {
            if (!isOptionalSchema(schema)) issues.push({ path: [...path, key], message: "required field is missing", code: "required" })
            continue
          }
          try {
            out[key] = decodeAt(schema, record[key], [...path, key])
          } catch (error) {
            if (error instanceof SchemaError) issues.push(...error.issues)
            else throw error
          }
        }
        if (!additionalProperties) {
          for (const key of Object.keys(record)) {
            if (!(key in shape)) issues.push({ path: [...path, key], message: "unexpected property", code: "unexpected_property" })
          }
        }
        if (issues.length > 0) throw new SchemaError(issues)
        return out as Out
      },
      encode: (value) => {
        const out: Record<string, unknown> = {}
        for (const [key, schema] of Object.entries(shape)) {
          const entry = (value as Record<string, unknown>)[key]
          if (entry !== undefined) out[key] = schema.encode(entry)
        }
        return out
      },
    })
  },

  optional<A>(schema: Schema<A>): Schema<A | undefined> {
    const optional = makeSchema<A | undefined>({
      jsonSchema: schema.jsonSchema,
      decode(input, path) {
        if (input === undefined || input === null) return undefined
        return decodeAt(schema, input, path)
      },
      encode: (value) => (value === undefined ? undefined : schema.encode(value)),
    })
    ;(optional as unknown as { _optional: boolean })._optional = true
    return optional
  },

  nullable<A>(schema: Schema<A>): Schema<A | null> {
    return makeSchema<A | null>({
      jsonSchema: { anyOf: [schema.jsonSchema, { type: "null" }] },
      decode(input, path) {
        if (input === null) return null
        return decodeAt(schema, input, path)
      },
      encode: (value) => (value === null ? null : schema.encode(value)),
    })
  },

  union<A>(...members: Schema<A>[]): Schema<A> {
    return makeSchema<A>({
      jsonSchema: { anyOf: members.map((member) => member.jsonSchema) },
      decode(input, path) {
        const issues: SchemaIssue[] = []
        for (const member of members) {
          try {
            return decodeAt(member, input, path)
          } catch (error) {
            if (error instanceof SchemaError) issues.push(...error.issues)
            else throw error
          }
        }
        throw new SchemaError([{ path, message: `no union member matched`, code: "union" }, ...issues])
      },
    })
  },

  transform<A, B>(schema: Schema<A>, f: (value: A) => B, g: (value: B) => A = (value) => value as unknown as A): Schema<B> {
    return makeSchema<B>({
      jsonSchema: schema.jsonSchema,
      decode(input, path) {
        try {
          return f(decodeAt(schema, input, path))
        } catch (error) {
          if (error instanceof SchemaError) throw new SchemaError(error.issues.map((issue) => ({ ...issue, path: path.length ? issue.path : path })))
          throw error
        }
      },
      encode: (value) => schema.encode(g(value)),
    })
  },

  refine<A>(schema: Schema<A>, predicate: (value: A) => boolean, message = "value failed refinement"): Schema<A> {
    return makeSchema<A>({
      jsonSchema: schema.jsonSchema,
      decode(input, path) {
        const value = decodeAt(schema, input, path)
        if (!predicate(value)) fail(path, message, "refinement")
        return value
      },
      encode: (value) => schema.encode(value),
    })
  },

  /** Compiles a JSON Schema subset into a runtime schema (used by tool inputs). */
  fromJsonSchema(jsonSchema: Record<string, unknown>): Schema<unknown> {
    return jsonSchemaToSchema(jsonSchema)
  },
}

/** Routes nested decoding through the internal path-aware decoder. */
function decodeAt(schema: AnySchema, input: unknown, path: (string | number)[]): any {
  const internal = (schema as unknown as { __decode?: (input: unknown, path: (string | number)[]) => unknown }).__decode
  return internal ? internal(input, path) : schema.decode(input)
}

function isOptionalSchema(schema: AnySchema): boolean {
  return Boolean((schema as unknown as { _optional?: boolean })._optional)
}

function typeName(value: unknown): string {
  if (value === null) return "null"
  if (Array.isArray(value)) return "array"
  return typeof value
}

function jsonSchemaToSchema(jsonSchema: Record<string, unknown>): Schema<unknown> {
  const type = jsonSchema.type as string | string[] | undefined
  const anyOf = jsonSchema.anyOf as Record<string, unknown>[] | undefined
  const constValue = jsonSchema.const
  if (constValue !== undefined) return Schema.literal(constValue as string | number | boolean)
  if (anyOf) return Schema.union(...anyOf.map(jsonSchemaToSchema))
  if (Array.isArray(type)) return Schema.union(...type.map((entry) => jsonSchemaToSchema({ ...jsonSchema, type: entry })))
  switch (type) {
    case "string":
      return Schema.string({
        minLength: jsonSchema.minLength as number | undefined,
        maxLength: jsonSchema.maxLength as number | undefined,
        pattern: typeof jsonSchema.pattern === "string" ? new RegExp(jsonSchema.pattern) : undefined,
      })
    case "number":
      return Schema.number({ min: jsonSchema.minimum as number | undefined, max: jsonSchema.maximum as number | undefined })
    case "integer":
      return Schema.number({ integer: true, min: jsonSchema.minimum as number | undefined, max: jsonSchema.maximum as number | undefined })
    case "boolean":
      return Schema.boolean()
    case "array":
      return Schema.array(jsonSchemaToSchema((jsonSchema.items as Record<string, unknown>) ?? {}))
    case "object": {
      const properties = (jsonSchema.properties as Record<string, Record<string, unknown>> | undefined) ?? {}
      const required = new Set((jsonSchema.required as string[] | undefined) ?? [])
      const shape: Record<string, AnySchema> = {}
      for (const [key, propertySchema] of Object.entries(properties)) {
        const compiled = jsonSchemaToSchema(propertySchema)
        shape[key] = required.has(key) ? compiled : Schema.optional(compiled)
      }
      return Schema.struct(shape, { additionalProperties: jsonSchema.additionalProperties !== false })
    }
    case "null":
      return Schema.nullable(Schema.unknown()) as unknown as Schema<unknown>
    default:
      return Schema.unknown()
  }
}
