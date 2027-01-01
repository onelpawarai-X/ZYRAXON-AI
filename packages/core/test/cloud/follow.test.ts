// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import * as CloudClient from "../../src/cloud/client"
import { followTurn, waitOpen, type Inbox } from "../../src/cloud/follow"
import type { CloudEvent } from "../../src/cloud/events"

/** A stand-in agent host: a settled log, and a socket that streams tokens. */
const log: Record<string, unknown>[] = [
  { id: "old-1", kind: "ActionEvent", timestamp: "2026-01-01T00:00:01Z", tool_name: "finish", tool_call: { id: "c0", name: "finish", arguments: "{}" } },
  { id: "old-2", kind: "ConversationStateUpdateEvent", timestamp: "2026-01-01T00:00:02Z", key: "execution_status", value: "finished" },
]
let sockets: Array<{ send(data: string): void; close(): void }> = []
let headersSeen: Record<string, string> = {}
let server: ReturnType<typeof Bun.serve>

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    fetch(request, srv) {
      const url = new URL(request.url)
      if (url.pathname.startsWith("/sockets/events/")) {
        headersSeen = {
          key: request.headers.get("x-session-api-key") ?? "",
          auth: request.headers.get("authorization") ?? "",
        }
        return srv.upgrade(request, { data: undefined }) ? undefined : new Response("no", { status: 400 })
      }
      if (url.pathname.endsWith("/events/search")) {
        const desc = url.searchParams.get("sort_order") === "TIMESTAMP_DESC"
        const gte = url.searchParams.get("timestamp__gte") ?? ""
        let rows = log.filter((row) => !gte || String(row.timestamp) >= gte)
        if (desc) rows = [...rows].reverse()
        return Response.json({ items: rows })
      }
      return new Response("not found", { status: 404 })
    },
    websocket: {
      open(ws) {
        sockets.push(ws as never)
      },
      message() {},
    },
  })
})
afterAll(() => server.stop(true))

const conversation = () => ({
  id: "conv1",
  title: "t",
  agentBase: `http://localhost:${server.port}`,
  sessionKey: "sess-key",
  llmModel: "m",
  sandboxId: "s",
})

async function collect(iter: AsyncGenerator<CloudEvent>, until: (event: CloudEvent) => boolean) {
  const out: CloudEvent[] = []
  for await (const event of iter) {
    out.push(event)
    if (until(event)) break
  }
  return out
}

describe("cloud follow", () => {
  test("baseline is the newest timestamp and its ids", async () => {
    const base = await CloudClient.baseline("k", conversation())
    expect(base.at).toBe("2026-01-01T00:00:02Z")
    expect(base.ids.has("old-1")).toBe(true)
  })

  test("the previous turn's finish and idle status do not end the next turn", async () => {
    sockets = []
    const c = conversation()
    const base = await CloudClient.baseline("k", c)
    const inbox: Inbox = { events: [], socketUp: false }
    const socket = CloudClient.openSocket("k", c, {
      onOpen: () => (inbox.socketUp = true),
      onEvent: (event) => {
        inbox.events.push(event)
        inbox.wake?.()
      },
      onClose: () => (inbox.socketUp = false),
    })
    expect(socket).toBeDefined()
    await waitOpen(inbox, 2000)
    expect(inbox.socketUp).toBe(true)
    expect(headersSeen.key).toBe("sess-key")
    expect(headersSeen.auth).toBe("Bearer k")

    const run = collect(followTurn("k", c, { value: false }, base, inbox, Date.now()), (event) => event.kind === "status")
    // Tokens arrive on the socket one at a time, before anything is in the log.
    for (const word of ["Hel", "lo ", "there"])
      sockets[0]!.send(JSON.stringify({ id: `d-${word}`, kind: "StreamingDeltaEvent", timestamp: "2026-01-01T00:01:00Z", content: word }))
    await Bun.sleep(60)
    sockets[0]!.send(JSON.stringify({ id: "s-run", kind: "ConversationStateUpdateEvent", timestamp: "2026-01-01T00:01:01Z", key: "execution_status", value: "running" }))
    sockets[0]!.send(JSON.stringify({ id: "s-done", kind: "ConversationStateUpdateEvent", timestamp: "2026-01-01T00:01:02Z", key: "execution_status", value: "finished" }))
    const events = await run
    socket?.close()
    const text = events.filter((event) => event.kind === "delta").map((event) => (event.kind === "delta" ? event.text : "")).join("")
    expect(text).toBe("Hello there")
    // Nothing from before the send was replayed.
    expect(events.some((event) => event.id.startsWith("old-"))).toBe(false)
    expect(events.at(-1)?.kind).toBe("status")
  })

  test("an idle status before any activity does not settle the turn", async () => {
    const c = conversation()
    const base = await CloudClient.baseline("k", c)
    const inbox: Inbox = { events: [], socketUp: true }
    const iter = followTurn("k", c, { value: false }, base, inbox, Date.now())
    inbox.events.push({ kind: "status", id: "early-idle", value: "idle", at: "2026-01-01T00:02:00Z" })
    const pending = iter.next()
    let settled = false
    void pending.then(() => (settled = true))
    await Bun.sleep(50)
    // The idle status itself is yielded, but the generator must still be running.
    const first = await pending
    expect(first.value?.kind).toBe("status")
    const next = iter.next()
    let ended = false
    void next.then((r) => (ended = r.done === true))
    await Bun.sleep(300)
    expect(ended).toBe(false)
    inbox.events.push({ kind: "delta", id: "d1", text: "hi", reasoning: "", at: "2026-01-01T00:02:01Z" })
    inbox.wake?.()
    await next
    inbox.events.push({ kind: "status", id: "end", value: "finished", at: "2026-01-01T00:02:02Z" })
    inbox.wake?.()
    const last = await iter.next()
    expect(last.value?.kind).toBe("status")
    expect((await iter.next()).done).toBe(true)
    expect(settled).toBe(true)
  })
})
