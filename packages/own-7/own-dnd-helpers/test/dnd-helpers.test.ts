// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import {
  applySortableMove,
  arrayMove,
  clampIndex,
  countNodes,
  createNode,
  filterTree,
  findContainerOf,
  findNode,
  findPath,
  flattenContainers,
  flattenTree,
  getParent,
  insertAt,
  insertNode,
  isDescendant,
  moveBetweenContainers,
  moveInHierarchy,
  moveNode,
  moveNodeRelative,
  removeAt,
  removeNode,
  replaceAt,
  swap,
  toRows,
  treeDepth,
  updateNode,
  visibleRows,
  walkTree,
} from "../src/index.ts"

describe("collection helpers", () => {
  test("arrayMove and friends", () => {
    expect(arrayMove([1, 2, 3, 4], 0, 2)).toEqual([2, 3, 1, 4])
    expect(arrayMove([1, 2, 3], 2, 0)).toEqual([3, 1, 2])
    expect(arrayMove([1, 2, 3], 1, 1)).toEqual([1, 2, 3])
    expect(applySortableMove(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"])
    expect(insertAt([1, 3], 1, 2)).toEqual([1, 2, 3])
    expect(insertAt([1], 10, 2)).toEqual([1, 2])
    expect(removeAt([1, 2, 3], 1)).toEqual([1, 3])
    expect(replaceAt([1, 2, 3], 2, 9)).toEqual([1, 2, 9])
    expect(swap([1, 2, 3], 0, 2)).toEqual([3, 2, 1])
    expect(swap([1, 2], 5, 0)).toEqual([1, 2])
    expect(clampIndex(-1, 3)).toBe(0)
    expect(clampIndex(10, 3)).toBe(2)
    expect(clampIndex(0, 0)).toBe(0)
  })

  test("moves items between containers", () => {
    const containers = { todo: ["a", "b"], done: ["c"] }
    const next = moveBetweenContainers(containers, { container: "todo", index: 0 }, { container: "done", index: 1 })
    expect(next.todo).toEqual(["b"])
    expect(next.done).toEqual(["c", "a"])
    expect(containers.todo).toEqual(["a", "b"])
  })

  test("same-container moves adjust the destination index", () => {
    const containers = { list: ["a", "b", "c", "d"] }
    const next = moveBetweenContainers(containers, { container: "list", index: 0 }, { container: "list", index: 3 })
    expect(next.list).toEqual(["b", "c", "a", "d"])
    const backward = moveBetweenContainers(containers, { container: "list", index: 3 }, { container: "list", index: 1 })
    expect(backward.list).toEqual(["a", "d", "b", "c"])
  })

  test("rejects unknown containers and indices", () => {
    expect(() => moveBetweenContainers({ a: [1] }, { container: "a", index: 0 }, { container: "b", index: 0 })).toThrow(
      /Unknown container/,
    )
    expect(() => moveBetweenContainers({ a: [1] }, { container: "a", index: 5 }, { container: "a", index: 0 })).toThrow(
      /No item/,
    )
  })

  test("flattening and lookup", () => {
    const containers = { a: [1, 2], b: [3] }
    expect(flattenContainers(containers).map((entry) => `${entry.container}:${entry.index}`)).toEqual([
      "a:0",
      "a:1",
      "b:0",
    ])
    expect(flattenContainers(containers, ["b", "a"]).map((entry) => entry.container)).toEqual(["b", "a", "a"])
    expect(findContainerOf(containers, 1)).toBe("a")
    expect(findContainerOf(containers, 2)).toBeUndefined()
    expect(findContainerOf(containers, 9)).toBeUndefined()
    expect(toRows([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
  })

  test("hierarchy moves update parents", () => {
    const items = [
      { id: "a", parentId: null },
      { id: "b", parentId: null },
      { id: "c", parentId: "a" },
    ]
    const moved = moveInHierarchy(items, "c", null)
    expect(moved.find((item) => item.id === "c")!.parentId).toBeNull()
  })
})

describe("tree helpers", () => {
  const tree = [
    createNode("root", { name: "root" }, [
      createNode("child-1", { name: "c1" }, [createNode("grandchild", { name: "g" })]),
      createNode("child-2", { name: "c2" }),
    ]),
    createNode("other", { name: "other" }),
  ]

  test("flatten, count and depth", () => {
    expect(flattenTree(tree).map((row) => row.node.id)).toEqual(["root", "child-1", "grandchild", "child-2", "other"])
    expect(countNodes(tree)).toBe(5)
    expect(treeDepth(tree)).toBe(3)
    const visited: string[] = []
    walkTree(tree, (node, depth) => visited.push(`${node.id}:${depth}`))
    expect(visited).toContain("grandchild:2")
  })

  test("paths and parents", () => {
    expect(findPath(tree, "grandchild")!.map((entry) => entry.node.id)).toEqual(["root", "child-1", "grandchild"])
    expect(findPath(tree, "missing")).toBeNull()
    expect(getParent(tree, "grandchild")!.id).toBe("child-1")
    expect(getParent(tree, "root")).toBeNull()
    expect(isDescendant(tree, "root", "grandchild")).toBe(true)
    expect(isDescendant(tree, "child-2", "grandchild")).toBe(false)
    expect(findNode(tree, "other")!.data).toEqual({ name: "other" })
  })

  test("insert, remove and update nodes", () => {
    const withNew = insertNode(tree, "root", createNode("new", { name: "n" }))
    expect(findNode(withNew, "new")).toBeDefined()
    const removed = removeNode(withNew, "new")
    expect(findNode(removed, "new")).toBeUndefined()
    expect(findNode(tree, "new")).toBeUndefined()
    const updated = updateNode(tree, "other", (node) => ({ ...node, data: { name: "renamed" } }))
    expect(findNode(updated, "other")!.data).toEqual({ name: "renamed" })
    expect(() => insertNode(tree, "nope", createNode("x"))).toThrow()
  })

  test("moveNode guards against cycles", () => {
    const moved = moveNode(tree, "other", "root", 0)
    expect(findNode(moved, "root")!.children![0]!.id).toBe("other")
    expect(() => moveNode(tree, "root", "grandchild")).toThrow(/descendant/)
    expect(() => moveNode(tree, "root", "root")).toThrow(/itself/)
    expect(() => moveNode(tree, "missing", null)).toThrow(/not found/)
  })

  test("moveNodeRelative positions before/after/inside", () => {
    const before = moveNodeRelative(tree, "other", "child-1", "before")
    expect(findNode(before, "root")!.children!.map((node) => node.id)).toEqual(["other", "child-1", "child-2"])
    const after = moveNodeRelative(tree, "other", "child-2", "after")
    expect(findNode(after, "root")!.children!.map((node) => node.id)).toEqual(["child-1", "child-2", "other"])
    const inside = moveNodeRelative(tree, "other", "child-2", "inside")
    expect(findNode(inside, "child-2")!.children!.map((node) => node.id)).toEqual(["other"])
  })

  test("visible rows respect collapsed nodes", () => {
    const rows = visibleRows(tree, new Set(["root"]))
    expect(rows.map((row) => row.node.id)).toEqual(["root", "other"])
    expect(rows[0]!.hasChildren).toBe(true)
    expect(visibleRows(tree, new Set()).length).toBe(5)
  })

  test("filterTree keeps ancestors of matches", () => {
    const filtered = filterTree(tree, (node) => node.id === "grandchild")
    expect(filtered.map((node) => node.id)).toEqual(["root"])
    expect(filtered[0]!.children!.map((node) => node.id)).toEqual(["child-1"])
  })
})
