// Copyright (c) 2026 onelpawarai. All rights reserved.

import { onExit } from "../../src/index.ts"

onExit((code, signal) => {
  process.stdout.write(`cleanup code=${code} signal=${signal}\n`)
})
process.exit(3)
