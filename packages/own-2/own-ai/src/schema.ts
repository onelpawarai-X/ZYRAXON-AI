// Copyright (c) 2027 onelpawarai. All rights reserved.

import { InvalidToolInputError } from "./errors.ts"
import type { JSONSchema } from "./types.ts"

export interface ValidationIssue {
  path: string
  message: string
  code: string
}

/** Validates a value against the JSON Schema subset used by tool inputs. */
export function validateSchema(schema: JSONSchema, value: unknown, path = ""): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const type = schema.type as string | string[] | undefined
  const anyOf = schema.anyOf as JSONSchema[] | undefined
  const oneOf = schema.oneOf as JSONSchema[] | undefined
  const enumValues = schema.enum as unknown[] | undefined
  const constValue = schema.const

  if (constValue !== undefined && value !== constValue) {
    issues.push({ path, message: `expected ${JSON.stringify(constValue)}`, code: "invalid_literal" })
    return issues
  }
  if (enumValues && !enumValues.some((entry) => JSON.stringify(entry) === JSON.stringify(value))) {
    issues.push({ path, message: `expected one of ${JSON.stringify(enumValues)}`, code: "invalid_enum" })
    return issues
  }
  if (anyOf) {
    const results = anyOf.map((member) => validateSchema(member, value, path))
    if (results.every((result) => result.length > 0)) {
      issues.push({ path, message: "value did not match any allowed schema", code: "any_of" })
      return issues
    }
    return []
  }
  if (oneOf) {
    const matches = oneOf.filter((member) => validateSchema(member, value, path).length === 0)
    if (matches.length !== 1) issues.push({ path, message: "value must match exactly one schema", code: "one_of" })
    return issues
  }

  if (Array.isArray(type)) {
    const results = type.map((entry) => validateSchema({ ...schema, type: entry }, value, path))
    if (results.every((result) => result.length > 0)) issues.push({ path, message: `expected ${type.join(" | ")}`, code: "type" })
    return issues
  }

  switch (type) {
    case "object": {
      if (typeof value !== "object" || value === null || Array.isArray(value)) {
        issues.push({ path, message: "expected object", code: "type" })
        return issues
      }
      const record = value as Record<string, unknown>
      const properties = (schema.properties as Record<string, JSONSchema>) ?? {}
      const required = (schema.required as string[]) ?? []
      for (const key of required) {
        if (record[key] === undefined) issues.push({ path: joinPath(path, key), message: "required property missing", code: "required" })
      }
      for (const [key, propertySchema] of Object.entries(properties)) {
        if (record[key] === undefined) continue
        issues.push(...validateSchema(propertySchema, record[key], joinPath(path, key)))
      }
      if (schema.additionalProperties === false) {
        for (const key of Object.keys(record)) {
          if (!(key in properties)) issues.push({ path: joinPath(path, key), message: "unexpected property", code: "additional_property" })
        }
      } else if (typeof schema.additionalProperties === "object" && schema.additionalProperties) {
        for (const key of Object.keys(record)) {
          if (!(key in properties))
            issues.push(...validateSchema(schema.additionalProperties as JSONSchema, record[key], joinPath(path, key)))
        }
      }
      return issues
    }
    case "array": {
      if (!Array.isArray(value)) {
        issues.push({ path, message: "expected array", code: "type" })
        return issues
      }
      if (typeof schema.minItems === "number" && value.length < schema.minItems)
        issues.push({ path, message: `expected at least ${schema.minItems} items`, code: "min_items" })
      if (typeof schema.maxItems === "number" && value.length > schema.maxItems)
        issues.push({ path, message: `expected at most ${schema.maxItems} items`, code: "max_items" })
      if (schema.items && typeof schema.items === "object")
        value.forEach((entry, index) => issues.push(...validateSchema(schema.items as JSONSchema, entry, joinPath(path, index))))
      return issues
    }
    case "string": {
      if (typeof value !== "string") {
        issues.push({ path, message: "expected string", code: "type" })
        return issues
      }
      if (typeof schema.minLength === "number" && value.length < schema.minLength)
        issues.push({ path, message: `shorter than ${schema.minLength}`, code: "min_length" })
      if (typeof schema.maxLength === "number" && value.length > schema.maxLength)
        issues.push({ path, message: `longer than ${schema.maxLength}`, code: "max_length" })
      if (typeof schema.pattern === "string" && !new RegExp(schema.pattern).test(value))
        issues.push({ path, message: `does not match ${schema.pattern}`, code: "pattern" })
      return issues
    }
    case "number":
    case "integer": {
      if (typeof value !== "number" || Number.isNaN(value)) {
        issues.push({ path, message: `expected ${type}`, code: "type" })
        return issues
      }
      if (type === "integer" && !Number.isInteger(value)) issues.push({ path, message: "expected integer", code: "integer" })
      if (typeof schema.minimum === "number" && value < schema.minimum)
        issues.push({ path, message: `below minimum ${schema.minimum}`, code: "minimum" })
      if (typeof schema.maximum === "number" && value > schema.maximum)
        issues.push({ path, message: `above maximum ${schema.maximum}`, code: "maximum" })
      return issues
    }
    case "boolean":
      if (typeof value !== "boolean") issues.push({ path, message: "expected boolean", code: "type" })
      return issues
    case "null":
      if (value !== null) issues.push({ path, message: "expected null", code: "type" })
      return issues
    default:
      return issues
  }
}

function joinPath(path: string, key: string | number): string {
  return path ? `${path}.${key}` : String(key)
}

/** Accepts a plain JSON Schema, a Standard Schema or a zod-like schema object. */
export function asJsonSchema(schema: unknown): JSONSchema {
  if (!schema || typeof schema !== "object") return {}
  const candidate = schema as {
    jsonSchema?: JSONSchema
    toJSONSchema?: () => JSONSchema
    "~standard"?: { jsonSchema?: JSONSchema }
    _def?: unknown
  }
  if (candidate.jsonSchema) return candidate.jsonSchema
  if (typeof candidate.toJSONSchema === "function") return candidate.toJSONSchema()
  if (candidate["~standard"]?.jsonSchema) return candidate["~standard"].jsonSchema
  return schema as JSONSchema
}

/** Parses/validates tool input, throwing `InvalidToolInputError` on mismatch. */
export function parseToolInput(toolName: string, schema: JSONSchema, rawInput: string): unknown {
  let parsed: unknown
  try {
    parsed = rawInput.trim() === "" ? {} : JSON.parse(rawInput)
  } catch (error) {
    throw new InvalidToolInputError(toolName, rawInput, [{ path: "", message: `invalid JSON: ${(error as Error).message}` }])
  }
  const issues = validateSchema(schema, parsed)
  if (issues.length > 0) throw new InvalidToolInputError(toolName, rawInput, issues)
  return parsed
}
