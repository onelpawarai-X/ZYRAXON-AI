// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test"
import { CdpClient, type CdpEvent } from "../src/index.ts"

interface FakeState {
  calls: Array<{ method: string; params: Record<string, unknown>; sessionId?: string }>
}

const state: FakeState = { calls: [] }

const server = Bun.serve({
  port: 0,
  fetch(request, srv) {
    if (srv.upgrade(request)) return undefined
    return new Response("no")
  },
  websocket: {
    message(ws, raw) {
      const message = JSON.parse(String(raw)) as { id: number; method: string; params: Record<string, unknown>; sessionId?: string }
      state.calls.push({ method: message.method, params: message.params, sessionId: message.sessionId })
      const reply = (result: unknown) => {
        ws.send(JSON.stringify({ id: message.id, result, sessionId: message.sessionId }))
      }
      switch (message.method) {
        case "Browser.getVersion":
          return reply({ protocolVersion: "1.3", product: "Chrome/999", revision: "1", userAgent: "fake", jsVersion: "1" })
        case "Target.attachToTarget":
          return reply({ sessionId: "SESSION-1" })
        case "Page.navigate":
          ws.send(JSON.stringify({ method: "Page.frameNavigated", params: { frame: { url: message.params.url } }, sessionId: message.sessionId }))
          return reply({ frameId: "F1" })
        case "Page.slow":
          return
        case "Page.boom":
          ws.send(JSON.stringify({ id: message.id, error: { code: -32000, message: "boom" } }))
          return
        default:
          ws.send(JSON.stringify({ id: message.id, error: { code: -32601, message: `unknown ${message.method}` } }))
          return
      }
    },
  },
})
afterAll(() => server.stop(true))

const endpoint = `ws://127.0.0.1:${server.port}/devtools/browser/fake`

describe("cdp client", () => {
  test("sends commands and resolves results", async () => {
    const cdp = await CdpClient.connect(endpoint)
    const version = await cdp.version()
    expect(version.product).toBe("Chrome/999")
    expect(state.calls.at(-1)?.method).toBe("Browser.getVersion")
    await cdp.close()
  })

  test("routes session events and tags commands with the session id", async () => {
    const cdp = await CdpClient.connect(endpoint)
    const session = await cdp.attachToTarget("TARGET-1")
    expect(session.sessionId).toBe("SESSION-1")
    const seen: CdpEvent[] = []
    cdp.onAny((event) => {
      if (event.method === "Page.frameNavigated") seen.push(event)
    })
    await session.send("Page.navigate", { url: "https://example.com/" })
    await Bun.sleep(20)
    expect(seen).toHaveLength(1)
    expect(seen[0]!.sessionId).toBe("SESSION-1")
    expect(state.calls.find((call) => call.method === "Page.navigate")?.sessionId).toBe("SESSION-1")
    await session.detach()
    await cdp.close()
  })

  test("propagates protocol errors with the CDP error code", async () => {
    const cdp = await CdpClient.connect(endpoint)
    await expect(cdp.send("Page.boom")).rejects.toMatchObject({ code: "protocol", details: { cdpCode: -32000 } })
    await cdp.close()
  })

  test("enforces per-call timeouts", async () => {
    const cdp = await CdpClient.connect(endpoint)
    const started = Date.now()
    await expect(cdp.send("Page.slow", {}, { timeoutMs: 120 })).rejects.toThrow(/timed out after 120ms/)
    expect(Date.now() - started).toBeGreaterThanOrEqual(110)
    expect(cdp.metrics.snapshot().counters["cdp.timeout{method=\"Page.slow\"}"]).toBe(1)
    await cdp.close()
  })

  test("rejects in-flight calls when the transport closes", async () => {
    const cdp = await CdpClient.connect(endpoint)
    const pending = cdp.send("Page.slow").catch((error: unknown) => error)
    await Bun.sleep(20)
    await cdp.close()
    expect(await pending).toMatchObject({ code: "closed" })
    await expect(cdp.send("Browser.getVersion")).rejects.toMatchObject({ code: "closed" })
  })

  test("records latency metrics per method", async () => {
    const cdp = await CdpClient.connect(endpoint)
    await cdp.version()
    const histogram = cdp.metrics.snapshot().histograms['cdp.command.ms{method="Browser.getVersion"}']
    expect(histogram?.count).toBe(1)
    expect(histogram!.p95).toBeGreaterThanOrEqual(0)
    await cdp.close()
  })
})
