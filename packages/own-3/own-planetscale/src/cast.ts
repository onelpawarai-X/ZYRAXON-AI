// Copyright (c) 2026 onelpawarai. All rights reserved.

export type PlanetScaleType =
  | "INT8"
  | "INT16"
  | "INT24"
  | "INT32"
  | "INT64"
  | "UINT8"
  | "UINT16"
  | "UINT24"
  | "UINT32"
  | "UINT64"
  | "FLOAT32"
  | "FLOAT64"
  | "DECIMAL"
  | "DATE"
  | "DATETIME"
  | "TIMESTAMP"
  | "TIME"
  | "YEAR"
  | "JSON"
  | "BIT"
  | "BLOB"
  | "BINARY"
  | "VARBINARY"
  | "TEXT"
  | "VARCHAR"
  | "CHAR"
  | "GEOMETRY"
  | (string & {})

const INTEGER_TYPES = new Set([
  "INT8",
  "INT16",
  "INT24",
  "INT32",
  "UINT8",
  "UINT16",
  "UINT24",
  "UINT32",
])

const BIG_INTEGER_TYPES = new Set(["INT64", "UINT64"])
const FLOAT_TYPES = new Set(["FLOAT32", "FLOAT64"])
const BINARY_TYPES = new Set(["BLOB", "BINARY", "VARBINARY", "GEOMETRY"])

export interface CastOptions {
  /** Return INT64/UINT64/DECIMAL as strings to avoid precision loss. */
  bigIntAsString?: boolean
  /** Parse JSON columns. Defaults to true. */
  parseJson?: boolean
  /** Return DATETIME/TIMESTAMP as Date objects. Defaults to true. */
  datesAsDate?: boolean
}

/** Converts one wire value for the declared column type. */
export function cast(type: PlanetScaleType, value: unknown, options: CastOptions = {}): unknown {
  if (value === null || value === undefined) return null
  const name = type.toUpperCase()
  if (INTEGER_TYPES.has(name)) return typeof value === "number" ? value : Number(value)
  if (BIG_INTEGER_TYPES.has(name)) {
    if (options.bigIntAsString) return String(value)
    const big = BigInt(String(value))
    return big <= BigInt(Number.MAX_SAFE_INTEGER) && big >= BigInt(Number.MIN_SAFE_INTEGER) ? Number(big) : big
  }
  if (FLOAT_TYPES.has(name)) return Number(value)
  if (name === "DECIMAL") return options.bigIntAsString ? String(value) : Number(value)
  if (name === "YEAR") return Number(value)
  if (name === "JSON") {
    if (options.parseJson === false) return value
    if (typeof value !== "string") return value
    try {
      return JSON.parse(value)
    } catch {
      return value
    }
  }
  if (name === "BIT") return typeof value === "string" ? Number.parseInt(value, 2) : value
  if (BINARY_TYPES.has(name)) return decodeBase64(String(value))
  if (name === "DATE" || name === "TIME") return String(value)
  if (name === "DATETIME" || name === "TIMESTAMP") {
    if (options.datesAsDate === false) return String(value)
    const text = String(value)
    const iso = text.includes("T") ? text : text.replace(" ", "T")
    const date = new Date(iso.endsWith("Z") || /[+-]\d\d:\d\d$/.test(iso) ? iso : `${iso}Z`)
    return Number.isNaN(date.getTime()) ? text : date
  }
  return value
}

export function decodeBase64(value: string): Uint8Array {
  if (typeof Buffer !== "undefined") return new Uint8Array(Buffer.from(value, "base64"))
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

export function encodeBase64(value: Uint8Array): string {
  if (typeof Buffer !== "undefined") return Buffer.from(value).toString("base64")
  let binary = ""
  for (const byte of value) binary += String.fromCharCode(byte)
  return btoa(binary)
}

export interface WireParam {
  type: string
  value: string | null
}

/** Encodes a bound parameter in the PlanetScale JSON protocol shape. */
export function encodeParam(value: unknown): WireParam {
  if (value === null || value === undefined) return { type: "NULL", value: null }
  if (typeof value === "boolean") return { type: "INT8", value: value ? "1" : "0" }
  if (typeof value === "bigint") return { type: "INT64", value: value.toString() }
  if (typeof value === "number") return { type: Number.isInteger(value) ? "INT64" : "FLOAT64", value: String(value) }
  if (value instanceof Date) return { type: "DATETIME", value: value.toISOString().slice(0, 19).replace("T", " ") }
  if (value instanceof Uint8Array) return { type: "VARBINARY", value: encodeBase64(value) }
  if (typeof value === "object") return { type: "JSON", value: JSON.stringify(value) }
  return { type: "VARCHAR", value: String(value) }
}

export interface FieldDescription {
  name: string
  type: PlanetScaleType
  flags?: string
}

export interface RawResult {
  fields?: FieldDescription[]
  rows?: unknown[][]
  insertId?: string | null
  rowsAffected?: number
  size?: number
  time?: number
  session?: string | null
}

/** Maps a raw result into typed row objects. */
export function castRows<T = Record<string, unknown>>(result: RawResult, options: CastOptions = {}): T[] {
  const fields = result.fields ?? []
  const rows = result.rows ?? []
  return rows.map((row) => {
    const object: Record<string, unknown> = {}
    fields.forEach((field, index) => {
      object[field.name] = cast(field.type, row[index], options)
    })
    return object as T
  })
}

/** Maps a raw result into typed row arrays. */
export function castRowArrays(result: RawResult, options: CastOptions = {}): unknown[][] {
  const fields = result.fields ?? []
  return (result.rows ?? []).map((row) => row.map((value, index) => cast(fields[index]?.type ?? "VARCHAR", value, options)))
}
