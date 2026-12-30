// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { createManualClock } from "@zyraxon-ai/own-motion-utils"
import {
  FocusManager,
  OnlineManager,
  QueryClient,
  QueryObserver,
  createAtom,
  createInfiniteQuery,
  createQuery,
  defaultRetryDelay,
  dehydrate,
  deriveAtom,
  getPageInfo,
  hashQueryKey,
  hydrate,
  parseDehydratedState,
  queryKeyMatches,
  replaceEqualDeep,
  resolveRetryValue,
  serializeDehydratedState,
  trimPages,
} from "../src/index.ts"

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

async function settle(clock: ReturnType<typeof createManualClock>, steps = 6): Promise<void> {
  for (let i = 0; i < steps; i++) {
    await flush()
    clock.advance(60_000)
    await flush()
  }
}

describe("key helpers", () => {
  test("hashQueryKey is order independent", () => {
    expect(hashQueryKey(["todos", { status: "done", page: 1 }])).toBe(
      hashQueryKey(["todos", { page: 1, status: "done" }]),
    )
    expect(hashQueryKey(["todos", 1])).not.toBe(hashQueryKey(["todos", 2]))
  })

  test("queryKeyMatches supports prefixes", () => {
    expect(queryKeyMatches(["todos"], ["todos", 1])).toBe(true)
    expect(queryKeyMatches(["todos", 1], ["todos", 1])).toBe(true)
    expect(queryKeyMatches(["todos", 2], ["todos", 1])).toBe(false)
    expect(queryKeyMatches(undefined, ["anything"])).toBe(true)
    expect(queryKeyMatches(["a", "b", "c"], ["a"])).toBe(false)
  })

  test("retry policy resolution", () => {
    expect(resolveRetryValue(undefined, 1, new Error())).toBe(true)
    expect(resolveRetryValue(undefined, 3, new Error())).toBe(false)
    expect(resolveRetryValue(5, 4, new Error())).toBe(true)
    expect(resolveRetryValue(false, 1, new Error())).toBe(false)
    expect(resolveRetryValue((count) => count < 2, 2, new Error())).toBe(false)
    expect(defaultRetryDelay(1, new Error())).toBeGreaterThan(0)
  })

  test("replaceEqualDeep keeps references for equal subtrees", () => {
    const shared = { id: 1, name: "a" }
    const previous = { items: [shared], total: 1 }
    const next = { items: [{ id: 1, name: "a" }], total: 1 }
    const merged = replaceEqualDeep(previous, next)
    expect(merged).toBe(previous)
    const changed = replaceEqualDeep(previous, { items: [{ id: 1, name: "b" }], total: 1 })
    expect(changed).not.toBe(previous)
    expect(changed.items[0]!.name).toBe("b")
  })
})

describe("QueryClient", () => {
  test("fetches, caches and reports success", async () => {
    const clock = createManualClock()
    const client = new QueryClient({ clock })
    let calls = 0
    const observer = client.query({
      queryKey: ["todos"],
      queryFn: async () => {
        calls++
        return [{ id: 1 }]
      },
    })
    const results: string[] = []
    const unsubscribe = observer.subscribe((result) => results.push(result.status))
    await flush()
    expect(calls).toBe(1)
    expect(observer.getCurrentResult().data).toEqual([{ id: 1 }])
    expect(results).toContain("success")
    unsubscribe()
    const fresh = client.query<{ id: number }[], ["todos"]>({
      queryKey: ["todos"],
      queryFn: async () => {
        calls++
        return [{ id: 1 }]
      },
      staleTime: Infinity,
    })
    const off = fresh.subscribe(() => undefined)
    await flush()
    expect(calls).toBe(1)
    expect(fresh.getCurrentResult().data).toEqual([{ id: 1 }])
    off()
  })

  test("dedupes concurrent fetches", async () => {
    const client = new QueryClient({ clock: createManualClock() })
    let calls = 0
    const query = client.query({
      queryKey: ["dedupe"],
      queryFn: async () => {
        calls++
        await new Promise((resolve) => setTimeout(resolve, 5))
        return calls
      },
    })
    const [a, b] = await Promise.all([query.fetch(), query.fetch()])
    expect(a).toBe(1)
    expect(b).toBe(1)
    expect(calls).toBe(1)
  })

  test("honours staleTime and invalidation", async () => {
    const clock = createManualClock()
    const client = new QueryClient({ clock })
    let calls = 0
    const query = client.query({
      queryKey: ["stale"],
      queryFn: async () => ++calls,
      staleTime: 1000,
    })
    await query.fetch()
    expect(query.getCurrentResult().isStale).toBe(false)
    clock.advance(1001)
    expect(query.getCurrentResult().isStale).toBe(true)
    await query.fetch()
    expect(calls).toBe(2)
    query.getQuery().invalidate()
    expect(query.getCurrentResult().isStale).toBe(true)
  })

  test("retries with backoff on failure", async () => {
    const clock = createManualClock()
    const client = new QueryClient({ clock })
    let attempts = 0
    const query = client.query({
      queryKey: ["flaky"],
      queryFn: async () => {
        attempts++
        if (attempts < 3) throw new Error("boom")
        return "ok"
      },
      retry: 3,
      retryDelay: () => 100,
    })
    const promise = query.fetch()
    await settle(clock, 4)
    expect(await promise).toBe("ok")
    expect(attempts).toBe(3)
    expect(query.getCurrentResult().failureCount).toBe(0)
  })

  test("surfaces terminal errors", async () => {
    const clock = createManualClock()
    const client = new QueryClient({ clock })
    const query = client.query({
      queryKey: ["broken"],
      queryFn: async () => {
        throw new Error("nope")
      },
      retry: false,
    })
    let error: unknown = null
    try {
      await query.fetch()
    } catch (caught) {
      error = caught
    }
    expect((error as Error).message).toBe("nope")
    const result = query.getCurrentResult()
    expect(result.isError).toBe(true)
    expect(result.failureReason).toBeInstanceOf(Error)
  })

  test("cancels in-flight requests", async () => {
    const client = new QueryClient({ clock: createManualClock() })
    let aborted = false
    const query = client.query({
      queryKey: ["cancel"],
      queryFn: ({ signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => {
            aborted = true
            reject(new Error("aborted"))
          })
        }),
    })
    const promise = query.fetch()
    query.cancel()
    await expect(promise).rejects.toThrow()
    expect(aborted).toBe(true)
    expect(query.getCurrentResult().isFetching).toBe(false)
  })

  test("collects garbage after gcTime when unmounted", async () => {
    const clock = createManualClock()
    const client = new QueryClient({ clock })
    const observer = client.query({
      queryKey: ["gc"],
      queryFn: async () => 1,
      gcTime: 1000,
    })
    const unsubscribe = observer.subscribe(() => undefined)
    await flush()
    unsubscribe()
    expect(client.getQueryCache().size).toBe(1)
    clock.advance(1001)
    expect(client.getQueryCache().size).toBe(0)
  })

  test("setQueryData and getQueryData", async () => {
    const client = new QueryClient({ clock: createManualClock() })
    const observer = client.query({ queryKey: ["counter"], queryFn: async () => 1 })
    await observer.fetch()
    expect(client.getQueryData<number>(["counter"])).toBe(1)
    client.setQueryData<number>(["counter"], (previous) => (previous ?? 0) + 10)
    expect(client.getQueryData<number>(["counter"])).toBe(11)
    expect(client.setQueryData(["missing"], 1)).toBeUndefined()
  })

  test("select transforms results and placeholder data fills gaps", async () => {
    const client = new QueryClient({ clock: createManualClock() })
    const observer = client.query<number, ["selected"]>({
      queryKey: ["selected"],
      queryFn: async () => 21,
      select: (data: number) => data * 2,
      placeholderData: 5,
    })
    const placeholder = observer.getCurrentResult()
    expect(placeholder.isPlaceholderData).toBe(true)
    await observer.fetch()
    expect(observer.getCurrentResult().data).toBe(42)
  })

  test("invalidateQueries refetches active queries only", async () => {
    const client = new QueryClient({ clock: createManualClock() })
    let calls = 0
    const observer = client.query({ queryKey: ["list", 1], queryFn: async () => ++calls, staleTime: Infinity })
    const unsubscribe = observer.subscribe(() => undefined)
    await flush()
    expect(calls).toBe(1)
    client.setQueryData(["list", 2], "inactive")
    await client.invalidateQueries({ queryKey: ["list"] })
    expect(calls).toBe(2)
    expect(client.isFetching({ queryKey: ["list"] })).toBe(0)
    unsubscribe()
  })

  test("offline clients pause fetches", async () => {
    const client = new QueryClient({ clock: createManualClock(), isOnline: () => false })
    const observer = client.query({ queryKey: ["offline"], queryFn: async () => 1 })
    await expect(observer.fetch()).rejects.toThrow(/paused/)
    expect(observer.getCurrentResult().fetchStatus).toBe("paused")
  })
})

describe("mutations", () => {
  test("runs lifecycle callbacks in order", async () => {
    const client = new QueryClient({ clock: createManualClock() })
    const events: string[] = []
    const mutation = client.mutation<{ id: number; title: string }, { title: string }>({
      mutationFn: async (variables) => ({ id: 1, title: variables.title }),
      onMutate: () => events.push("mutate"),
      onSuccess: () => events.push("success"),
      onSettled: () => events.push("settled"),
    })
    const statuses: string[] = []
    mutation.subscribe((result) => statuses.push(result.status))
    const data = await mutation.mutate({ title: "hello" })
    expect(data).toEqual({ id: 1, title: "hello" })
    expect(events).toEqual(["mutate", "success", "settled"])
    expect(statuses).toEqual(["pending", "success"])
    expect(mutation.getResult().isSuccess).toBe(true)
  })

  test("reports errors and resets", async () => {
    const client = new QueryClient({ clock: createManualClock() })
    const mutation = client.mutation<unknown, void>({
      mutationFn: async () => {
        throw new Error("failed")
      },
      retry: false,
    })
    await expect(mutation.mutate()).rejects.toThrow("failed")
    expect(mutation.getResult().isError).toBe(true)
    mutation.reset()
    expect(mutation.getResult().isIdle).toBe(true)
    expect(client.isMutating()).toBe(0)
  })

  test("retries mutations on the clock", async () => {
    const clock = createManualClock()
    const client = new QueryClient({ clock })
    let attempts = 0
    const mutation = client.mutation<number, void>({
      mutationFn: async () => {
        attempts++
        if (attempts < 2) throw new Error("retry")
        return attempts
      },
      retry: 2,
      retryDelay: () => 50,
    })
    const promise = mutation.mutate()
    await settle(clock, 3)
    expect(await promise).toBe(2)
  })
})

describe("infinite queries", () => {
  const options = {
    queryKey: ["pages"] as const,
    queryFn: async ({ pageParam }: { pageParam: number }) => ({ page: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (last: { page: number }) => (last.page < 3 ? last.page + 1 : undefined),
    getPreviousPageParam: (first: { page: number }) => (first.page > 0 ? first.page - 1 : undefined),
  }

  test("appends and prepends pages", async () => {
    const client = new QueryClient({ clock: createManualClock() })
    const infinite = createInfiniteQuery(client, options)
    await infinite.refetchAll()
    expect(infinite.data?.pages).toEqual([{ page: 0 }])
    await infinite.fetchNextPage()
    await infinite.fetchNextPage()
    expect(infinite.data?.pages).toEqual([{ page: 0 }, { page: 1 }, { page: 2 }])
    expect(infinite.pageInfo.hasNextPage).toBe(true)
    await infinite.fetchPreviousPage()
    expect(infinite.pageInfo.hasPreviousPage).toBe(false)
  })

  test("getPageInfo and trimPages", () => {
    const data = { pages: [0, 1, 2, 3], pageParams: [0, 1, 2, 3] }
    const info = getPageInfo(data, {
      getNextPageParam: (last: number) => last + 1,
      getPreviousPageParam: (first: number) => (first > 0 ? first - 1 : undefined),
    })
    expect(info.pages).toBe(4)
    expect(info.nextPageParam).toBe(4)
    expect(info.hasPreviousPage).toBe(false)
    const forward = trimPages(data, 2, "forward")
    expect(forward.pages).toEqual([2, 3])
    const backward = trimPages(data, 2, "backward")
    expect(backward.pages).toEqual([0, 1])
  })
})

describe("hydration", () => {
  test("dehydrates and hydrates queries", async () => {
    const source = new QueryClient({ clock: createManualClock() })
    const observer = source.query({ queryKey: ["hydrated"], queryFn: async () => ({ ok: true }) })
    await observer.fetch()
    const state = dehydrate(source)
    expect(state.queries.length).toBe(1)
    const serialized = serializeDehydratedState(state)
    const parsed = parseDehydratedState(serialized)
    const target = new QueryClient({ clock: createManualClock() })
    hydrate(target, parsed)
    expect(target.getQueryData<{ ok: boolean }>(["hydrated"])).toEqual({ ok: true })
    expect(() => parseDehydratedState("{}")).toThrow()
  })

  test("filters dehydrated queries", async () => {
    const client = new QueryClient({ clock: createManualClock() })
    await client.query({ queryKey: ["keep"], queryFn: async () => 1 }).fetch()
    await client.query({ queryKey: ["drop"], queryFn: async () => 2 }).fetch()
    const state = dehydrate(client, { shouldDehydrateQuery: (query) => query.queryKey[0] === "keep" })
    expect(state.queries.map((query) => query.queryKey[0])).toEqual(["keep"])
  })
})

describe("reactivity helpers", () => {
  test("atoms notify subscribers and skip equal writes", () => {
    const atom = createAtom(0)
    const seen: number[] = []
    const off = atom.subscribe((value) => seen.push(value))
    atom.set(1)
    atom.set(1)
    atom.set((previous) => previous + 1)
    expect(seen).toEqual([1, 2])
    expect(atom.listenerCount).toBe(1)
    off()
    expect(atom.listenerCount).toBe(0)
  })

  test("derived atoms recompute on source changes", () => {
    const a = createAtom(1)
    const b = createAtom(2)
    const total = deriveAtom([a, b], () => a.get() + b.get())
    const seen: number[] = []
    const off = total.subscribe((value) => seen.push(value))
    a.set(5)
    b.set(5)
    expect(seen).toEqual([7, 10])
    expect(total.get()).toBe(10)
    off()
  })

  test("focus and online managers", () => {
    const focusListeners: Array<() => void> = []
    const focus = new FocusManager({ addEventListener: (_type, listener) => focusListeners.push(listener) })
    const focused: boolean[] = []
    focus.subscribe((value) => focused.push(value))
    focus.setFocused(false)
    focus.setFocused(false)
    focus.setFocused(true)
    expect(focused).toEqual([false, true])

    const online = new OnlineManager()
    const states: boolean[] = []
    online.subscribe((value) => states.push(value))
    online.setOnline(false)
    expect(online.isOnline()).toBe(false)
    online.setOnline(true)
    expect(states).toEqual([false, true])
  })

  test("solid adapter exposes a subscribable resource", async () => {
    const client = new QueryClient({ clock: createManualClock() })
    const resource = createQuery(client, { queryKey: ["adapter"], queryFn: async () => "value" })
    const seen: string[] = []
    const disconnect = resource.connect()
    const unsubscribe = resource.atom.subscribe((result) => seen.push(String(result.data)))
    await flush()
    expect(resource.result.data).toBe("value")
    expect(seen).toContain("value")
    unsubscribe()
    disconnect()
    resource.dispose()
  })

  test("observer updates options and switches keys", async () => {
    const client = new QueryClient({ clock: createManualClock() })
    const observer = new QueryObserver(client, { queryKey: ["a"], queryFn: async () => "a" })
    await observer.fetch()
    observer.updateOptions({ queryKey: ["b"], queryFn: async () => "b" })
    await observer.fetch()
    expect(observer.getCurrentResult().data).toBe("b")
    expect(observer.getQuery().queryHash).toBe(hashQueryKey(["b"]))
  })
})
