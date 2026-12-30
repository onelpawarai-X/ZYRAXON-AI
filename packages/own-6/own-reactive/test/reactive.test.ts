// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import {
  batch,
  catchError,
  configureReactive,
  createAsync,
  createComputed,
  createContext,
  createDeferred,
  createEffect,
  createMemo,
  createMutable,
  createReaction,
  createResource,
  createRoot,
  createSelector,
  createSignal,
  createStore,
  createUniqueId,
  flushPendingInitial,
  from,
  indexArray,
  mapArray,
  mergeProps,
  observable,
  on,
  onCleanup,
  produce,
  provideContext,
  reactiveMetrics,
  reconcile,
  resetReactiveMetrics,
  setDevtoolsHook,
  splitProps,
  untrack,
  unwrap,
  useContext,
  type ReactiveEvent,
} from '../src/index.ts'

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

describe('signals', () => {
  test('reads, writes, updaters and equality', () => {
    const [count, setCount] = createSignal(0)
    expect(count()).toBe(0)
    setCount(5)
    expect(count()).toBe(5)
    setCount((prev) => prev + 1)
    expect(count()).toBe(6)

    let runs = 0
    createRoot(() => {
      createEffect(() => {
        count()
        runs++
      })
    })
    expect(runs).toBe(1)
    setCount(6)
    expect(runs).toBe(1)
    setCount(7)
    expect(runs).toBe(2)
  })

  test('custom equals and equals:false', () => {
    const [user, setUser] = createSignal({ id: 1, name: 'a' }, { equals: (a, b) => a.id === b.id })
    let runs = 0
    createRoot(() => createEffect(() => { user(); runs++ }))
    setUser({ id: 1, name: 'b' })
    expect(runs).toBe(1)
    setUser({ id: 2, name: 'b' })
    expect(runs).toBe(2)

    const [value, setValue] = createSignal(1, { equals: false })
    let forced = 0
    createRoot(() => createEffect(() => { value(); forced++ }))
    setValue(1)
    expect(forced).toBe(2)
  })
})

describe('memos', () => {
  test('cache and only recompute when dependencies change', () => {
    const [a, setA] = createSignal(1)
    const [b, setB] = createSignal(10)
    let runs = 0
    const sum = createMemo(() => {
      runs++
      return a() + b()
    })
    expect(sum()).toBe(11)
    expect(sum()).toBe(11)
    expect(runs).toBe(1)
    setA(2)
    expect(runs).toBe(1)
    expect(sum()).toBe(12)
    expect(runs).toBe(2)
    expect(b()).toBe(10)
  })

  test('diamond dependencies stay glitch-free and deduplicate effect runs', () => {
    const [source, setSource] = createSignal(1)
    const left = createMemo(() => source() * 2)
    const right = createMemo(() => source() * 3)
    const seen: number[][] = []
    let effectRuns = 0
    createRoot(() => {
      createEffect(() => {
        effectRuns++
        seen.push([left(), right()])
      })
    })
    setSource(2)
    expect(effectRuns).toBe(2)
    expect(seen.at(-1)).toEqual([4, 6])
  })

  test('unchanged memo output stops downstream effects', () => {
    const [count, setCount] = createSignal(1)
    const parity = createMemo(() => count() % 2)
    let runs = 0
    createRoot(() => createEffect(() => { parity(); runs++ }))
    expect(runs).toBe(1)
    setCount(3)
    expect(runs).toBe(1)
    setCount(4)
    expect(runs).toBe(2)
  })
})

describe('effects and owners', () => {
  test('cleanup runs before re-run and on dispose', () => {
    const [count, setCount] = createSignal(0)
    const log: string[] = []
    let dispose!: () => void
    createRoot((d) => {
      dispose = d
      createEffect(() => {
        const value = count()
        log.push(`run:${value}`)
        onCleanup(() => log.push(`cleanup:${value}`))
      })
    })
    setCount(1)
    expect(log).toEqual(['run:0', 'cleanup:0', 'run:1'])
    dispose()
    expect(log).toEqual(['run:0', 'cleanup:0', 'run:1', 'cleanup:1'])
    setCount(2)
    expect(log.length).toBe(4)
  })

  test('batching coalesces writes into one effect run', () => {
    const [a, setA] = createSignal(0)
    const [b, setB] = createSignal(0)
    const values: number[] = []
    createRoot(() => createEffect(() => values.push(a() + b())))
    batch(() => {
      setA(1)
      setB(2)
      setA(3)
    })
    expect(values).toEqual([0, 5])
  })

  test('nested batch flushes once', () => {
    const [value, setValue] = createSignal(0)
    let runs = 0
    createRoot(() => createEffect(() => { value(); runs++ }))
    batch(() => {
      batch(() => setValue(1))
      setValue(2)
    })
    expect(runs).toBe(2)
    expect(value()).toBe(2)
  })

  test('untrack breaks the dependency edge', () => {
    const [a, setA] = createSignal(0)
    const [b, setB] = createSignal(0)
    let runs = 0
    createRoot(() =>
      createEffect(() => {
        runs++
        a()
        untrack(() => b())
      }),
    )
    setB(1)
    expect(runs).toBe(1)
    setA(1)
    expect(runs).toBe(2)
  })

  test('deferred effects run on the microtask queue', () => {
    const [value, setValue] = createSignal(1)
    const seen: number[] = []
    createRoot(() => createEffect(() => seen.push(value()), { defer: true }))
    expect(seen).toEqual([])
    setValue(2)
    flushPendingInitial()
    expect(seen).toEqual([2])
  })

  test('contexts propagate through the owner tree', () => {
    const Theme = createContext('light', 'theme')
    const seen: string[] = []
    createRoot(() => {
      provideContext(Theme, 'dark')
      createEffect(() => seen.push(useContext(Theme)))
    })
    expect(seen).toEqual(['dark'])
    const Missing = createContext<string>(undefined, 'missing')
    expect(() => createRoot(() => useContext(Missing))).toThrow(/no provider/)
  })

  test('error boundaries catch descendant errors', () => {
    const [value, setValue] = createSignal(0)
    const errors: unknown[] = []
    createRoot(() => {
      catchError(
        () => {
          createEffect(() => {
            if (value() === 1) throw new Error('boom')
          })
        },
        (error) => errors.push(error),
      )
    })
    setValue(1)
    expect(errors.length).toBe(1)
    expect((errors[0] as Error).message).toBe('boom')
  })

  test('on() only reacts to listed dependencies', () => {
    const [a, setA] = createSignal(0)
    const [b, setB] = createSignal(0)
    const log: Array<[number, number]> = []
    createRoot(() =>
      createEffect(
        on(a, (value, prev) => {
          log.push([value, prev])
        }),
      ),
    )
    expect(log).toEqual([[0, undefined as unknown as number]])
    setB(1)
    expect(log).toEqual([[0, undefined as unknown as number]])
    setA(1)
    expect(log).toEqual([
      [0, undefined as unknown as number],
      [1, 0],
    ])
  })
})

describe('selectors and deferred values', () => {
  test('selector only notifies the key that changed', () => {
    const [selected, setSelected] = createSignal('a')
    const isSelected = createSelector(selected)
    const runs = { a: 0, b: 0 }
    createRoot(() => {
      createEffect(() => {
        isSelected('a')
        runs.a++
      })
      createEffect(() => {
        isSelected('b')
        runs.b++
      })
    })
    expect(runs).toEqual({ a: 1, b: 1 })
    setSelected('b')
    expect(runs).toEqual({ a: 2, b: 2 })
    setSelected('b')
    expect(runs).toEqual({ a: 2, b: 2 })
  })

  test('createDeferred updates after a microtask', async () => {
    const [value, setValue] = createSignal('a')
    const deferred = createDeferred(value)
    expect(deferred()).toBe('a')
    setValue('b')
    expect(deferred()).toBe('a')
    await tick()
    expect(deferred()).toBe('b')
  })

  test('createReaction invalidates once per change', () => {
    const [value, setValue] = createSignal(0)
    let invalidations = 0
    let track!: (fn: () => void) => void
    createRoot(() => {
      track = createReaction(() => invalidations++)
    })
    track(() => value())
    setValue(1)
    expect(invalidations).toBe(1)
    setValue(2)
    expect(invalidations).toBe(1)
  })
})

describe('store', () => {
  test('leaf writes only re-run leaf readers', () => {
    const [state, setState] = createStore({ user: { name: 'ada', age: 36 }, count: 0 })
    let nameRuns = 0
    let ageRuns = 0
    createRoot(() => {
      createEffect(() => {
        state.user.name
        nameRuns++
      })
      createEffect(() => {
        state.user.age
        ageRuns++
      })
    })
    setState('user', 'age', 37)
    expect(ageRuns).toBe(2)
    expect(nameRuns).toBe(1)
    expect(state.user.age).toBe(37)
  })

  test('path updates, updater functions and top-level merge', () => {
    const [state, setState] = createStore({ count: 0, nested: { a: 1 } })
    setState('count', (prev) => prev + 1)
    expect(state.count).toBe(1)
    setState({ count: 10 })
    expect(state.count).toBe(10)
    setState('nested', { a: 2 })
    expect(state.nested.a).toBe(2)
  })

  test('array mutators keep signals in sync', () => {
    const [state] = createStore({ list: [1, 2, 3] })
    const seen: number[] = []
    createRoot(() => createEffect(() => seen.push(state.list.length)))
    state.list.push(4)
    expect(state.list.length).toBe(4)
    expect(seen).toEqual([3, 4])
    state.list.splice(0, 2)
    expect([...state.list]).toEqual([3, 4])
    expect(seen.at(-1)).toBe(2)
  })

  test('produce mutates deeply through one notification', () => {
    const [state, setState] = createStore({ user: { tags: ['a'] }, version: 0 })
    let runs = 0
    createRoot(() => createEffect(() => { state.user.tags.length; runs++ }))
    setState(
      produce((draft) => {
        draft.user.tags.push('b')
        draft.version = 2
      }),
    )
    expect(state.user.tags).toEqual(['a', 'b'])
    expect(state.version).toBe(2)
    expect(runs).toBe(2)
  })

  test('reconcile preserves identity for keyed rows', () => {
    const [state, setState] = createStore({
      rows: [
        { id: 1, label: 'one' },
        { id: 2, label: 'two' },
      ],
    })
    const original = unwrap(state.rows[0]!)
    setState(
      'rows',
      reconcile(
        [
          { id: 2, label: 'two!' },
          { id: 1, label: 'one' },
        ],
        { key: 'id' },
      ),
    )
    expect(state.rows.map((row) => row.id)).toEqual([2, 1])
    expect(state.rows[1]!.label).toBe('one')
    expect(unwrap(state.rows[1]!)).toBe(original)
  })

  test('createMutable notifies on direct mutation', () => {
    const state = createMutable({ count: 0, nested: { value: 'a' } })
    const seen: number[] = []
    createRoot(() => createEffect(() => seen.push(state.count)))
    state.count = 1
    state.nested.value = 'b'
    expect(seen).toEqual([0, 1])
    expect(state.nested.value).toBe('b')
  })
})

describe('array helpers', () => {
  test('mapArray reuses rows when items are reordered', () => {
    const [list, setList] = createSignal(['a', 'b', 'c'])
    const mapped = mapArray(list, (item, index) => ({ item, index }))
    const first = mapped()
    setList(['c', 'a', 'b'])
    const second = mapped()
    expect(second.map((row) => row.item)).toEqual(['c', 'a', 'b'])
    const rowA = first.find((row) => row.item === 'a')!
    expect(second.find((row) => row.item === 'a')).toBe(rowA)
    expect(rowA.index()).toBe(1)
  })

  test('indexArray updates items in place', () => {
    const [list, setList] = createSignal([1, 2])
    const mapped = indexArray(list, (item, index) => ({ item, index }))
    const row = mapped()[0]!
    setList([9, 2])
    expect(mapped()[0]).toBe(row)
    expect(row.item()).toBe(9)
    expect(mapped().length).toBe(2)
  })
})

describe('resources', () => {
  test('resolves async data and tracks state', async () => {
    const [data, { refetch, mutate }] = createResource(async () => {
      await tick()
      return 42
    })
    expect(data.state).toBe('pending')
    expect(data.loading).toBe(true)
    await tick()
    await tick()
    expect(data()).toBe(42)
    expect(data.state).toBe('ready')
    expect(data.loading).toBe(false)
    mutate(7)
    expect(data()).toBe(7)
    refetch()
    await tick()
    await tick()
    expect(data()).toBe(42)
  })

  test('re-runs when the source changes and discards stale results', async () => {
    const [id, setId] = createSignal(1)
    const calls: number[] = []
    const [data] = createResource(id, async (source) => {
      calls.push(source)
      await tick()
      return `user:${source}`
    })
    await tick()
    await tick()
    expect(data()).toBe('user:1')
    setId(2)
    await tick()
    await tick()
    expect(calls).toEqual([1, 2])
    expect(data()).toBe('user:2')
  })

  test('captures errors', async () => {
    const [data] = createResource(async () => {
      await tick()
      throw new Error('nope')
    })
    await tick()
    await tick()
    expect(data.state).toBe('errored')
    expect((data.error as Error).message).toBe('nope')
  })

  test('aborts the previous request', () => {
    const [id, setId] = createSignal(1)
    const signals: AbortSignal[] = []
    createResource(id, async (_source, info) => {
      signals.push(info.signal)
      return info.signal
    })
    setId(2)
    expect(signals.length).toBe(2)
    expect(signals[0]!.aborted).toBe(true)
    expect(signals[1]!.aborted).toBe(false)
  })

  test('createAsync re-runs on dependency change', async () => {
    const [factor, setFactor] = createSignal(2)
    const doubled = createAsync(async () => {
      // Reads must happen before the first await to be tracked.
      const current = factor()
      await tick()
      return current * 2
    })
    await tick()
    await tick()
    expect(doubled()).toBe(4)
    setFactor(3)
    await tick()
    await tick()
    expect(doubled()).toBe(6)
  })
})

describe('interop', () => {
  test('from(promise) exposes a reactive accessor', async () => {
    const value = from(Promise.resolve('done'))
    expect(value()).toBeUndefined()
    await tick()
    expect(value()).toBe('done')
    expect(value.done).toBe(true)
  })

  test('from(async iterable) streams values', async () => {
    async function* source() {
      yield 1
      yield 2
    }
    const value = from(source())
    const seen: number[] = []
    createRoot(() =>
      createEffect(() => {
        const current = value()
        if (current !== undefined) seen.push(current)
      }),
    )
    await tick()
    expect(seen).toEqual([1, 2])
  })

  test('observable(accessor) notifies subscribers', () => {
    const [value, setValue] = createSignal(1)
    const stream = observable(value)
    const seen: number[] = []
    const subscription = stream.subscribe((next) => seen.push(next))
    setValue(2)
    expect(seen).toEqual([1, 2])
    subscription.unsubscribe()
    setValue(3)
    expect(seen).toEqual([1, 2])
    expect(subscription.closed).toBe(true)
  })
})

describe('props helpers', () => {
  test('mergeProps prefers later sources and stays reactive', () => {
    const [value, setValue] = createSignal('a')
    const props = mergeProps({ a: 1 }, { b: () => value() })
    expect(props.a).toBe(1)
    expect(props.b()).toBe('a')
    setValue('b')
    expect(props.b()).toBe('b')
  })

  test('splitProps partitions keys', () => {
    const props = { id: 'x', class: 'y', value: 3 }
    const [local, rest] = splitProps(props, ['id', 'class'])
    expect(local.id).toBe('x')
    expect(local.class).toBe('y')
    expect(rest.value).toBe(3)
    expect('id' in rest).toBe(false)
  })

  test('createUniqueId is stable within an owner', () => {
    const ids = createRoot(() => {
      const first = createUniqueId()
      const second = createUniqueId()
      return [first, second]
    })
    expect(ids[0]).toBe(ids[1])
    const other = createRoot(() => createUniqueId())
    expect(other).not.toBe(ids[0])
  })
})

describe('metrics, ssr and devtools', () => {
  test('counters track runtime activity', () => {
    resetReactiveMetrics()
    const [value, setValue] = createSignal(0)
    createRoot(() => createEffect(() => { value() }))
    setValue(1)
    const snapshot = reactiveMetrics()
    expect(snapshot.signals).toBeGreaterThan(0)
    expect(snapshot.effects).toBeGreaterThan(0)
    expect(snapshot.runs).toBeGreaterThan(0)
    expect(snapshot.batches).toBeGreaterThan(0)
  })

  test('devtools hook receives lifecycle events', () => {
    const events: ReactiveEvent[] = []
    setDevtoolsHook((event) => events.push(event))
    try {
      const [, setValue] = createSignal(0)
      setValue(1)
    } finally {
      setDevtoolsHook(null)
    }
    expect(events.some((event) => event.type === 'create')).toBe(true)
    expect(events.some((event) => event.type === 'update')).toBe(true)
  })

  test('effects are suppressed during SSR while memos still compute', () => {
    configureReactive({ ssr: true })
    try {
      const [value] = createSignal(3)
      let effectRuns = 0
      const memo = createMemo(() => value() * 2)
      createRoot(() => createEffect(() => { effectRuns++ }))
      expect(effectRuns).toBe(0)
      expect(memo()).toBe(6)
      let ssrEffectRuns = 0
      createRoot(() => createEffect(() => { ssrEffectRuns++ }, { ssr: true }))
      expect(ssrEffectRuns).toBe(1)
    } finally {
      configureReactive({ ssr: false })
    }
  })

  test('createComputed propagates without observers', () => {
    const [value, setValue] = createSignal(1)
    let doubled = 0
    createRoot(() => createComputed(() => { doubled = value() * 2 }))
    expect(doubled).toBe(2)
    setValue(4)
    expect(doubled).toBe(8)
  })
})
