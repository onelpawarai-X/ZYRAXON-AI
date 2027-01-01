// Copyright (c) 2027 onelpawarai. All rights reserved.

import { expect, test } from "bun:test"
import { run } from "../src"

test("exports the canonical application lifecycle", () => {
  expect(typeof run).toBe("function")
})
