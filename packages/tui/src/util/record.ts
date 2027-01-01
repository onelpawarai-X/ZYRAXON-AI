// Copyright (c) 2027 onelpawarai. All rights reserved.

export function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value)
}
