// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { FileTree, breadcrumbs, buildFileTree, groupByTopLevel, statusCounts } from "../src/index.ts"

const paths = ["src/index.ts", "src/app.tsx", "src/components/Button.tsx", "README.md", "package.json"]

describe("FileTree", () => {
  test("builds implicit directories and sorts", () => {
    const tree = buildFileTree(paths)
    expect(tree.size).toBe(7)
    const roots = tree.roots.map((node) => node.name)
    expect(roots[0]).toBe("src")
    expect(tree.get("src")!.type).toBe("directory")
    expect(tree.get("src/components")!.type).toBe("directory")
    expect(tree.get("src/components/Button.tsx")!.name).toBe("Button.tsx")
  })

  test("inserts with status and metadata", () => {
    const tree = new FileTree([])
    const node = tree.insert({ path: "docs/guide.md", status: "added", meta: { size: 10 } })
    expect(node.type).toBe("file")
    expect(tree.get("docs")!.type).toBe("directory")
    expect(statusCounts(tree).added).toBe(1)
    const again = tree.insert({ path: "docs/guide.md", status: "modified" })
    expect(again.status).toBe("modified")
    expect(again.meta.size).toBe(10)
  })

  test("expand and collapse control visible rows", () => {
    const tree = buildFileTree(paths)
    expect(tree.visibleRows().map((row) => row.node.name)).toEqual(["src", "package.json", "README.md"])
    tree.expand("src")
    expect(tree.visibleRows().map((row) => row.node.name)).toContain("index.ts")
    tree.expandAll()
    expect(tree.visibleRows().length).toBe(7)
    tree.collapseAll()
    expect(tree.visibleRows().length).toBe(3)
    tree.toggle("src")
    expect(tree.get("src")!.expanded).toBe(true)
  })

  test("rows carry depth, selection and focus", () => {
    const tree = buildFileTree(paths, { expanded: ["src", "src/components"] })
    tree.select("src/index.ts")
    tree.focus("src/index.ts")
    const row = tree.visibleRows().find((entry) => entry.node.path === "src/index.ts")!
    expect(row.depth).toBe(1)
    expect(row.selected).toBe(true)
    expect(row.focused).toBe(true)
    expect(tree.selectedPaths).toEqual(["src/index.ts"])
  })

  test("range and additive selection", () => {
    const tree = buildFileTree(paths, { expanded: ["src"] })
    tree.focus("src/app.tsx")
    tree.select("src/app.tsx")
    tree.select("src/index.ts", { range: true })
    expect(tree.selectedPaths.sort()).toEqual(["src/app.tsx", "src/index.ts"])
    tree.select("README.md", { additive: true })
    expect(tree.selectedPaths).toContain("README.md")
    tree.select("README.md", { additive: true })
    expect(tree.selectedPaths).not.toContain("README.md")
    tree.selectAll()
    expect(tree.selectedPaths.length).toBe(tree.size)
    tree.clearSelection()
    expect(tree.selectedPaths).toEqual([])
  })

  test("search keeps ancestors of matches", () => {
    const tree = buildFileTree(paths)
    const rows = tree.search("button")
    expect(rows.map((row) => row.node.name)).toEqual(["src", "components", "Button.tsx"])
    expect(tree.search("").length).toBe(3)
    const insensitive = new FileTree(["A.ts", "b.ts"])
    expect(insensitive.search("a").map((row) => row.node.name)).toEqual(["A.ts"])
  })

  test("rename and move update descendants", () => {
    const tree = buildFileTree(paths)
    const moved = tree.rename("src/components", "ui")
    expect(moved).toBe("src/ui")
    expect(tree.get("src/ui/Button.tsx")).toBeDefined()
    expect(tree.get("src/components/Button.tsx")).toBeUndefined()
    expect(() => tree.rename("missing", "x")).toThrow()
    expect(() => tree.move("src/ui", "src/ui/nested")).toThrow(/itself/)
    tree.move("README.md", "docs/README.md")
    expect(tree.get("docs/README.md")).toBeDefined()
  })

  test("remove deletes subtrees", () => {
    const tree = buildFileTree(paths)
    const removed = tree.remove("src/components")
    expect(removed).toEqual(["src/components", "src/components/Button.tsx"])
    expect(tree.get("src/components")).toBeUndefined()
    expect(tree.remove("missing")).toEqual([])
  })

  test("keyboard navigation", () => {
    const tree = buildFileTree(paths, { expanded: ["src"] })
    tree.focus("src")
    expect(tree.handleKey("ArrowDown")).toBe("src/components")
    expect(tree.handleKey("ArrowUp")).toBe("src")
    expect(tree.handleKey("ArrowLeft")).toBe("src")
    expect(tree.get("src")!.expanded).toBe(false)
    expect(tree.handleKey("ArrowRight")).toBe("src")
    expect(tree.get("src")!.expanded).toBe(true)
    expect(tree.handleKey("ArrowRight")).toBe("src/components")
    expect(tree.handleKey("End")).toBe("README.md")
    expect(tree.handleKey("Home")).toBe("src")
    expect(tree.handleKey("Enter")).toBe("src")
    expect(tree.handleKey("p", { now: 1000 })).toBe("package.json")
    expect(tree.handleKey("ArrowDown", { shift: true })).toBeDefined()
    expect(tree.ancestors("src/index.ts").map((node) => node.path)).toEqual(["src"])
  })

  test("subscribers and serialisation", () => {
    const tree = buildFileTree(paths)
    const events: number[] = []
    const off = tree.subscribe((current) => events.push(current.size))
    tree.expand("src")
    expect(events.length).toBe(1)
    off()
    const json = tree.toJSON()
    expect(json.length).toBe(7)
    expect(json[0]!.type).toBe("directory")
  })

  test("grouping, breadcrumbs and helpers", () => {
    const tree = buildFileTree(paths)
    expect(groupByTopLevel(tree).get("src")!.length).toBe(3)
    expect(breadcrumbs("src/components/Button.tsx").map((crumb) => crumb.name)).toEqual([
      "src",
      "components",
      "Button.tsx",
    ])
  })
})
