// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Minimal npmrc/ini parser and serialiser: `key = value`, `key[] = value`,
 * quoted values, comments and environment-variable interpolation.
 */

export type IniValue = string | string[]

export function interpolateEnv(value: string, env: NodeJS.ProcessEnv): string {
  return value.replace(/\$\{([^}]+)\}/g, (match, name: string) => env[name] ?? match)
}

export function parseIni(content: string, env: NodeJS.ProcessEnv = process.env): Record<string, IniValue> {
  const result: Record<string, IniValue> = {}
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith(";") || line.startsWith("#")) continue
    const separator = line.indexOf("=")
    if (separator === -1) continue

    let key = line.slice(0, separator).trim()
    let value = line.slice(separator + 1).trim()
    const isArray = key.endsWith("[]")
    if (isArray) key = key.slice(0, -2)

    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1)
    }
    value = interpolateEnv(value, env)

    if (isArray) {
      const existing = result[key]
      const list = Array.isArray(existing) ? existing : existing === undefined ? [] : [existing]
      list.push(value)
      result[key] = list
    } else {
      result[key] = value
    }
  }
  return result
}

function needsQuotes(value: string): boolean {
  return /[\s#;=]/.test(value) || value === ""
}

export function stringifyIni(data: Record<string, unknown>): string {
  const lines: string[] = []
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined || value === null) continue
    if (Array.isArray(value)) {
      for (const entry of value) lines.push(`${key}[]=${formatValue(String(entry))}`)
      continue
    }
    if (typeof value === "object") continue
    lines.push(`${key}=${formatValue(String(value))}`)
  }
  return lines.length ? `${lines.join("\n")}\n` : ""
}

function formatValue(value: string): string {
  return needsQuotes(value) ? JSON.stringify(value) : value
}
