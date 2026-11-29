#!/usr/bin/env bun
import path from "node:path"
import { pack } from "@zyraxon-ai/script/pack"

await pack(path.resolve(import.meta.dir, ".."), { source: true })
