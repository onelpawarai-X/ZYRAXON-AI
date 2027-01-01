// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { StripeClient, StripeError, constructEvent, verifyWebhook } from "../src"

let server: ReturnType<typeof Bun.serve>
let base = ""
const requests: Array<{ method: string; body: string; headers: Headers }> = []
let retries = 0
let page = 0

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    async fetch(request) {
      const url = new URL(request.url)
      const body = await request.text()
      requests.push({ method: request.method, body, headers: request.headers })
      if (url.pathname === "/v1/retry") {
        retries++
        if (retries === 1) return new Response(JSON.stringify({ error: { message: "boom" } }), { status: 500 })
        return Response.json({ ok: true })
      }
      if (url.pathname === "/v1/items") {
        page++
        return Response.json(
          page === 1
            ? { object: "list", data: [{ id: "a" }], has_more: true, url: "/v1/items" }
            : { object: "list", data: [{ id: "b" }], has_more: false, url: "/v1/items" },
        )
      }
      return Response.json({ id: "cus_1", email: "a@b.c" })
    },
  })
  base = `http://127.0.0.1:${server.port}/v1/`
})
afterAll(() => server.stop(true))

describe("StripeClient", () => {
  test("encodes nested form data and auth headers", async () => {
    const client = new StripeClient({ apiKey: "sk_test", baseUrl: base })
    const customer = await client.post<{ id: string }>("/customers", {
      email: "a@b.c",
      metadata: { order_id: "42" },
      payment_method_types: ["card"],
    })
    expect(customer.id).toBe("cus_1")
    const last = requests.at(-1)!
    expect(last.headers.get("authorization")).toBe("Bearer sk_test")
    expect(last.body).toContain("metadata%5Border_id%5D=42")
    expect(last.body).toContain("payment_method_types%5B0%5D=card")
  })

  test("retries a 5xx response", async () => {
    const client = new StripeClient({ apiKey: "sk_test", baseUrl: base, maxRetries: 2 })
    expect(await client.get<{ ok: boolean }>("/retry")).toEqual({ ok: true })
    expect(retries).toBe(2)
  })

  test("auto-paginates lists", async () => {
    const client = new StripeClient({ apiKey: "sk_test", baseUrl: base })
    const ids: string[] = []
    for await (const item of client.autoPaging<{ id: string }>("/items")) ids.push(item.id)
    expect(ids).toEqual(["a", "b"])
  })

  test("verifies and constructs webhook events", async () => {
    const payload = JSON.stringify({ id: "evt_1", type: "customer.created" })
    const timestamp = Math.floor(Date.now() / 1000)
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode("whsec_test"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
    const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${timestamp}.${payload}`))
    const signature = `t=${timestamp},v1=${[...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("")}`
    await verifyWebhook(payload, signature, "whsec_test")
    const event = await constructEvent<{ id: string }>(payload, signature, "whsec_test")
    expect(event.id).toBe("evt_1")
    await expect(verifyWebhook(payload, `t=${timestamp},v1=deadbeef`, "whsec_test")).rejects.toBeInstanceOf(StripeError)
  })
})
