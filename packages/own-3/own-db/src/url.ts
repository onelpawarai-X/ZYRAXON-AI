// Copyright (c) 2026 onelpawarai. All rights reserved.

import { DbError } from "./errors.ts"

export type DriverScheme = "sqlite" | "sqljs" | "duckdb" | "postgres" | "postgresql" | "mysql" | "mysql2" | "planetscale" | "redis" | "rediss" | "upstash"

export interface DatabaseUrl {
  /** Original URL, credentials redacted. */
  url: string
  scheme: string
  driver: "sqlite" | "duckdb" | "postgres" | "mysql" | "planetscale" | "redis" | "upstash"
  host?: string
  port?: number
  user?: string
  password?: string
  database?: string
  /** Filesystem path or `:memory:` for embedded engines. */
  path?: string
  ssl: boolean | { ca?: string; rejectUnauthorized?: boolean }
  params: Record<string, string>
  isMemory: boolean
  /** `redis://` over TLS or `https://` Upstash endpoints. */
  tls: boolean
}

const DEFAULT_PORTS: Record<string, number> = {
  postgres: 5432,
  postgresql: 5432,
  mysql: 3306,
  mysql2: 3306,
  redis: 6379,
  rediss: 6380,
}

export function parseDatabaseUrl(input: string): DatabaseUrl {
  const raw = input.trim()
  if (raw.length === 0) throw new DbError({ code: "DB_URL_INVALID", category: "internal", message: "empty database URL" })

  // `file:`, `sqlite:` and bare paths are all SQLite; `:memory:` is explicit.
  if (raw === ":memory:" || raw === "sqlite::memory:" || raw === "sqljs::memory:") {
    return { url: raw, scheme: "sqlite", driver: "sqlite", path: ":memory:", ssl: false, params: {}, isMemory: true, tls: false }
  }
  if (/^(?:file|sqlite|sqljs):/.test(raw)) {
    const scheme = raw.slice(0, raw.indexOf(":"))
    const rest = raw.slice(scheme.length + 1)
    const [pathPart, query = ""] = splitOnce(rest, "?")
    const path = pathPart === "" || pathPart === "//:memory:" ? ":memory:" : decodeURIComponent(pathPart.replace(/^\/\//, ""))
    const params = parseParams(query)
    return {
      url: redact(raw),
      scheme,
      driver: "sqlite",
      path,
      database: path === ":memory:" ? undefined : path,
      ssl: false,
      params,
      isMemory: path === ":memory:",
      tls: false,
    }
  }
  if (/^duckdb:/.test(raw)) {
    const rest = raw.slice("duckdb:".length)
    const [pathPart, query = ""] = splitOnce(rest, "?")
    const path = pathPart === "" || pathPart === ":memory:" ? ":memory:" : decodeURIComponent(pathPart.replace(/^\/\//, ""))
    return {
      url: redact(raw),
      scheme: "duckdb",
      driver: "duckdb",
      path,
      database: path === ":memory:" ? undefined : path,
      ssl: false,
      params: parseParams(query),
      isMemory: path === ":memory:",
      tls: false,
    }
  }
  if (/^upstash:/.test(raw)) {
    const rest = raw.slice("upstash:".length).replace(/^\/\//, "")
    const [hostPart, query = ""] = splitOnce(rest, "?")
    const [credentials, host] = splitOnce(hostPart, "@")
    const [user, password] = credentials.includes(":") ? splitOnce(credentials, ":") : ["default", credentials]
    return {
      url: redact(raw),
      scheme: "upstash",
      driver: "upstash",
      host: host || hostPart,
      user: user ? decodeURIComponent(user) : undefined,
      password: password ? decodeURIComponent(password) : undefined,
      ssl: true,
      params: parseParams(query),
      isMemory: false,
      tls: true,
    }
  }

  const match = /^([a-z0-9+.-]+):\/\/(?:([^@/?#]*)@)?([^/?#:]*)(?::(\d+))?(\/[^?#]*)?(?:\?([^#]*))?/.exec(raw)
  if (!match) {
    throw new DbError({ code: "DB_URL_INVALID", category: "internal", message: `cannot parse database URL: ${redact(raw)}` })
  }
  const scheme = match[1]!.toLowerCase()
  const credentials = match[2] ?? ""
  const host = match[3] || undefined
  const port = match[4] ? Number(match[4]) : DEFAULT_PORTS[scheme]
  const pathname = match[5] ? decodeURIComponent(match[5].replace(/^\//, "")) : undefined
  const params = parseParams(match[6] ?? "")
  const [user, password] = credentials.includes(":") ? splitOnce(credentials, ":") : [credentials, ""]

  const driver = normalizeDriver(scheme)
  const sslParam = params.ssl ?? params.sslmode
  const ssl =
    scheme === "rediss"
      ? true
      : sslParam === "true" || sslParam === "require" || sslParam === "verify-full" || sslParam === "1"
        ? sslParam === "require"
          ? { rejectUnauthorized: false }
          : true
        : false

  return {
    url: redact(raw),
    scheme,
    driver,
    host,
    port,
    user: user ? decodeURIComponent(user) : undefined,
    password: password ? decodeURIComponent(password) : undefined,
    database: pathname && pathname.length > 0 ? pathname : undefined,
    ssl,
    params,
    isMemory: false,
    tls: scheme === "rediss" || (driver === "planetscale" && Boolean(ssl)),
  }
}

function normalizeDriver(scheme: string): DatabaseUrl["driver"] {
  switch (scheme) {
    case "postgres":
    case "postgresql":
      return "postgres"
    case "mysql":
    case "mysql2":
      return "mysql"
    case "planetscale":
      return "planetscale"
    case "redis":
    case "rediss":
      return "redis"
    case "upstash":
      return "upstash"
    case "sqlite":
    case "sqljs":
    case "file":
      return "sqlite"
    case "duckdb":
      return "duckdb"
    default:
      throw new DbError({
        code: "DB_URL_UNSUPPORTED",
        category: "unsupported",
        message: `unsupported database scheme "${scheme}"`,
      })
  }
}

function parseParams(query: string): Record<string, string> {
  const params: Record<string, string> = {}
  if (!query) return params
  for (const pair of query.split("&")) {
    if (!pair) continue
    const [key, value = ""] = splitOnce(pair, "=")
    params[decodeURIComponent(key)] = decodeURIComponent(value)
  }
  return params
}

function splitOnce(value: string, separator: string): [string, string] {
  const index = value.indexOf(separator)
  if (index === -1) return [value, ""]
  return [value.slice(0, index), value.slice(index + separator.length)]
}

/** Removes the password so URLs can be logged safely. */
export function redact(url: string): string {
  return url.replace(/^([a-z0-9+.-]+:\/\/)([^@/?#]*)@/i, (_match, scheme: string, credentials: string) => {
    const [user] = credentials.split(":")
    return `${scheme}${user}:***@`
  })
}
