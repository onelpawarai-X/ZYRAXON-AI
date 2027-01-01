// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, test } from "bun:test"
import { expect } from "../../testkit/src/index.ts"
import {
  Cache,
  Cause,
  Chunk,
  makeContext,
  mergeContexts,
  Deferred,

  EffectAsyncError,
  EffectFailure,
  Exit,
  Layer,
  ManagedRuntime,
  Metric,
  MetricsRegistry,
  Option,
  Queue,
  Ref,
  Schema,
  SchemaError,
  Schedule,
  Semaphore,
  Stream,
  Tag,
  TestClock,
  InMemoryTracer,
  all,
  die,
  fail,
  forEach,
  fork,
  gen,
  makeRuntime,
  makeRuntimeContext,
  provide,
  retryWithSchedule,
  scoped,
  service,
  sleep,
  succeed,
  sync,
  timeout,
  tryPromise,
  unit,
  withSpan,
} from "@zyraxon-ai/own-effect"

const runtime = makeRuntime({ logger: { log: () => {} } })

describe("core combinators", () => {
  test("maps, flatMaps and zips", async () => {
    const result = await runtime.runPromise(
      succeed(2)
        .map((n) => n * 3)
        .flatMap((n) => succeed(n + 1))
        .zip(succeed("x"))
        .map(([n, s]) => `${s}${n}`),
    )
    expect(result).toBe("x7")
  })

  test("gen composes sequential effects", async () => {
    const ref = await runtime.runPromise(Ref.make(0))
    const total = await runtime.runPromise(
      gen(function* () {
        for (let i = 1; i <= 4; i++) yield* ref.update((value) => value + i)
        return yield* ref.get()
      }),
    )
    expect(total).toBe(10)
  })

  test("failures are typed and recoverable", async () => {
    const recovered = await runtime.runPromise(
      fail({ _tag: "NotFound", id: 7 })
        .catchTag("NotFound", (error: { id: number }) => succeed(`missing ${error.id}`))
        .catchAll(() => succeed("other")),
    )
    expect(recovered).toBe("missing 7")
    expect(await runtime.runPromise(fail("boom").orElse(succeed("fallback")))).toBe("fallback")
  })

  test("defects surface as EffectFailure", async () => {
    await expect(runtime.runPromise(die(new Error("kaboom")))).rejects.toThrow(EffectFailure)
    const exit = await runtime.runExitSafe(die(new Error("kaboom")))
    expect(exit._tag).toBe("Failure")
    expect(Exit.isFailure(exit) && Cause.defects(exit.cause).length).toBe(1)
  })

  test("runSync evaluates pure effects only", () => {
    expect(runtime.runSync(succeed(1).map((n) => n + 1))).toBe(2)
    expect(runtime.runSync(sync(() => "sync"))).toBe("sync")
    expect(() => runtime.runSync(sleep(1))).toThrow(EffectAsyncError)
  })

  test("tryPromise converts rejections into typed failures", async () => {
    const exit = await runtime.runExitSafe(
      tryPromise<number, { code: string }>({
        try: async () => {
          throw new Error("nope")
        },
        catch: () => ({ code: "E_NOPE" }),
      }),
    )
    expect(exit._tag).toBe("Failure")
    if (exit._tag === "Failure") expect(Cause.failureOption(exit.cause)).toEqual(Option.some({ code: "E_NOPE" }))
  })

  test("all and forEach run concurrently with a bounded pool", async () => {
    let active = 0
    let peak = 0
    const values = await runtime.runPromise(
      forEach([1, 2, 3, 4, 5, 6], (n) =>
        tryPromise({
          try: async () => {
            active++
            peak = Math.max(peak, active)
            await new Promise((resolve) => setTimeout(resolve, 5))
            active--
            return n * 2
          },
        }),
      { concurrency: 3 }),
    )
    expect(values).toEqual([2, 4, 6, 8, 10, 12])
    expect(peak).toBeLessThanOrEqual(3)
    expect(await runtime.runPromise(all([succeed(1), succeed(2)]))).toEqual([1, 2])
  })
})

describe("services and layers", () => {
  interface Clock2 {
    readonly label: string
  }
  const Config = Tag<unknown, string>("Config")
  const ClockTag = Tag<unknown, Clock2>("Clock2")

  test("provides services through layers", async () => {
    const layer = Layer.merge(
      Layer.succeed(Config, "prod"),
      Layer.effect(ClockTag, succeed({ label: "utc" })),
    )
    const program = gen(function* () {
      const config = yield* service(Config)
      const clock = yield* service(ClockTag)
      return `${config}:${clock.label}`
    })
    expect(await runtime.runPromise(provide(program, layer))).toBe("prod:utc")
    const managed = ManagedRuntime.make(layer)
    expect(await managed.runPromise(program)).toBe("prod:utc")
    await managed.dispose()
  })

  test("missing services are defects", async () => {
    const exit = await runtime.runExitSafe(service(Config))
    expect(exit._tag).toBe("Failure")
  })

  test("scoped finalizers run in reverse order", async () => {
    const order: string[] = []
    await runtime.runPromise(
      scoped((scope) =>
        gen(function* () {
          yield* sync(() => scope.addFinalizer(async () => void order.push("first")))
          yield* sync(() => scope.addFinalizer(async () => void order.push("second")))
          yield* unit
        }),
      ),
    )
    expect(order).toEqual(["second", "first"])
  })
})

describe("concurrency", () => {
  test("queue offers and takes across fibers", async () => {
    const queue = await runtime.runPromise(Queue.bounded<number>(2))
    const consumer = runtime.runFork(
      gen(function* () {
        const values: number[] = []
        for (let i = 0; i < 3; i++) values.push(yield* queue.take())
        return values
      }),
    )
    await runtime.runPromise(queue.offer(1).zipRight(queue.offer(2)).zipRight(queue.offer(3)))
    const exit = await consumer.join()
    expect(Exit.isSuccess(exit) && exit.value).toEqual([1, 2, 3])
    expect(queue.size).toBe(0)
    await runtime.runPromise(queue.shutdownQueue())
    expect(await runtime.runPromise(queue.offer(9))).toBe(false)
  })

  test("deferred wakes every waiter exactly once", async () => {
    const deferred = await runtime.runPromise(Deferred.make<string>())
    const waiters = [runtime.runFork(deferred.await()), runtime.runFork(deferred.await())]
    expect(await runtime.runPromise(deferred.succeed("ready"))).toBe(true)
    expect(await runtime.runPromise(deferred.succeed("again"))).toBe(false)
    const exits = await Promise.all(waiters.map((fiber) => fiber.join()))
    expect(exits.map((exit) => (Exit.isSuccess(exit) ? exit.value : "fail"))).toEqual(["ready", "ready"])
    expect(deferred.done).toBe(true)
  })

  test("semaphore caps concurrent permits", async () => {
    const semaphore = await runtime.runPromise(Semaphore.make(2))
    let active = 0
    let peak = 0
    await runtime.runPromise(
      forEach([1, 2, 3, 4, 5], () =>
        semaphore.withPermits(
          1,
          tryPromise({
            try: async () => {
              active++
              peak = Math.max(peak, active)
              await new Promise((resolve) => setTimeout(resolve, 4))
              active--
            },
          }),
        ),
      { concurrency: 5 }),
    )
    expect(peak).toBe(2)
    expect(semaphore.available).toBe(2)
  })

  test("cache deduplicates lookups and honours TTL", async () => {
    const clock = new TestClock(1000)
    const local = makeRuntime({ clock, logger: { log: () => {} } })
    let lookups = 0
    const cache = await local.runPromise(
      Cache.make<string, number>({
        capacity: 2,
        ttlMs: 50,
        lookup: (key) =>
          sync(() => {
            lookups++
            return key.length
          }),
      }),
    )
    expect(await local.runPromise(cache.get("aa"))).toBe(2)
    expect(await local.runPromise(cache.get("aa"))).toBe(2)
    expect(lookups).toBe(1)
    expect(cache.hits).toBe(1)
    clock.advance(60)
    expect(await local.runPromise(cache.get("aa"))).toBe(2)
    expect(lookups).toBe(2)
    await local.runPromise(cache.get("bbb"))
    await local.runPromise(cache.get("cccc"))
    expect(cache.size).toBe(2)
    await local.runPromise(cache.invalidateAll())
    expect(cache.size).toBe(0)
  })

  test("fork joins and interruption stops the fiber", async () => {
    const fiber = runtime.runFork(sleep(50).zipRight(succeed("late")))
    const exit = await fiber.join()
    expect(Exit.isSuccess(exit) && exit.value).toBe("late")

    const longRunning = runtime.runFork(sleep(10_000).zipRight(succeed("never")))
    await longRunning.interrupt()
    const interrupted = await longRunning.join()
    expect(Exit.isFailure(interrupted) && Cause.isInterrupted(interrupted.cause)).toBe(true)
  })
})

describe("time and retries", () => {
  test("retries follow an exponential schedule with the test clock", async () => {
    const clock = new TestClock()
    const local = makeRuntime({ clock, logger: { log: () => {} } })
    let attempts = 0
    const result = await local.runPromise(
      retryWithSchedule(
        tryPromise<number, string>({
          try: () => {
            attempts++
            if (attempts < 4) throw new Error("transient")
            return attempts
          },
          catch: (error) => (error as Error).message,
        }),
        Schedule.exponential({ baseMs: 10, factor: 2 }),
      ),
    )
    expect(result).toBe(4)
    expect(attempts).toBe(4)
    expect(clock.sleeps).toEqual([10, 20, 40])
  })

  test("timeout fails slow effects and leaves fast ones alone", async () => {
    const clock = new TestClock()
    const local = makeRuntime({ clock, logger: { log: () => {} } })
    const fast = await local.runPromise(timeout(succeed("ok"), 100))
    expect(fast).toBe("ok")
    const slowExit = await makeRuntime({ logger: { log: () => {} } }).runExitSafe(timeout(sleep(10_000), 5))
    expect(slowExit._tag).toBe("Failure")
    if (slowExit._tag === "Failure") {
      const failure = Cause.failureOption(slowExit.cause)
      expect(failure._tag === "Some" && (failure.value as { _tag: string })._tag).toBe("TimeoutError")
    }
  })

  test("schedules compose and stop", () => {
    const schedule = Schedule.upTo(Schedule.exponential({ baseMs: 100 }), 400)
    expect(schedule.step(0, undefined)?.delay).toBe(100)
    expect(schedule.step(1, undefined)?.delay).toBe(200)
    expect(schedule.step(2, undefined)?.delay).toBe(400)
    expect(schedule.step(3, undefined)).toBeUndefined()
    const both = Schedule.both(Schedule.spaced(10), Schedule.recurs(2))
    expect(both.step(0, undefined)?.delay).toBe(10)
    expect(both.step(2, undefined)).toBeUndefined()
    const whileInput = Schedule.whileInput(Schedule.spaced(5), (error: string) => error === "retry")
    expect(whileInput.step(0, "retry")?.delay).toBe(5)
    expect(whileInput.step(0, "stop")).toBeUndefined()
  })
})

describe("streams", () => {
  test("collects ranges and async iterables", async () => {
    const collected = await runtime.runPromise(Stream.runCollect(Stream.range(0, 10)))
    expect([...collected]).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
    async function* source() {
      yield "a"
      yield "b"
    }
    const fromAsync = await runtime.runPromise(Stream.runCollect(Stream.fromAsyncIterable(source())))
    expect([...fromAsync]).toEqual(["a", "b"])
    const taken = await runtime.runPromise(Stream.runCollect(Stream.take(Stream.range(0, 100), 3)))
    expect([...taken]).toEqual([0, 1, 2])
    const dropped = await runtime.runPromise(Stream.runCollect(Stream.drop(Stream.range(0, 5), 3)))
    expect([...dropped]).toEqual([3, 4])
  })

  test("stream transformations compose", async () => {
    const values = await runtime.runPromise(
      Stream.runCollect(Stream.map(Stream.filter(Stream.range(0, 10), (n) => n % 2 === 0), (n) => n * 10)),
    )
    expect([...values]).toEqual([0, 20, 40, 60, 80])
    const grouped = await runtime.runPromise(Stream.runCollect(Stream.grouped(Stream.range(0, 5), 2)))
    expect(grouped.map((chunk: Chunk<number>) => [...chunk])).toEqual([[0, 1], [2, 3], [4]])
    const merged = await runtime.runPromise(Stream.runCollect(Stream.merge(Stream.fromArray([1, 3]), Stream.fromArray([2, 4]))))
    expect([...merged]).toEqual([1, 2, 3, 4])
    const head = await runtime.runPromise(Stream.runHead(Stream.fromArray(["a", "b"])))
    expect(head).toBe("a")
  })

  test("streams consume queues and report failures", async () => {
    const queue = await runtime.runPromise(Queue.unbounded<number>())
    await runtime.runPromise(queue.offer(1).zipRight(queue.offer(2)))
    const taken = await runtime.runPromise(Stream.runCollect(Stream.take(Stream.fromQueue(queue), 2)))
    expect([...taken]).toEqual([1, 2])
    const exit = await runtime.runExitSafe(Stream.runCollect(Stream.fail("stream-error")))
    expect(exit._tag).toBe("Failure")
    const forEachResult = await runtime.runPromise(
      Stream.runForEach(Stream.fromArray([1, 2, 3]), (n) => sync(() => n * 2)),
    )
    expect(forEachResult).toBeUndefined()
  })
})

describe("schema", () => {
  const User = Schema.struct({
    id: Schema.number({ integer: true }),
    name: Schema.string({ minLength: 1 }),
    email: Schema.optional(Schema.string({ pattern: /@/ })),
    tags: Schema.array(Schema.string()),
    role: Schema.union(Schema.literal("admin"), Schema.literal("user")),
  })

  test("decodes valid input and builds JSON Schema", () => {
    const decoded = User.decode({ id: 1, name: "Ada", tags: ["x"], role: "admin" })
    expect(decoded.email).toBeUndefined()
    expect(User.jsonSchema).toMatchObject({ type: "object", required: ["id", "name", "tags", "role"] })
  })

  test("reports every issue with a path", () => {
    const result = User.safeDecode({ id: 1.5, name: "", tags: [1], role: "root", extra: true })
    expect(result.success).toBe(false)
    if (!result.success) {
      const codes = result.issues.map((issue) => `${issue.path.join(".")}:${issue.code}`)
      expect(codes).toContain("id:not_integer")
      expect(codes).toContain("name:min_length")
      expect(codes).toContain("tags.0:invalid_type")
      expect(codes).toContain("role:union")
      expect(codes).toContain("extra:unexpected_property")
    }
    expect(() => User.decode({})).toThrow(SchemaError)
  })

  test("transforms, refines and compiles JSON Schema", () => {
    const Even = Schema.refine(Schema.number({ integer: true }), (n) => n % 2 === 0, "must be even")
    expect(Even.decode(4)).toBe(4)
    expect(Even.safeDecode(3).success).toBe(false)
    const Csv = Schema.transform(Schema.string(), (value) => value.split(","), (list) => list.join(","))
    expect(Csv.decode("a,b,c")).toEqual(["a", "b", "c"])
    expect(Csv.encode(["a", "b"])).toBe("a,b")
    const compiled = Schema.fromJsonSchema({
      type: "object",
      properties: { name: { type: "string" }, age: { type: "integer" } },
      required: ["name"],
    })
    expect(compiled.decode({ name: "x", age: 3 })).toEqual({ name: "x", age: 3 })
  })
})

describe("metrics and tracing", () => {
  test("records counters, gauges and histograms", async () => {
    const registry = new MetricsRegistry()
    const requests = Metric.counter("http.requests", { registry })
    const duration = Metric.histogram("http.duration", { registry })
    await runtime.runPromise(
      requests.increment({ route: "/a" }).zipRight(requests.increment({ route: "/a" })).zipRight(duration.observe(12)),
    )
    const snapshot = registry.snapshot()
    expect(snapshot.counters['http.requests{route=/a}']).toBe(2)
    expect(snapshot.histograms["http.duration"]?.count).toBe(1)
    expect(requests.snapshot()).toBe(0)
  })

  test("withSpan records status and attributes", async () => {
    const tracer = new InMemoryTracer()
    const local = makeRuntime({ tracer, logger: { log: () => {} } })
    await local.runPromise(withSpan("outer", succeed(1), { "service.name": "test" }))
    expect(tracer.finishedSpans.length).toBe(1)
    expect(tracer.finishedSpans[0]!.name).toBe("outer")
    expect(tracer.finishedSpans[0]!.status.code).toBe("ok")
    expect(tracer.finishedSpans[0]!.attributes["service.name"]).toBe("test")
  })
})

describe("context helpers", () => {
  test("contexts merge and expose tags", () => {
    const A = Tag<unknown, { a: number }>("A")
    const B = Tag<unknown, { b: number }>("B")
    const merged = mergeContexts(A.of({ a: 1 }), B.of({ b: 2 }))
    expect(merged.map.size).toBe(2)
    expect(merged.map.get("A")).toEqual({ a: 1 })
    expect(makeContext([["X", 1]]).map.get("X")).toBe(1)
    expect(makeRuntimeContext().services.size).toBe(0)
  })
})
