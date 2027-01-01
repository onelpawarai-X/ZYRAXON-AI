// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { createCheckoutSessionResource, createPaymentIntentResource, createResource, createStore } from "../src"

describe("solid-stripe", () => {
  test("store notifies subscribers", () => {
    const store = createStore(0)
    const seen: number[] = []
    const unsubscribe = store.subscribe((value) => seen.push(value))
    store.set(1)
    store.set(2)
    unsubscribe()
    store.set(3)
    expect(seen).toEqual([1, 2])
    expect(store.get()).toBe(3)
  })

  test("payment intent resource loads and records state", async () => {
    const client = { post: async <T>() => ({ id: "pi_1", client_secret: "pi_1_secret" }) as T }
    const resource = createPaymentIntentResource(client, { amount: 100 })
    expect(resource.state.get().loading).toBe(false)
    expect((await resource.load()).id).toBe("pi_1")
    expect(resource.state.get().data?.client_secret).toBe("pi_1_secret")
    expect(resource.state.get().attempts).toBe(1)
  })

  test("checkout session resource loads", async () => {
    const client = { post: async <T>() => ({ id: "cs_1", url: "https://checkout" }) as T }
    const resource = createCheckoutSessionResource(client, { mode: "payment" })
    expect((await resource.load()).url).toBe("https://checkout")
  })

  test("resource retries and records the final error", async () => {
    let attempts = 0
    const resource = createResource(async () => {
      attempts++
      throw new Error("nope")
    }, { retries: 1, retryDelayMs: 1 })
    await expect(resource.load()).rejects.toThrow("nope")
    expect(attempts).toBe(2)
    expect(resource.state.get().error?.message).toBe("nope")
    expect(resource.state.get().loading).toBe(false)
  })
})
