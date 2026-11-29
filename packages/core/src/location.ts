// ZYRAXON location resolution - sovereign project binding
// Copyright (c) 2026 onelpawarai. All rights reserved.

import { Context, Effect, Layer } from "effect"
import { Info, Ref, response } from "@zyraxon-ai/schema/location"
import { Project } from "./project"
import { LayerNode } from "./effect/layer-node"
import { makeLocationNode, tags } from "./effect/app-node"
import { FSUtil } from "./fs-util"

export * as Location from "./location"

export { Info, Ref, response }

export interface Interface extends Info {
  readonly vcs?: Project.Vcs
}

export class Service extends Context.Service<Service, Interface>()("@zyraxon-ai/Location") {}

export const node = LayerNode.unbound(Service, tags.values.location)

function resolveProject(ref: Ref) {
  return Layer.effect(
    Service,
    Effect.gen(function* () {
      const fs = yield* FSUtil.Service
      const project = yield* Project.Service
      const isLocal = ref.workspaceID === undefined
      const shouldPersist = ref.workspaceID !== undefined || (isLocal && (yield* fs.isDir(ref.directory)))
      const resolved = yield* project.resolve(ref.directory, { persist: shouldPersist, local: isLocal })
      return Service.of({
        directory: ref.directory,
        workspaceID: ref.workspaceID,
        project: { id: resolved.id, directory: resolved.directory, canonical: resolved.canonical },
        vcs: resolved.vcs,
      })
    }),
  )
}

export const dependencies = [FSUtil.node, Project.node] as const

export const boundNode = (ref: Ref) =>
  makeLocationNode({
    service: Service,
    layer: resolveProject(ref),
    deps: dependencies,
  })