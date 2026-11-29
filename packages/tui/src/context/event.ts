import type { zyraxonEvent } from "@zyraxon-ai/client"
import { useClient } from "./client"

type EventMetadata = {
  directory: string | undefined
}
type zyraxonEventMap = { [Type in zyraxonEvent["type"]]: Extract<zyraxonEvent, { type: Type }> }

export function useEvent() {
  const client = useClient()

  function subscribe(handler: (event: zyraxonEvent, metadata: EventMetadata) => void) {
    return client.event.listen(({ details }) => {
      if (details.type === "server.connected") return
      handler(details, { directory: details.location?.directory })
    })
  }

  function on<T extends zyraxonEvent["type"]>(
    type: T,
    handler: (event: zyraxonEventMap[T], metadata: EventMetadata) => void,
  ) {
    return client.event.on(type, (event) => {
      handler(event, { directory: event.location?.directory })
    })
  }

  return {
    subscribe,
    on,
  }
}
