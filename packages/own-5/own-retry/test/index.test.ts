// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { AbortError, RetryError, RetryOperation, operation, retryAsync, timeouts, wrap } from "../src/index.ts"

describe("timeouts", () => {
  test("builds an exponential schedule", () => {
    expect(timeouts({ retries: 4, minTimeout: 100, factor: 2 })).toEqual([100, 200, 400, 800])
  })

  test("respects maxTimeout and randomize", () => {
    expect(timeouts({ retries: 3, minTimeout: 100, factor: 3, maxTimeout: 500 })).toEqual([100, 300, 500])
    for (const value of timeouts({ retries: 20, minTimeout: 10, factor: 1, randomize: true })) {
      expect(value).toBeGreaterThanOrEqual(10)
      expect(value).toBeLessThanOrEqual(20)
    }
  })

  test("forever produces a long schedule", () => {
    expect(timeouts({ forever: true, minTimeout: 1 }).length).toBe(100)
  })
})

describe("RetryOperation", () => {
  test("succeeds on the first attempt", () => {
    const op = operation([1, 1])
    let calls = 0
    op.attempt(() => {
      calls++
    })
    expect(calls).toBe(1)
    expect(op.mainError).toBeNull()
  })

  test("retries until success", async () => {
    const op = operation([1, 1, 1])
    let calls = 0
    await new Promise<void>((resolve) => {
      op.attempt(() => {
        calls++
        if (calls < 3) {
          expect(op.retry(new Error(`fail ${calls}`))).toBe(true)
          return
        }
        resolve()
      })
    })
    expect(calls).toBe(3)
    expect(op.errors().map((e) => e.message)).toEqual(["fail 1", "fail 2"])
    expect(op.attemptCount).toBe(3)
  })

  test("exhausts the budget and records mainError", async () => {
    const op = operation([1])
    await new Promise<void>((resolve) => {
      op.attempt(() => {
        if (!op.retry(new Error("always"))) resolve()
      })
    })
    expect(op.mainError?.message).toBe("always")
    expect(op.errors()).toHaveLength(2)
    expect(op.remaining).toBe(0)
  })

  test("stop cancels pending retries", async () => {
    const op = operation([5])
    let calls = 0
    op.attempt(() => {
      calls++
      op.retry(new Error("x"))
      op.stop()
    })
    await new Promise((r) => setTimeout(r, 20))
    expect(calls).toBe(1)
  })

  test("honours maxRetryTime", async () => {
    const op = operation({ retries: 5, minTimeout: 30, maxRetryTime: 10 })
    let calls = 0
    await new Promise<void>((resolve) => {
      op.attempt(() => {
        calls++
        if (!op.retry(new Error("slow"))) resolve()
      })
    })
    expect(calls).toBe(2)
    expect(op.mainError?.message).toBe("slow")
  })
})

describe("retryAsync", () => {
  test("returns the value once the operation succeeds", async () => {
    let attempts = 0
    const value = await retryAsync(
      (attempt) => {
        attempts = attempt
        if (attempt < 3) throw new Error("nope")
        return "ok"
      },
      { retries: 5, minTimeout: 1, maxTimeout: 2 },
    )
    expect(value).toBe("ok")
    expect(attempts).toBe(3)
  })

  test("throws a RetryError with every failure attached", async () => {
    const error = await retryAsync(
      () => {
        throw new Error("boom")
      },
      { retries: 2, minTimeout: 1 },
    ).catch((err) => err)
    expect(error).toBeInstanceOf(RetryError)
    expect(error.attempts).toBe(3)
    expect(error.errors).toHaveLength(3)
    expect(error.cause?.message).toBe("boom")
  })

  test("shouldRetry vetoes further attempts", async () => {
    let calls = 0
    const error = await retryAsync(
      () => {
        calls++
        throw new Error("fatal")
      },
      { retries: 5, minTimeout: 1, shouldRetry: () => false },
    ).catch((err) => err)
    expect(calls).toBe(1)
    expect(error).toBeInstanceOf(RetryError)
  })

  test("abort signal stops the loop", async () => {
    const controller = new AbortController()
    let calls = 0
    const promise = retryAsync(
      () => {
        calls++
        if (calls === 1) controller.abort()
        throw new Error("x")
      },
      { retries: 10, minTimeout: 1, signal: controller.signal },
    )
    await expect(promise).rejects.toBeInstanceOf(AbortError)
    expect(calls).toBe(1)
  })

  test("reports each retry with its delay", async () => {
    const seen: number[] = []
    await retryAsync(
      (attempt) => {
        if (attempt < 3) throw new Error("again")
        return attempt
      },
      { retries: 3, minTimeout: 2, factor: 2, onRetry: (info) => seen.push(info.delayMs) },
    )
    expect(seen).toEqual([2, 4])
  })

  test("forever mode keeps retrying until the operation succeeds", async () => {
    let calls = 0
    const result = await retryAsync(
      () => {
        calls++
        if (calls < 30) throw new Error("not yet")
        return calls
      },
      { forever: true, minTimeout: 1, maxTimeout: 2 },
    )
    expect(result).toBe(30)
  })
})

describe("wrap", () => {
  test("retries callback-style methods", async () => {
    let attempts = 0
    const api = {
      fetch(value: string, callback: (err: Error | null, result?: string) => void) {
        attempts++
        if (attempts < 3) return callback(new Error("flaky"))
        callback(null, value.toUpperCase())
      },
    }
    wrap(api, ["fetch"], { retries: 5, minTimeout: 1, maxTimeout: 2 })
    const result = await new Promise<string>((resolve, reject) => {
      api.fetch("abc", (err, value) => (err ? reject(err) : resolve(value!)))
    })
    expect(result).toBe("ABC")
    expect(attempts).toBe(3)
  })

  test("rejects when the method is missing", () => {
    expect(() => wrap({}, ["nope"])).toThrow(TypeError)
  })
})
