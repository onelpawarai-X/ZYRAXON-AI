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

interface RoutedEvent {
  directory: string
  id: string
  type: string
  properties: unknown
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
    // No directory filter, and every event carries its own directory: this stream
    // feeds the app's single connection, which routes each event into that
    // directory's store. Filtering by the connection's instance directory — or
    // labelling every event with it — silently misrouted every event whenever the
    // server ran with a different cwd than the session's project (packaged
    // desktop), leaving the UI frozen and the Stop button dead.
    const stream = Stream.fromQueue(queue).pipe(
      Stream.filter((event) => event.location?.workspaceID === undefined || event.location.workspaceID === workspaceID),
      Stream.map(
        (event): RoutedEvent => ({
          directory: event.location?.directory ?? instance.directory,
          id: event.id,
          type: event.type,
          properties: event.data,
        }),
      ),
    )
    const disposed = Stream.callback<RoutedEvent>((queue) => {
      const listener = (event: {
        directory?: string
        payload: { id?: string; type?: string; properties?: unknown }
      }) => {
        // A disposed instance is reported to every subscriber: the app keeps one
        // connection per server, and any instance going away invalidates caches.
        if (event.payload.type !== "server.instance.disposed") return
        Queue.offerUnsafe(queue, {
          directory: event.directory ?? instance.directory,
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
      Stream.map(
        (): RoutedEvent => ({
          directory: instance.directory,
          id: eventID(),
          type: "server.heartbeat",
          properties: {},
        }),
      ),
    )
    return {
      directory: instance.directory,
      stream: Stream.make({
        directory: instance.directory,
        id: eventID(),
        type: "server.connected",
        properties: {},
      } satisfies RoutedEvent).pipe(Stream.concat(output.pipe(Stream.merge(heartbeat, { haltStrategy: "left" })))),
    }
  })
}

function eventResponse(events: EventV2.Interface) {
  return Effect.gen(function* () {
    const { stream } = yield* eventStream(events)
    yield* Effect.logInfo("event connected")
    return HttpServerResponse.stream(
      stream.pipe(
        Stream.map((event) =>
          eventData({
            directory: event.directory,
            payload: { id: event.id, type: event.type, properties: event.properties },
          }),
        ),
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
          const { stream } = yield* eventStream(events)
          const socket = yield* Effect.orDie(ctx.request.upgrade)
          const write = yield* socket.writer
          yield* Effect.race(
            stream.pipe(
              Stream.runForEach((event) =>
                write(
                  JSON.stringify({
                    directory: event.directory,
                    payload: { id: event.id, type: event.type, properties: event.properties },
                  }),
                ),
              ),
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
