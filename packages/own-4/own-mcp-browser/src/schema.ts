// Copyright (c) 2026 onelpawarai. All rights reserved.

export interface JsonSchema {
  type?: "object" | "string" | "number" | "integer" | "boolean" | "array" | "null"
  description?: string
  properties?: Record<string, JsonSchema>
  required?: string[]
  items?: JsonSchema
  enum?: Array<string | number | boolean>
  default?: unknown
  minimum?: number
  maximum?: number
  minLength?: number
  maxLength?: number
  maxItems?: number
  additionalProperties?: boolean
  oneOf?: JsonSchema[]
}

export interface ValidationIssue {
  path: string
  message: string
}

/**
 * Validates tool arguments against the JSON Schema subset we publish. MCP
 * clients are untrusted input, so every call is checked before it reaches the
 * browser layer.
 */
export function validate(schema: JsonSchema, value: unknown, path = ""): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const at = path === "" ? "arguments" : path
  if (schema.oneOf) {
    const matches = schema.oneOf.filter((candidate) => validate(candidate, value, path).length === 0)
    if (matches.length !== 1) issues.push({ path: at, message: `must match exactly one of ${schema.oneOf.length} variants` })
    return issues
  }
  if (schema.enum && !schema.enum.includes(value as string | number | boolean)) {
    issues.push({ path: at, message: `must be one of ${schema.enum.map(String).join(", ")}` })
    return issues
  }
  switch (schema.type) {
    case "object": {
      if (value === null || typeof value !== "object" || Array.isArray(value)) {
        issues.push({ path: at, message: "must be an object" })
        return issues
      }
      const record = value as Record<string, unknown>
      for (const key of schema.required ?? []) {
        if (record[key] === undefined) issues.push({ path: `${at}.${key}`, message: "is required" })
      }
      for (const [key, child] of Object.entries(schema.properties ?? {})) {
        if (record[key] === undefined) continue
        issues.push(...validate(child, record[key], `${at}.${key}`))
      }
      if (schema.additionalProperties === false) {
        for (const key of Object.keys(record)) {
          if (!(key in (schema.properties ?? {}))) issues.push({ path: `${at}.${key}`, message: "is not allowed" })
        }
      }
      return issues
    }
    case "array": {
      if (!Array.isArray(value)) {
        issues.push({ path: at, message: "must be an array" })
        return issues
      }
      if (schema.maxItems !== undefined && value.length > schema.maxItems) issues.push({ path: at, message: `must have at most ${schema.maxItems} items` })
      if (schema.items) value.forEach((entry, index) => issues.push(...validate(schema.items!, entry, `${at}[${index}]`)))
      return issues
    }
    case "string": {
      if (typeof value !== "string") {
        issues.push({ path: at, message: "must be a string" })
        return issues
      }
      if (schema.minLength !== undefined && value.length < schema.minLength) issues.push({ path: at, message: `must be at least ${schema.minLength} characters` })
      if (schema.maxLength !== undefined && value.length > schema.maxLength) issues.push({ path: at, message: `must be at most ${schema.maxLength} characters` })
      return issues
    }
    case "number":
    case "integer": {
      if (typeof value !== "number" || Number.isNaN(value)) {
        issues.push({ path: at, message: "must be a number" })
        return issues
      }
      if (schema.type === "integer" && !Number.isInteger(value)) issues.push({ path: at, message: "must be an integer" })
      if (schema.minimum !== undefined && value < schema.minimum) issues.push({ path: at, message: `must be >= ${schema.minimum}` })
      if (schema.maximum !== undefined && value > schema.maximum) issues.push({ path: at, message: `must be <= ${schema.maximum}` })
      return issues
    }
    case "boolean":
      if (typeof value !== "boolean") issues.push({ path: at, message: "must be a boolean" })
      return issues
    case "null":
      if (value !== null) issues.push({ path: at, message: "must be null" })
      return issues
    default:
      return issues
  }
}

export function assertValid(schema: JsonSchema, value: unknown): void {
  const issues = validate(schema, value)
  if (issues.length > 0) {
    const error = new Error(`invalid arguments: ${issues.map((issue) => `${issue.path} ${issue.message}`).join("; ")}`)
    error.name = "InvalidParams"
    throw error
  }
}
