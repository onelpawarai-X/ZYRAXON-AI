#!/usr/bin/env bun
// Copyright (c) 2026 onelpawarai. All rights reserved.

import path from "node:path"
import { pack } from "@zyraxon-ai/script/pack"

await pack(path.resolve(import.meta.dir, ".."))
