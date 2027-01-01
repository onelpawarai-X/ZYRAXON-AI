// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { createRpcClient, createStripeClient, loadStripe } from "../src"

describe("stripe-js", () => {
  test("redirects to a checkout session", async () => {
    const calls: string[] = []
    const client = createStripeClient("pk_test_1", { location: { assign: (url) => calls.push(url) } })
    expect(await client.redirectToCheckout({ sessionId: "cs_test_1" })).toEqual({})
    expect(calls[0]).toContain("cs_test_1")
  })

  test("rejects invalid keys and sessions", async () => {
    const client = createStripeClient("sk_test_1", { location: { assign: () => undefined } })
    expect((await client.redirectToCheckout({ sessionId: "cs_test_1" })).error?.message).toContain("publishable")
    const good = createStripeClient("pk_test_1", { location: { assign: () => undefined } })
    expect((await good.redirectToCheckout({ sessionId: "bad" })).error?.message).toContain("session")
  })

  test("loadStripe runs the loader and returns a client", async () => {
    let loaded = ""
    const client = await loadStripe("pk_test_1", { loadScript: async (url) => { loaded = url } })
    expect(loaded).toContain("js.stripe.com")
    expect(typeof client.redirectToCheckout).toBe("function")
  })

  test("rpc client checks the client secret and origin", async () => {
    const sent: unknown[] = []
    const rpc = createRpcClient({ origin: "https://js.stripe.com", postMessage: (data) => sent.push(data) })
    expect(await rpc.confirmPayment("pi_1_secret")).toEqual({})
    expect(sent).toHaveLength(1)
    expect((await rpc.confirmPayment("bad")).error?.message).toContain("Invalid")
  })
})
