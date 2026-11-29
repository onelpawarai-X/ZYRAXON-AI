// ZYRAXON storage path normalization - cross-platform path handling
// Copyright (c) 2026 onelpawarai. All rights reserved.

import nodePath from "path"
import { customType } from "drizzle-orm/sqlite-core"
import { AbsolutePath } from "../schema"

function normalizeStoragePath(input: string): string {
  if (process.platform !== "win32") return input
  return input.replaceAll("\\", "/")
}

function isWindowsStoragePath(input: string): boolean {
  return /^[A-Za-z]:\//.test(input) || input.startsWith("//")
}

function validateAbsolute(input: string): string {
  const result = normalizeStoragePath(input)
  if (!nodePath.posix.isAbsolute(result) && !(process.platform === "win32" && isWindowsStoragePath(result))) {
    throw new Error(`Path is not absolute: ${input}`)
  }
  return result
}

function toPlatformPath(input: string): string {
  if (process.platform !== "win32" || !isWindowsStoragePath(input)) return input
  return input.replaceAll("/", "\\")
}

export const absoluteColumn = customType<{
  data: AbsolutePath
  driverData: string
  driverOutput: string
}>({
  dataType() {
    return "text"
  },
  toDriver(input) {
    return validateAbsolute(input)
  },
  fromDriver(input) {
    return AbsolutePath.make(toPlatformPath(validateAbsolute(input)))
  },
})

export const directoryColumn = customType<{
  data: string
  driverData: string
  driverOutput: string
}>({
  dataType() {
    return "text"
  },
  toDriver(input) {
    return input ? validateAbsolute(input) : input
  },
  fromDriver(input) {
    return input ? toPlatformPath(validateAbsolute(input)) : input
  },
})

export const pathColumn = customType<{
  data: string
  driverData: string
  driverOutput: string
}>({
  dataType() {
    return "text"
  },
  toDriver(input) {
    return normalizeStoragePath(input)
  },
  fromDriver(input) {
    return normalizeStoragePath(input)
  },
})

export const absoluteArrayColumn = customType<{
  data: AbsolutePath[]
  driverData: string
  driverOutput: string
}>({
  dataType() {
    return "text"
  },
  toDriver(input) {
    return JSON.stringify(input.map(validateAbsolute))
  },
  fromDriver(input) {
    return (JSON.parse(input) as string[]).map((item) => AbsolutePath.make(toPlatformPath(validateAbsolute(item))))
  },
})