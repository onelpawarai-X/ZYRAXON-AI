// Copyright (c) 2026 onelpawarai. All rights reserved.

import { Schema } from "effect"
import * as path from "path"
import { Effect } from "effect"
import * as Tool from "./tool"
import { LSP } from "@/lsp/lsp"
import type { Diagnostic } from "@/lsp/client"
import { createTwoFilesPatch } from "diff"
import DESCRIPTION from "./write.txt"
import { EventV2Bridge } from "@/event-v2-bridge"
import { FileSystem } from "@zyraxon-ai/core/filesystem"
import { Watcher } from "@zyraxon-ai/core/filesystem/watcher"
import { Format } from "../format"
import { FSUtil } from "@zyraxon-ai/core/fs-util"
import { InstanceState } from "@/effect/instance-state"
import { trimDiff } from "./edit"
import { assertExternalDirectoryEffect } from "./external-directory"
import * as Bom from "@/util/bom"
import { omniBeforeFileEdit } from "@/omni/lifecycle"

const MAX_PROJECT_DIAGNOSTICS_FILES = 5

export const Parameters = Schema.Struct({
  content: Schema.String.annotate({ description: "The content to write to the file" }),
  filePath: Schema.String.annotate({
    description: "The absolute path to the file to write (must be absolute, not relative)",
  }),
})

export const WriteTool = Tool.define(
  "write",
  Effect.gen(function* () {
    const lsp = yield* LSP.Service
    const fs = yield* FSUtil.Service
    const events = yield* EventV2Bridge.Service
    const format = yield* Format.Service

    return {
      description: DESCRIPTION,
      parameters: Parameters,
      execute: (params: { content: string; filePath: string }, ctx: Tool.Context) =>
        Effect.gen(function* () {
          const instance = yield* InstanceState.context
          const filepath = path.isAbsolute(params.filePath)
            ? params.filePath
            : path.join(instance.directory, params.filePath)
          yield* assertExternalDirectoryEffect(ctx, filepath)

          const exists = yield* fs.existsSafe(filepath)
          const source = exists ? yield* Bom.readFile(fs, filepath) : { bom: false, text: "" }
          const next = Bom.split(params.content)
          const desiredBom = source.bom || next.bom
          const contentOld = source.text
          const contentNew = next.text

          const diff = trimDiff(createTwoFilesPatch(filepath, filepath, contentOld, contentNew))
          yield* ctx.ask({
            permission: "edit",
            patterns: [path.relative(instance.worktree, filepath)],
            always: ["*"],
            metadata: {
              filepath,
              diff,
            },
          })

          // OMNI-KERNEL: processBeforeFileEdit — shadow clone dry-run validation
          // Bounded: a validation step that never answers must not hold the write open.
          const fileEditResult = yield* Effect.promise(() =>
            Promise.race([
              omniBeforeFileEdit(filepath, contentOld, contentNew),
              new Promise<Awaited<ReturnType<typeof omniBeforeFileEdit>>>((resolve) =>
                setTimeout(
                  () => resolve({ valid: true, errors: [], warnings: [], repairProposal: null, hookApplied: false }),
                  5_000,
                ),
              ),
            ]),
          )
          if (!fileEditResult.valid && fileEditResult.errors.length > 0) {
            const errorMsg = fileEditResult.errors.join("; ")
            return {
              title: path.relative(instance.worktree, filepath),
              metadata: { diagnostics: {}, filepath, exists },
              output: `OMNI-KERNEL: File edit validation failed: ${errorMsg}`,
            }
          }

          yield* fs.writeWithDirs(filepath, Bom.join(contentNew, desiredBom))
          // The file is already on disk; formatting is a courtesy and gets 15 seconds.
          const formatted = yield* format.file(filepath).pipe(Effect.timeout("15 seconds"), Effect.orElseSucceed(() => false))
          if (formatted) {
            yield* Bom.syncFile(fs, filepath, desiredBom)
          }
          yield* events.publish(FileSystem.Event.Edited, { file: filepath })
          yield* events.publish(Watcher.Event.Updated, {
            file: filepath,
            event: exists ? "change" : "add",
          })

          let output = "Wrote file successfully."
          // Diagnostics are advice: a language server that stalls must not stall the write.
          yield* lsp.touchFile(filepath, "document").pipe(Effect.timeout("10 seconds"), Effect.ignore)
          const diagnostics = yield* lsp.diagnostics().pipe(
            Effect.timeout("5 seconds"),
            Effect.orElseSucceed((): Record<string, Diagnostic[]> => ({})),
          )
          const normalizedFilepath = FSUtil.normalizePath(filepath)
          let projectDiagnosticsCount = 0
          for (const [file, issues] of Object.entries(diagnostics)) {
            const current = file === normalizedFilepath
            if (!current && projectDiagnosticsCount >= MAX_PROJECT_DIAGNOSTICS_FILES) continue
            const block = LSP.Diagnostic.report(current ? filepath : file, issues)
            if (!block) continue
            if (current) {
              output += `\n\nLSP errors detected in this file, please fix:\n${block}`
              continue
            }
            projectDiagnosticsCount++
            output += `\n\nLSP errors detected in other files:\n${block}`
          }

          return {
            title: path.relative(instance.worktree, filepath),
            metadata: {
              diagnostics,
              filepath,
              exists: exists,
            },
            output,
          }
        }).pipe(Effect.orDie),
    }
  }),
)
