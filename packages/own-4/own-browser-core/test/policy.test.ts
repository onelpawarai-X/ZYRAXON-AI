// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { BrowserError, BrowserSandbox, Metrics, UrlPolicy, backoffDelay, isPrivateAddress, poll, retry } from "../src/index.ts"

describe("url policy", () => {
  test("allows public https and blocks private networks when configured", () => {
    const policy = new UrlPolicy({ blockPrivateNetworks: true })
    expect(policy.check("https://example.com/a").allowed).toBe(true)
    expect(policy.check("http://127.0.0.1:8080/").reason).toBe("private-network-blocked")
    expect(policy.check("http://10.1.2.3/").allowed).toBe(false)
    expect(policy.check("http://[::1]/").allowed).toBe(false)
    expect(policy.check("file:///etc/passwd").reason).toBe("protocol-not-allowed:file:")
    expect(policy.check("not a url").reason).toBe("malformed-url")
  })

  test("supports glob allow and deny lists", () => {
    const policy = new UrlPolicy({ allow: ["https://*.example.com/*"], deny: ["https://admin.example.com/*"] })
    expect(policy.check("https://app.example.com/dashboard").allowed).toBe(true)
    expect(policy.check("https://admin.example.com/").reason).toBe("denied-by-policy")
    expect(policy.check("https://other.test/").reason).toBe("not-in-allow-list")
    expect(() => policy.assert("https://other.test/")).toThrow(BrowserError)
  })

  test("detects private address ranges", () => {
    expect(isPrivateAddress("192.168.0.1")).toBe(true)
    expect(isPrivateAddress("172.20.0.5")).toBe(true)
    expect(isPrivateAddress("172.32.0.5")).toBe(false)
    expect(isPrivateAddress("8.8.8.8")).toBe(false)
    expect(isPrivateAddress("service.localhost")).toBe(true)
  })

  test("enforces capability flags and records violations", () => {
    const sandbox = new BrowserSandbox({ readOnly: true })
    expect(() => sandbox.checkEvaluate()).not.toThrow()
    expect(() => sandbox.checkDownload("https://example.com/f.zip", "f.zip")).toThrow(/downloads disabled/)
    expect(() => sandbox.checkUpload("/tmp/a.txt")).toThrow(/uploads disabled/)
    expect(() => sandbox.checkTool("browser_click", true)).toThrow(/read-only/)
    expect(() => sandbox.checkPageBudget(8)).toThrow(/page budget/)
    expect(sandbox.violations.length).toBe(4)
    expect(() => sandbox.checkArtifactSize(64, "screenshot")).not.toThrow()
  })
})

describe("metrics", () => {
  test("aggregates counters, gauges and percentile histograms", async () => {
    const metrics = new Metrics({ buckets: [10, 100] })
    metrics.increment("req", 2, { route: "/a" })
    metrics.increment("req", 1, { route: "/a" })
    metrics.gauge("pages", 3)
    metrics.observe("latency", 5)
    metrics.observe("latency", 50)
    metrics.observe("latency", 500)
    await metrics.time("op", async () => {})
    const snapshot = metrics.snapshot()
    expect(snapshot.counters['req{route="/a"}']).toBe(3)
    expect(snapshot.gauges.pages).toBe(3)
    expect(snapshot.histograms.latency).toMatchObject({ count: 3, sum: 555, min: 5, max: 500, p50: 50 })
    expect(snapshot.counters["op.ok"]).toBe(1)
    expect(snapshot.histograms["op.ms"]?.count).toBe(1)
    const prom = metrics.prometheus()
    expect(prom).toContain('req{route="/a"} 3')
    expect(prom).toContain('latency_bucket{le="100"} 2')
    expect(prom).toContain('latency_count 3')
  })

  test("records failures from time()", async () => {
    const metrics = new Metrics()
    await expect(metrics.time("fail", () => { throw new Error("x") })).rejects.toThrow("x")
    expect(metrics.snapshot().counters["fail.error"]).toBe(1)
  })
})

describe("retry", () => {
  test("retries retryable errors and returns the first success", async () => {
    let attempts = 0
    const result = await retry(
      () => {
        attempts += 1
        if (attempts < 3) throw new BrowserError("flaky", { code: "timeout" })
        return "ok"
      },
      { attempts: 4, baseDelayMs: 1, maxDelayMs: 2 },
    )
    expect(result).toBe("ok")
    expect(attempts).toBe(3)
  })

  test("does not retry non-retryable errors", async () => {
    let attempts = 0
    await expect(
      retry(
        () => {
          attempts += 1
          throw new BrowserError("fatal", { code: "sandbox" })
        },
        { attempts: 4, baseDelayMs: 1 },
      ),
    ).rejects.toMatchObject({ code: "sandbox" })
    expect(attempts).toBe(1)
  })

  test("backs off exponentially within the cap", () => {
    const values = new Set<number>()
    for (let i = 0; i < 30; i += 1) values.add(backoffDelay(1, { baseDelayMs: 100, jitter: 0 }))
    expect([...values]).toEqual([100])
    expect(backoffDelay(10, { baseDelayMs: 100, maxDelayMs: 500, jitter: 0 })).toBe(500)
  })

  test("poll resolves when the predicate becomes truthy and times out otherwise", async () => {
    let count = 0
    const value = await poll(() => (++count >= 3 ? "ready" : false), { timeoutMs: 1_000, intervalMs: 5 })
    expect(value).toBe("ready")
    await expect(poll(() => false, { timeoutMs: 50, intervalMs: 5, message: "never" })).rejects.toThrow("never")
  })
})
