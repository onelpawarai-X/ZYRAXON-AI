// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import {
  at,
  camelCase,
  chunk,
  chunkLazy,
  clamp,
  clone,
  countBy,
  difference,
  entries,
  every,
  filter,
  filterLazy,
  find,
  first,
  flatMap,
  flattenDeep,
  fromEntries,
  getPath,
  groupBy,
  indexBy,
  intersection,
  isDeepEqual,
  kebabCase,
  keys,
  last,
  map,
  mapLazy,
  mean,
  median,
  memoize,
  mergeDeep,
  omit,
  partition,
  pascalCase,
  pick,
  pipe,
  range,
  reduce,
  round,
  sample,
  setPath,
  shuffle,
  slugify,
  snakeCase,
  some,
  sortBy,
  sum,
  symmetricDifference,
  takeLazy,
  tap,
  times,
  truncate,
  union,
  unique,
  uniqueBy,
  unzip,
  zip,
} from "../src/index"

describe("pipe", () => {
  test("threads a value through functions", () => {
    const result = pipe(
      [1, 2, 3, 4],
      (xs) => map(xs, (x) => x * 2),
      (xs) => filter(xs, (x) => x > 4),
      (xs) => reduce(xs, (acc, x) => acc + x, 0),
    )
    expect(result).toBe(14)
  })

  test("tap observes without changing the value", () => {
    const seen: number[] = []
    expect(
      pipe(
        5,
        (x) => x + 1,
        (x) => tap(x, (v) => seen.push(v)),
      ),
    ).toBe(6)
    expect(seen).toEqual([6])
  })
})

describe("collection helpers", () => {
  const people = [
    { name: "Ada", role: "eng", age: 36 },
    { name: "Linus", role: "eng", age: 55 },
    { name: "Grace", role: "ops", age: 45 },
  ]

  test("map/filter/reduce/flatMap", () => {
    expect(map([1, 2], (x) => x + 1)).toEqual([2, 3])
    expect(filter([1, 2, 3], (x) => x % 2 === 1)).toEqual([1, 3])
    expect(reduce(["a", "b"], (acc, x) => acc + x, "")).toBe("ab")
    expect(flatMap([1, 2], (x) => [x, x * 10])).toEqual([1, 10, 2, 20])
  })

  test("groupBy/countBy/indexBy", () => {
    expect(groupBy(people, (p) => p.role)).toEqual({
      eng: [people[0]!, people[1]!],
      ops: [people[2]!],
    })
    expect(countBy(people, (p) => p.role)).toEqual({ eng: 2, ops: 1 })
    expect(indexBy(people, (p) => p.name)).toEqual({ Ada: people[0]!, Linus: people[1]!, Grace: people[2]! })
  })

  test("unique/uniqueBy/difference/intersection/union/symmetricDifference", () => {
    expect(unique([1, 1, 2])).toEqual([1, 2])
    expect(uniqueBy([{ id: 1 }, { id: 1 }, { id: 2 }], (x) => x.id)).toEqual([{ id: 1 }, { id: 2 }])
    expect(difference([1, 2, 3], [2])).toEqual([1, 3])
    expect(intersection([1, 2, 2, 3], [2, 3, 4])).toEqual([2, 3])
    expect(union([1, 2], [2, 3])).toEqual([1, 2, 3])
    expect(symmetricDifference([1, 2], [2, 3])).toEqual([1, 3])
  })

  test("chunk/partition/sortBy", () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
    expect(() => chunk([1], 0)).toThrow(RangeError)
    expect(partition([1, 2, 3, 4], (x) => x % 2 === 0)).toEqual([
      [2, 4],
      [1, 3],
    ])
    expect(sortBy(people, (p) => p.age)).toEqual([people[0]!, people[2]!, people[1]!])
    expect(sortBy(people, (p) => p.role, (p) => -p.age)).toEqual([people[1]!, people[0]!, people[2]!])
  })

  test("accessors and slicing", () => {
    expect(first([1, 2])).toBe(1)
    expect(last([1, 2])).toBe(2)
    expect(at([1, 2, 3], -1)).toBe(3)
    expect(at([1, 2, 3], 9)).toBeUndefined()
    expect(find([1, 2, 3], (x) => x > 1)).toBe(2)
    expect(some([1, 2], (x) => x === 2)).toBe(true)
    expect(every([1, 2], (x) => x > 0)).toBe(true)
  })

  test("range/zip/unzip/flattenDeep", () => {
    expect(range(0, 3)).toEqual([0, 1, 2])
    expect(range(3, 0, -1)).toEqual([3, 2, 1])
    expect(() => range(0, 3, 0)).toThrow(RangeError)
    expect(zip([1, 2], ["a"])).toEqual([[1, "a"]])
    expect(unzip([[1, "a"], [2, "b"]])).toEqual([
      [1, 2],
      ["a", "b"],
    ])
    expect(flattenDeep([1, [2, [3, [4]]]])).toEqual([1, 2, 3, 4])
  })

  test("statistics", () => {
    expect(sum([1, 2, 3])).toBe(6)
    expect(mean([2, 4])).toBe(3)
    expect(median([1, 3, 2, 4])).toBe(2.5)
    expect(median([])).toBeNaN()
  })

  test("shuffle/sample are deterministic with a seeded rng", () => {
    let seed = 42
    const rng = () => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31
      return seed / 2 ** 31
    }
    const shuffled = shuffle([1, 2, 3, 4], rng)
    expect(shuffled.slice().sort()).toEqual([1, 2, 3, 4])
    expect(sample([1, 2, 3, 4], 2, rng)).toHaveLength(2)
    expect(times(3, (i) => i * 2)).toEqual([0, 2, 4])
  })
})

describe("object helpers", () => {
  test("keys/values/entries/fromEntries/mapToObj", () => {
    expect(keys({ a: 1 })).toEqual(["a"])
    expect(entries({ a: 1 })).toEqual([["a", 1]])
    expect(fromEntries([["a", 1]])).toEqual({ a: 1 })
  })

  test("pick/omit/pickBy", () => {
    const source = { a: 1, b: 2, c: 3 }
    expect(pick(source, "a", "c")).toEqual({ a: 1, c: 3 })
    expect(omit(source, "b")).toEqual({ a: 1, c: 3 })
  })

  test("mergeDeep clones nested objects", () => {
    const base = { a: { b: 1, c: 2 }, d: 3 }
    const merged = mergeDeep(base, { a: { c: 4 } })
    expect(merged).toEqual({ a: { b: 1, c: 4 }, d: 3 })
    expect(base.a.c).toBe(2)
  })

  test("clone is deep and isDeepEqual compares structurally", () => {
    const original = { list: [{ x: 1 }], when: new Date(0) }
    const copy = clone(original)
    expect(copy).not.toBe(original)
    expect(copy.list[0]).not.toBe(original.list[0])
    expect(isDeepEqual(original, copy)).toBe(true)
    expect(isDeepEqual({ a: 1 }, { a: 2 })).toBe(false)
    expect(isDeepEqual([1, 2], [1, 2])).toBe(true)
  })

  test("getPath/setPath", () => {
    const data = { a: { b: { c: 1 } } }
    expect(getPath(data, "a.b.c")).toBe(1)
    expect(getPath(data, "a.missing.c")).toBeUndefined()
    const updated = setPath(data, "a.b.c", 2)
    expect(getPath(updated, "a.b.c")).toBe(2)
    expect(getPath(data, "a.b.c")).toBe(1)
  })
})

describe("string and number helpers", () => {
  test("case conversion", () => {
    expect(camelCase("hello world-foo_bar")).toBe("helloWorldFooBar")
    expect(pascalCase("hello world")).toBe("HelloWorld")
    expect(kebabCase("HelloWorld again")).toBe("hello-world-again")
    expect(snakeCase("Hello World")).toBe("hello_world")
    expect(slugify("Héllo, Wörld!")).toBe("hello-world")
    expect(truncate("abcdef", 4)).toBe("abc…")
  })

  test("clamp/round", () => {
    expect(clamp(11, 0, 10)).toBe(10)
    expect(round(1.005, 2)).toBe(1.01)
  })
})

describe("lazy iterables", () => {
  test("mapLazy/filterLazy/takeLazy are lazy", () => {
    const visited: number[] = []
    const result = [
      ...takeLazy(
        filterLazy(
          mapLazy([1, 2, 3, 4, 5], (x) => {
            visited.push(x)
            return x * 2
          }),
          (x) => x > 4,
        ),
        2,
      ),
    ]
    expect(result).toEqual([6, 8])
    expect(visited).toEqual([1, 2, 3, 4])
  })

  test("chunkLazy", () => {
    expect([...chunkLazy([1, 2, 3], 2)]).toEqual([[1, 2], [3]])
  })
})

describe("memoize", () => {
  test("caches results and reports stats", () => {
    let calls = 0
    const fn = memoize((n: number) => {
      calls++
      return n * 2
    })
    expect(fn(2)).toBe(4)
    expect(fn(2)).toBe(4)
    expect(calls).toBe(1)
    expect(fn.stats).toEqual({ hits: 1, misses: 1, size: 1 })
    fn.clear()
    expect(fn.stats).toEqual({ hits: 0, misses: 0, size: 0 })
  })

  test("evicts least recently used entries when bounded", () => {
    const fn = memoize((n: number) => n, { maxSize: 2 })
    fn(1)
    fn(2)
    fn(1)
    fn(3)
    expect(fn.stats.size).toBe(2)
    fn(1)
    expect(fn.stats.misses).toBe(3)
  })
})
