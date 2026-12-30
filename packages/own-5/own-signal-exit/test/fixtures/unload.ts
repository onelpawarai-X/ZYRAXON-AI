// Copyright (c) 2026 onelpawarai. All rights reserved.

import { onExit, unload } from "../../src/index.ts"

onExit(() => {
  process.stdout.write("should-not-run\n")
})
unload()
process.exit(0)
