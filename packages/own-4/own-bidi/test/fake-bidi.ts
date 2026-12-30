// Copyright (c) 2026 onelpawarai. All rights reserved.

export interface FakeBidiState {
  calls: Array<{ method: string; params: Record<string, unknown> }>
  subscribed: string[]
  continued: Array<Record<string, unknown>>
  provided: Array<Record<string, unknown>>
  failed: Array<Record<string, unknown>>
  actions: Array<Record<string, unknown>>
}

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex").toString("base64")

/**
 * Minimal but protocol-shaped BiDi server. It validates that our client sends
 * the exact method names, params and envelope shape a real driver expects.
 */
export function startFakeBidi() {
  const state: FakeBidiState = { calls: [], subscribed: [], continued: [], provided: [], failed: [], actions: [] }
  let contextCounter = 0
  const sockets = new Set<{ send(data: string): void }>()
  const broadcast = (payload: unknown) => {
    for (const socket of sockets) socket.send(JSON.stringify(payload))
  }

  const server = Bun.serve({
    port: 0,
    fetch(request, srv) {
      if (srv.upgrade(request)) return undefined
      return new Response("not a websocket", { status: 404 })
    },
    websocket: {
      open(ws) {
        sockets.add(ws)
      },
      close(ws) {
        sockets.delete(ws)
      },
      message(ws, raw) {
        const message = JSON.parse(String(raw)) as { id: number; method: string; params: Record<string, unknown> }
        state.calls.push({ method: message.method, params: message.params })
        const reply = (result: unknown) => {
          ws.send(JSON.stringify({ id: message.id, type: "success", result }))
        }
        const fail = (error: string, text: string) => {
          ws.send(JSON.stringify({ id: message.id, type: "error", error, message: text }))
        }
        switch (message.method) {
          case "session.new":
            return reply({ sessionId: "bidi-session-1", capabilities: { browserName: "firefox", browserVersion: "130.0" } })
          case "session.status":
            return reply({ ready: true, message: "ready" })
          case "session.subscribe":
            state.subscribed.push(...((message.params.events as string[]) ?? []))
            return reply({})
          case "session.unsubscribe":
            return reply({})
          case "session.end":
            return reply({})
          case "browsingContext.create":
            contextCounter += 1
            return reply({ context: `ctx-${contextCounter}` })
          case "browsingContext.navigate":
            broadcast({ method: "browsingContext.load", params: { context: message.params.context, url: message.params.url, navigation: "nav-1" } })
            return reply({ navigation: "nav-1", url: message.params.url })
          case "browsingContext.getTree":
            return reply({ contexts: [{ context: "ctx-1", url: "https://example.test/", children: [] }] })
          case "browsingContext.setViewport":
          case "browsingContext.activate":
          case "browsingContext.close":
          case "browsingContext.handleUserPrompt":
            return reply({})
          case "browsingContext.captureScreenshot":
            return reply({ data: PNG })
          case "browsingContext.locateNodes":
            return reply({ nodes: [{ sharedId: "node-1" }, { sharedId: "node-2" }] })
          case "script.evaluate": {
            const expression = String(message.params.expression)
            if (expression.includes("throw")) {
              return reply({ type: "exception", result: { type: "string", value: "boom" } })
            }
            if (expression === "document.title") return reply({ type: "success", result: { type: "string", value: "Fake Title" }, realm: "realm-1" })
            if (expression === "location.href") return reply({ type: "success", result: { type: "string", value: "https://example.test/page" } })
            if (expression === "big") return reply({ type: "success", result: { type: "bigint", value: "9007199254740993" } })
            if (expression === "node") return reply({ type: "success", result: { type: "node", sharedId: "node-9" } })
            return reply({ type: "success", result: { type: "number", value: 2 } })
          }
          case "script.callFunction":
            return reply({ type: "success", result: { type: "array", value: [{ type: "number", value: 1 }, { type: "number", value: 2 }, { type: "number", value: 3 }] } })
          case "script.addPreloadScript":
            return reply({ script: "preload-1" })
          case "network.addIntercept":
            return reply({ intercept: "int-1" })
          case "network.continueRequest":
            state.continued.push(message.params)
            return reply({})
          case "network.provideResponse":
            state.provided.push(message.params)
            return reply({})
          case "network.failRequest":
            state.failed.push(message.params)
            return reply({})
          case "network.setExtraHeaders":
          case "network.removeIntercept":
          case "network.setCacheBehavior":
            return reply({})
          case "input.performActions":
            state.actions.push(...((message.params.actions as Array<Record<string, unknown>>) ?? []))
            return reply({})
          case "input.releaseActions":
            return reply({})
          case "storage.getCookies":
            return reply({ cookies: [{ name: "session", value: { type: "string", value: "abc" } }], partitionKey: {} })
          case "storage.setCookie":
            return reply({ partitionKey: { sourceOrigin: "https://example.test" } })
          case "storage.deleteCookies":
            return reply({})
          case "emulation.setGeolocationOverride":
          case "emulation.setLocaleOverride":
          case "emulation.setTimezoneOverride":
          case "emulation.setScreenOrientationOverride":
            return reply({})
          case "browser.getUserContexts":
            return reply({ userContexts: [{ userContext: "default" }] })
          case "browser.close":
            return reply({})
          case "test.triggerBlockedRequest":
            broadcast({
              method: "network.beforeRequestSent",
              params: {
                context: "ctx-1",
                isBlocked: true,
                navigation: null,
                redirectCount: 0,
                timestamp: Date.now(),
                request: { request: "req-1", url: "https://example.test/api", method: "GET", headers: [{ name: "accept", value: { type: "string", value: "*/*" } }] },
                intercepts: ["int-1"],
              },
            })
            return reply({})
          case "test.emitResponse":
            broadcast({
              method: "network.responseCompleted",
              params: {
                context: "ctx-1",
                isBlocked: false,
                navigation: null,
                redirectCount: 0,
                timestamp: Date.now(),
                request: { request: "req-2", url: "https://example.test/api/data", method: "GET", headers: [] },
                response: { url: "https://example.test/api/data", status: 200, statusText: "OK", headers: [] },
              },
            })
            return reply({})
          case "test.emitLog":
            broadcast({
              method: "log.entryAdded",
              params: { entry: { level: "error", text: "console exploded", timestamp: Date.now(), source: { context: "ctx-1" } } },
            })
            return reply({})
          case "test.emitPrompt":
            broadcast({
              method: "browsingContext.userPromptOpened",
              params: { context: "ctx-1", type: "alert", message: "are you sure?" },
            })
            return reply({})
          case "test.hang":
            return
          default:
            return fail("unknown command", `unknown method ${message.method}`)
        }
      },
    },
  })

  return {
    url: `ws://127.0.0.1:${server.port}/session`,
    port: server.port,
    state,
    emit(method: string, params: Record<string, unknown> = {}): void {
      broadcast({ method, params })
    },
    stop: () => server.stop(true),
  }
}
