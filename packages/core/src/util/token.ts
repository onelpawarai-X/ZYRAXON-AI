// ZYRAXON token estimation utility
// Copyright (c) 2026 onelpawarai. All rights reserved.

export * as Token from "./token"

const CHARS_PER_TOKEN = 4

export namespace Token {
  export function estimate(text: string): number {
    if (!text) return 0
    return Math.max(0, Math.round(text.length / CHARS_PER_TOKEN))
  }

  export function estimateChars(tokenCount: number): number {
    return tokenCount * CHARS_PER_TOKEN
  }
}