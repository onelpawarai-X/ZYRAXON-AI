// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Stopping a background job must not throw away the work it already did.
 *
 * A background task is often several steps long. When the user stops it, the
 * session still has to resume with whatever the task produced so far plus a note
 * that the stop was deliberate — otherwise the run is silently lost and the
 * agent has nothing to continue from. This drives the real registry, because the
 * failure being guarded against is a registry that reports "cancelled" while
 * handing back an empty body.
 */
import { describe, expect, test } from "bun:test"
import { Deferred, Effect } from "effect"
import { BackgroundJob } from "../src/background-job"

const withJobs = <A, E>(body: (jobs: BackgroundJob.Interface) => Effect.Effect<A, E>) =>
  Effect.gen(function* () {
    const jobs = yield* BackgroundJob.make
    return yield* body(jobs)
  }).pipe(Effect.scoped)

describe("BackgroundJob.cancel", () => {
  test("a stopped job reports cancelled to its waiter", async () => {
    const result = await Effect.runPromise(
      withJobs((jobs) =>
        Effect.gen(function* () {
          const started = yield* jobs.start({ id: "job-1", type: "task", run: Effect.never })
          const stopped = yield* jobs.cancel("job-1")
          const waited = yield* jobs.wait({ id: "job-1" })
          return { started: started.status, stopped: stopped?.status, waited: waited.info?.status }
        }),
      ),
    )
    expect(result.started).toBe("running")
    expect(result.stopped).toBe("cancelled")
    expect(result.waited).toBe("cancelled")
  })

  test("a stopped multi-step job keeps the output it already produced", async () => {
    const result = await Effect.runPromise(
      withJobs((jobs) =>
        Effect.gen(function* () {
          const gate = yield* Deferred.make<void>()
          yield* jobs.start({
            id: "job-2",
            type: "task",
            run: Deferred.await(gate).pipe(Effect.as("step one")),
          })
          yield* jobs.extend({ id: "job-2", run: Effect.never })
          yield* Deferred.succeed(gate, undefined)
          yield* Effect.sleep("200 millis")
          return yield* jobs.cancel("job-2")
        }),
      ),
    )
    expect(result?.status).toBe("cancelled")
    expect(result?.output).toBe("step one")
  })
})

/**
 * A running job's output has to be readable before it settles. The background
 * view shows the same tail the call shows, and a command that runs for minutes
 * would otherwise stay blank until it exited.
 */
describe("BackgroundJob.report", () => {
  test("a running job carries the tail it reported", async () => {
    const result = await Effect.runPromise(
      withJobs((jobs) =>
        Effect.gen(function* () {
          const gate = yield* Deferred.make<void>()
          yield* jobs.start({ id: "job-3", type: "bash", run: Deferred.await(gate).pipe(Effect.as("finished")) })
          yield* jobs.report({ id: "job-3", output: "step one" })
          yield* jobs.report({ id: "job-3", output: "step one\nstep two" })
          const live = (yield* jobs.list()).find((job) => job.id === "job-3")
          yield* Deferred.succeed(gate, undefined)
          yield* Effect.sleep("50 millis")
          return { live: live?.output, settled: (yield* jobs.get("job-3"))?.output }
        }),
      ),
    )
    expect(result.live).toBe("step one\nstep two")
    expect(result.settled).toBe("finished")
  })

  test("a report for a settled job does not overwrite its result", async () => {
    const result = await Effect.runPromise(
      withJobs((jobs) =>
        Effect.gen(function* () {
          yield* jobs.start({ id: "job-4", type: "bash", run: Effect.succeed("done") })
          yield* jobs.wait({ id: "job-4" })
          yield* jobs.report({ id: "job-4", output: "late chunk" })
          return yield* jobs.get("job-4")
        }),
      ),
    )
    expect(result?.status).toBe("completed")
    expect(result?.output).toBe("done")
  })
})

/**
 * Promoting is what the Background button does to a running command: the turn
 * stops waiting, the command does not. These drive the real registry, because
 * the bug being guarded against is a promotion that also ends the work.
 */
describe("BackgroundJob.promote", () => {
  test("a promoted job is detached but keeps running", async () => {
    const result = await Effect.runPromise(
      withJobs((jobs) =>
        Effect.gen(function* () {
          const gate = yield* Deferred.make<string>()
          yield* jobs.start({ id: "job-promote", type: "bash", run: Deferred.await(gate) })
          const promoted = yield* jobs.promote("job-promote")
          const settled = yield* jobs.waitForPromotion("job-promote")
          const stillRunning = (yield* jobs.get("job-promote"))?.status
          yield* Deferred.succeed(gate, "done")
          const finished = yield* jobs.wait({ id: "job-promote" })
          return {
            promoted: promoted?.metadata?.background,
            settled: settled.metadata?.background,
            stillRunning,
            output: finished.info?.output,
          }
        }),
      ),
    )
    expect(result.promoted).toBe(true)
    expect(result.settled).toBe(true)
    expect(result.stillRunning).toBe("running")
    expect(result.output).toBe("done")
  })

  test("promoting twice keeps the job detached without re-running it", async () => {
    const result = await Effect.runPromise(
      withJobs((jobs) =>
        Effect.gen(function* () {
          yield* jobs.start({ id: "job-twice", type: "bash", run: Effect.never })
          const first = yield* jobs.promote("job-twice")
          const second = yield* jobs.promote("job-twice")
          return { first: first?.metadata?.background, second: second?.metadata?.background }
        }),
      ),
    )
    expect(result.first).toBe(true)
    expect(result.second).toBe(true)
  })

  test("promoting a job that is not running reports nothing", async () => {
    const result = await Effect.runPromise(
      withJobs((jobs) =>
        Effect.gen(function* () {
          const unknown = yield* jobs.promote("job-missing")
          yield* jobs.start({ id: "job-done", type: "bash", run: Effect.succeed("finished") })
          yield* jobs.wait({ id: "job-done" })
          const done = yield* jobs.promote("job-done")
          return { unknown, done }
        }),
      ),
    )
    expect(result.unknown).toBeUndefined()
    expect(result.done).toBeUndefined()
  })
})
