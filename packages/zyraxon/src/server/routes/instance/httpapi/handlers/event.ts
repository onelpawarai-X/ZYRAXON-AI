// Copyright (c) 2026 onelpawarai. All rights reserved.

import { EventV2Bridge } from "@/event-v2-bridge"
import { InstanceState } from "@/effect/instance-state"
import { GlobalBus } from "@/bus/global"
import { EventV2 } from "@zyraxon-ai/core/event"
import { Effect, Queue } from "effect"
import * as Stream from "effect/Stream"
import { HttpServerRequest, HttpServerResponse } from "effect/unstable/http"
import { HttpApiBuilder } from "effect/unstable/httpapi"
import * as Sse from "effect/unstable/encoding/Sse"
import { EventApi } from "../groups/event"

function eventData(data: unknown): Sse.Event {
  return {
    _tag: "Event",
    event: "message",
    id: undefined,
    data: JSON.stringify(data),
  }
}

function eventID() {
  return EventV2.ID.create()
}

function eventStream(events: EventV2.Interface) {
  return Effect.gen(function* () {
    const instance = yield* InstanceState.context
    const workspaceID = yield* InstanceState.workspaceID
    // Listener registration is eager, so events published after this point cannot
    // be lost while the HTTP body fiber is starting or emitting server.connected.
    const queue = yield* Queue.unbounded<EventV2.Payload>()
    const unsubscribe = yield* events.listen((event) => Effect.sync(() => Queue.offerUnsafe(queue, event)))
    yield* Effect.addFinalizer(() => unsubscribe)
    // No directory filter: this stream feeds the app's single connection, which
    // routes every event to its own directory store. Filtering by the
    // connection's instance directory silently dropped every event whenever the
    // server ran with a different cwd than the session's project (packaged
    // desktop), leaving the UI stuck on "thinking" with a dead Stop button.
    const stream = Stream.fromQueue(queue).pipe(
      Stream.filter((event) => event.location?.workspaceID === undefined || event.location.workspaceID === workspaceID),
      Stream.map((event) => ({ id: event.id, type: event.type, properties: event.data })),
    )
    const disposed = Stream.callback<{ id: string; type: string; properties: unknown }>((queue) => {
      const listener = (event: {
        directory?: string
        payload: { id?: string; type?: string; properties?: unknown }
      }) => {
        if (event.directory !== instance.directory || event.payload.type !== "server.instance.disposed") return
        Queue.offerUnsafe(queue, {
          id: event.payload.id ?? eventID(),
          type: "server.instance.disposed",
          properties: event.payload.properties ?? {},
        })
      }
      return Effect.acquireRelease(
        Effect.sync(() => GlobalBus.on("event", listener)),
        () => Effect.sync(() => GlobalBus.off("event", listener)),
      )
    })
    const output = stream.pipe(
      Stream.merge(disposed, { haltStrategy: "left" }),
      Stream.takeUntil((event) => event.type === "server.instance.disposed"),
    )
    const heartbeat = Stream.tick("10 seconds").pipe(
      Stream.drop(1),
      Stream.map(() => ({ id: eventID(), type: "server.heartbeat", properties: {} })),
    )
    return {
      directory: instance.directory,
      stream: Stream.make({ id: eventID(), type: "server.connected", properties: {} }).pipe(
        Stream.concat(output.pipe(Stream.merge(heartbeat, { haltStrategy: "left" }))),
      ),
    }
  })
}

function eventResponse(events: EventV2.Interface) {
  return Effect.gen(function* () {
    const { stream } = yield* eventStream(events)
    yield* Effect.logInfo("event connected")
    return HttpServerResponse.stream(
      stream.pipe(
        Stream.map(eventData),
        Stream.pipeThroughChannel(Sse.encode()),
        Stream.encodeText,
        Stream.ensuring(Effect.logInfo("event disconnected")),
      ),
      {
        contentType: "text/event-stream",
        headers: {
          "Cache-Control": "no-cache, no-transform",
          "X-Accel-Buffering": "no",
          "X-Content-Type-Options": "nosniff",
        },
      },
    )
  })
}

export const eventHandlers = HttpApiBuilder.group(EventApi, "event", (handlers) =>
  Effect.gen(function* () {
    const events = yield* EventV2Bridge.Service
    return handlers
      .handleRaw(
        "subscribe",
        Effect.fn("EventHttpApi.subscribe")(function* () {
          return yield* eventResponse(events)
        }),
      )
      .handleRaw(
        "connect",
        Effect.fn("EventHttpApi.connect")(function* (ctx: { request: HttpServerRequest.HttpServerRequest }) {
          const { directory, stream } = yield* eventStream(events)
          const socket = yield* Effect.orDie(ctx.request.upgrade)
          const write = yield* socket.writer
          yield* Effect.race(
            stream.pipe(
              Stream.runForEach((event) => write(JSON.stringify({ directory, payload: event }))),
              Effect.catch(() => Effect.void),
            ),
            socket.runRaw(() => Effect.void),
          ).pipe(
            Effect.catchReason("SocketError", "SocketCloseError", () => Effect.void),
            Effect.orDie,
          )
          return HttpServerResponse.empty()
        }),
      )
  }),
)
