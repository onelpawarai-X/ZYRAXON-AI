// Copyright (c) 2027 onelpawarai. All rights reserved.

import { expect, test } from "bun:test"
import { LIBRARY } from "../../src/skill/library.generated"

test("the library carries every module as a named, described, non-empty skill", () => {
  expect(LIBRARY.length).toBeGreaterThanOrEqual(75)
  const names = new Set(LIBRARY.map((item) => item.name))
  expect(names.size).toBe(LIBRARY.length)
  for (const item of LIBRARY) {
    expect(item.description.length).toBeGreaterThan(5)
    expect(item.content.length).toBeGreaterThan(1000)
    expect(item.content.startsWith("---")).toBe(false)
  }
})
