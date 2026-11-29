export * as CodeModeApi from "./api.js"

import { makeGlobalNode } from "@zyraxon-ai/util/effect/app-node"
import { Context, Effect, Layer } from "effect"

export interface Interface {
  readonly fetch: (request: Request) => Effect.Effect<Response, Error>
}

/** Sends a Code Mode `zyraxon://` request to this process's zyraxon API. The server provides the real one. */
export class Service extends Context.Service<Service, Interface>()("@zyraxon-ai/CodeModeApi") {}

const failing = (message: string): Interface => ({ fetch: () => Effect.fail(new Error(message)) })

export const unavailable = failing("zyraxon:// URLs are unavailable in this environment.")

export const disabled = failing(
  'zyraxon:// URLs are off. In a local or dev build, enable them with zyraxon_FLAGS=zyraxon_api or "experimental": { "zyraxon_api": true }.',
)

export const node = makeGlobalNode({
  service: Service,
  layer: Layer.succeed(Service, unavailable),
  deps: [],
})

/**
 * The API path and query an `zyraxon:///api/...` URL names, with `/api/session/current` naming the calling session.
 * Only that form is accepted: no host (which keeps `zyraxon://<host>/` free for reaching another server later) and
 * nothing outside `/api/`.
 */
export function path(raw: string, sessionID: string) {
  const parsed = URL.parse(raw)
  if (!parsed || !raw.startsWith("zyraxon:///") || !parsed.pathname.startsWith("/api/"))
    return Effect.fail(
      new TypeError(`Invalid zyraxon URI "${raw}": use zyraxon:///api/..., for example "zyraxon:///api/session".`),
    )
  const pathname = parsed.pathname.replace(/^\/api\/session\/current(?=\/|$)/, `/api/session/${sessionID}`)
  return Effect.succeed(`${pathname}${parsed.search}`)
}
