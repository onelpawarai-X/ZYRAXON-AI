// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { BidiConnection, BidiSession, deserializeRemoteValue, extractBidiUrl, launchFirefox, type RemoteValue } from "../src/index.ts"
import { startFakeBidi } from "./fake-bidi.ts"

let fake: ReturnType<typeof startFakeBidi>
let session: BidiSession

beforeAll(async () => {
  fake = startFakeBidi()
  session = await BidiSession.start(fake.url, { capabilities: { alwaysMatch: { browserName: "firefox" } }, subscribe: ["log.entryAdded"] })
})
afterAll(async () => {
  await session?.close()
  fake.stop()
})

describe("bidi session", () => {
  test("creates a session and subscribes to events", async () => {
    expect(session.sessionId).toBe("bidi-session-1")
    expect(session.capabilities.browserName).toBe("firefox")
    expect(fake.state.subscribed).toContain("log.entryAdded")
    const newCall = fake.state.calls.find((call) => call.method === "session.new")
    expect(newCall?.params).toEqual({ capabilities: { alwaysMatch: { browserName: "firefox" } } })
  })

  test("opens a tab, navigates and reads page state", async () => {
    const { context, info } = await session.open("https://example.test/", { viewport: { width: 1024, height: 768 } })
    expect(context).toBe("ctx-1")
    expect(info?.url).toBe("https://example.test/")
    expect(await session.title(context)).toBe("Fake Title")
    expect(await session.url(context)).toBe("https://example.test/page")
    expect(fake.state.calls.some((call) => call.method === "browsingContext.setViewport")).toBe(true)
    const screenshot = await session.screenshot(context)
    expect(Buffer.from(screenshot.subarray(0, 8)).toString("hex")).toBe("89504e470d0a1a0a")
  })

  test("evaluates expressions and decodes remote value types", async () => {
    const number = await session.script.evaluate<number>({ expression: "1 + 1", target: { context: "ctx-1" } })
    expect(number.value).toBe(2)
    const titled = await session.script.evaluate<string>({ expression: "document.title", target: { context: "ctx-1" } })
    expect(titled.realm).toBe("realm-1")
    const big = await session.script.evaluate<bigint>({ expression: "big", target: { context: "ctx-1" } })
    expect(big.value).toBe(9007199254740993n)
    const node = await session.script.evaluate<{ sharedId: string }>({ expression: "node", target: { context: "ctx-1" } })
    expect(node.value.sharedId).toBe("node-9")
    const array = await session.script.callFunction<number[]>({ functionDeclaration: "() => [1,2,3]", target: { context: "ctx-1" } })
    expect(array.value).toEqual([1, 2, 3])
  })

  test("surfaces script exceptions as BrowserError", async () => {
    await expect(session.script.evaluate({ expression: "throw new Error('x')", target: { context: "ctx-1" } })).rejects.toMatchObject({ code: "action" })
  })

  test("uses native BiDi locators", async () => {
    expect(await session.browsingContext.findByCss("ctx-1", "#save")).toHaveLength(2)
    await session.browsingContext.findByText("ctx-1", "Save", { ignoreCase: true })
    await session.browsingContext.findByRole("ctx-1", "button", "Save")
    const locatorCalls = fake.state.calls.filter((call) => call.method === "browsingContext.locateNodes")
    expect(locatorCalls[0]!.params.locator).toEqual({ type: "css", value: "#save" })
    expect(locatorCalls[1]!.params.locator).toEqual({ type: "innerText", value: "Save", ignoreCase: true })
    expect(locatorCalls[2]!.params.locator).toEqual({ type: "accessibility", value: { role: "button", name: "Save" } })
  })

  test("intercepts blocked requests and provides responses", async () => {
    const seen: string[] = []
    const stop = await session.network.intercept(async (route) => {
      seen.push(route.request.url)
      await route.provideResponse({ statusCode: 418, headers: [{ name: "content-type", value: "text/plain" }], body: "teapot" })
    })
    await BidiConnection.connect(fake.url).then(async (connection) => {
      await connection.send("test.triggerBlockedRequest")
      await Bun.sleep(100)
      await connection.close()
    })
    expect(seen).toEqual(["https://example.test/api"])
    const provided = fake.state.provided.at(-1)!
    expect(provided.request).toBe("req-1")
    expect(provided.statusCode).toBe(418)
    expect(Buffer.from(String(provided.body && (provided.body as { value: string }).value), "base64").toString()).toBe("teapot")
    await stop()
  })

  test("waits for matching responses", async () => {
    const pending = session.network.waitForResponse("/api/data", { timeoutMs: 5_000 })
    const connection = await BidiConnection.connect(fake.url)
    await connection.send("test.emitResponse")
    const completed = await pending
    expect(completed.response.status).toBe(200)
    await connection.close()
  })

  test("performs input actions with correct pointer and key shapes", async () => {
    await session.input.click({ context: "ctx-1", x: 40, y: 50 })
    await session.input.type("ctx-1", "hi")
    expect(fake.state.actions[0]).toMatchObject({ type: "pointer", parameters: { pointerType: "mouse" } })
    expect(fake.state.actions[0]!.actions).toContainEqual({ type: "pointerDown", button: 0 })
    expect(fake.state.actions[1]).toMatchObject({ type: "key" })
  })

  test("reads cookies through the storage module", async () => {
    const cookies = await session.storage.getCookies()
    expect(cookies[0]!.name).toBe("session")
  })

  test("collects log entries and auto-accepts prompts", async () => {
    const connection = await BidiConnection.connect(fake.url)
    await connection.send("test.emitLog")
    await connection.send("test.emitPrompt")
    await Bun.sleep(120)
    expect(session.logs().some((entry) => entry.text === "console exploded" && entry.level === "error")).toBe(true)
    expect(session.prompts().some((prompt) => prompt.message === "are you sure?")).toBe(true)
    expect(fake.state.calls.some((call) => call.method === "browsingContext.handleUserPrompt")).toBe(true)
    await connection.close()
  })
})

describe("bidi transport", () => {
  test("maps driver errors to BrowserError with the BiDi error name", async () => {
    const connection = await BidiConnection.connect(fake.url)
    await expect(connection.send("nope.method")).rejects.toMatchObject({ code: "protocol", details: { error: "unknown command" } })
    await connection.close()
  })

  test("times out commands and rejects pending calls on disconnect", async () => {
    const connection = await BidiConnection.connect(fake.url)
    await expect(connection.send("test.hang", {}, { timeoutMs: 100 })).rejects.toThrow(/timed out after 100ms/)
    const pending = connection.send("test.hang").catch((error: unknown) => error)
    await connection.close()
    expect(await pending).toMatchObject({ code: "closed" })
  })

  test("reports session status without leaking the connection", async () => {
    expect(await BidiSession.status(fake.url)).toEqual({ ready: true, message: "ready" })
  })
})

describe("remote values", () => {
  test("deserializes objects, maps, sets and nodes", () => {
    const value = deserializeRemoteValue({
      type: "object",
      value: [
        ["a", { type: "number", value: 1 }],
        ["b", { type: "array", value: [{ type: "string", value: "x" }] }],
      ],
    })
    expect(value).toEqual({ a: 1, b: ["x"] })
    expect(deserializeRemoteValue({ type: "map", value: [[{ type: "string", value: "k" }, { type: "boolean", value: true }]] })).toEqual(new Map([["k", true]]))
    expect(deserializeRemoteValue({ type: "set", value: [{ type: "number", value: 5 }] })).toEqual(new Set([5]))
    expect(deserializeRemoteValue({ type: "node", sharedId: "n1" } as RemoteValue)).toEqual({ sharedId: "n1", handle: undefined, type: "node" })
    expect(deserializeRemoteValue({ type: "date", value: "2026-01-01T00:00:00.000Z" })).toEqual(new Date("2026-01-01T00:00:00.000Z"))
    expect(deserializeRemoteValue(undefined)).toBeUndefined()
  })

  test("extracts the BiDi websocket URL from a remote agent payload", () => {
    expect(extractBidiUrl({ webSocketBiDiUrl: "ws://127.0.0.1:9222/session" })).toBe("ws://127.0.0.1:9222/session")
    expect(extractBidiUrl({ webSocketDebuggerUrl: "ws://127.0.0.1:9222/devtools/browser/x" })).toBe("ws://127.0.0.1:9222/devtools/browser/x")
    expect(extractBidiUrl({})).toBeUndefined()
  })

  test("launchFirefox fails clearly when the executable is missing", async () => {
    await expect(launchFirefox({ executablePath: "/nonexistent/firefox", timeoutMs: 1_000 })).rejects.toThrow()
  })
})
