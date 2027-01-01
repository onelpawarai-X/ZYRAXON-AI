// Copyright (c) 2027 onelpawarai. All rights reserved.

export type FileNodeType = "file" | "directory"
export type FileStatus = "added" | "modified" | "deleted" | "renamed" | "untracked" | "conflict" | "clean"

export interface FileNode {
  id: string
  name: string
  path: string
  type: FileNodeType
  parentId: string | null
  children: FileNode[]
  expanded: boolean
  status: FileStatus
  meta: Record<string, unknown>
}

export interface FileInput {
  path: string
  status?: FileStatus
  meta?: Record<string, unknown>
}

export interface FileRow {
  node: FileNode
  depth: number
  index: number
  isLast: boolean
  selected: boolean
  focused: boolean
}

export interface FileTreeOptions {
  expanded?: readonly string[]
  collapsed?: readonly string[]
  /** Sort directories before files and names alphabetically (default true). */
  sort?: boolean
  caseSensitive?: boolean
}

export interface SelectOptions {
  additive?: boolean
  range?: boolean
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" })

function compareNodes(a: FileNode, b: FileNode): number {
  if (a.type !== b.type) return a.type === "directory" ? -1 : 1
  return collator.compare(a.name, b.name)
}

/**
 * Path-keyed file tree with selection, search and keyboard navigation. All lookups
 * are O(1) via a path map, and rows are recomputed only when the visible set changes.
 */
export class FileTree {
  private nodes = new Map<string, FileNode>()
  private rootNodes: FileNode[] = []
  private selected = new Set<string>()
  private focusedPath: string | null = null
  private readonly options: FileTreeOptions
  private typeahead = ""
  private typeaheadAt = 0
  private listeners = new Set<(tree: FileTree) => void>()

  constructor(inputs: readonly (string | FileInput)[], options: FileTreeOptions = {}) {
    this.options = { sort: true, caseSensitive: false, ...options }
    for (const input of inputs) this.insert(typeof input === "string" ? { path: input } : input)
    for (const path of options.expanded ?? []) this.setExpanded(path, true)
    for (const path of options.collapsed ?? []) this.setExpanded(path, false)
  }

  get size(): number {
    return this.nodes.size
  }

  get roots(): FileNode[] {
    return this.rootNodes
  }

  get selectedPaths(): string[] {
    return [...this.selected]
  }

  get focused(): string | null {
    return this.focusedPath
  }

  get(path: string): FileNode | undefined {
    return this.nodes.get(normalizePath(path))
  }

  has(path: string): boolean {
    return this.nodes.has(normalizePath(path))
  }

  private ensureDirectory(path: string): FileNode {
    const normalized = normalizePath(path)
    const existing = this.nodes.get(normalized)
    if (existing) return existing
    const segments = normalized.split("/")
    const name = segments[segments.length - 1]!
    const parentPath = segments.slice(0, -1).join("/")
    const parent = parentPath ? this.ensureDirectory(parentPath) : null
    const node: FileNode = {
      id: normalized,
      name,
      path: normalized,
      type: "directory",
      parentId: parent?.id ?? null,
      children: [],
      expanded: false,
      status: "clean",
      meta: {},
    }
    this.nodes.set(normalized, node)
    if (parent) parent.children.push(node)
    else this.rootNodes.push(node)
    return node
  }

  insert(input: string | FileInput): FileNode {
    const entry = typeof input === "string" ? { path: input } : input
    const normalized = normalizePath(entry.path)
    const existing = this.nodes.get(normalized)
    if (existing) {
      if (entry.status) existing.status = entry.status
      if (entry.meta) existing.meta = { ...existing.meta, ...entry.meta }
      return existing
    }
    const segments = normalized.split("/")
    const name = segments[segments.length - 1]!
    const parentPath = segments.slice(0, -1).join("/")
    const parent = parentPath ? this.ensureDirectory(parentPath) : null
    const node: FileNode = {
      id: normalized,
      name,
      path: normalized,
      type: "file",
      parentId: parent?.id ?? null,
      children: [],
      expanded: false,
      status: entry.status ?? "clean",
      meta: entry.meta ?? {},
    }
    this.nodes.set(normalized, node)
    if (parent) parent.children.push(node)
    else this.rootNodes.push(node)
    if (this.options.sort !== false) this.sortTree()
    this.emit()
    return node
  }

  remove(path: string): string[] {
    const normalized = normalizePath(path)
    const node = this.nodes.get(normalized)
    if (!node) return []
    const removed: string[] = []
    const collect = (target: FileNode): void => {
      removed.push(target.path)
      for (const child of target.children) collect(child)
    }
    collect(node)
    if (node.parentId) {
      const parent = this.nodes.get(node.parentId)
      if (parent) parent.children = parent.children.filter((child) => child.path !== node.path)
    } else {
      this.rootNodes = this.rootNodes.filter((child) => child.path !== node.path)
    }
    for (const item of removed) {
      this.nodes.delete(item)
      this.selected.delete(item)
    }
    if (this.focusedPath && removed.includes(this.focusedPath)) this.focusedPath = null
    this.emit()
    return removed
  }

  rename(path: string, nextName: string): string {
    const node = this.get(path)
    if (!node) throw new Error(`Unknown path ${path}`)
    const parentPath = node.path.split("/").slice(0, -1).join("/")
    const nextPath = parentPath ? `${parentPath}/${nextName}` : nextName
    const moved = this.move(node.path, nextPath)
    return moved
  }

  /** Moves a node (and subtree) to a new path, updating descendants. */
  move(fromPath: string, toPath: string): string {
    const node = this.get(fromPath)
    if (!node) throw new Error(`Unknown path ${fromPath}`)
    const normalizedTarget = normalizePath(toPath)
    if (normalizedTarget === node.path) return node.path
    if (node.type === "directory" && normalizedTarget.startsWith(`${node.path}/`))
      throw new Error("Cannot move a directory into itself")

    const relocate = (current: FileNode, nextPath: string): void => {
      this.nodes.delete(current.path)
      current.path = nextPath
      current.id = nextPath
      current.name = nextPath.split("/").pop() ?? nextPath
      this.nodes.set(nextPath, current)
      for (const child of current.children) relocate(child, `${nextPath}/${child.name}`)
    }

    if (node.parentId) {
      const parent = this.nodes.get(node.parentId)
      if (parent) parent.children = parent.children.filter((child) => child !== node)
    } else {
      this.rootNodes = this.rootNodes.filter((child) => child !== node)
    }
    const parentPath = normalizedTarget.split("/").slice(0, -1).join("/")
    const parent = parentPath ? this.ensureDirectory(parentPath) : null
    relocate(node, normalizedTarget)
    node.parentId = parent?.id ?? null
    if (parent) parent.children.push(node)
    else this.rootNodes.push(node)
    if (this.options.sort !== false) this.sortTree()
    this.emit()
    return node.path
  }

  sortTree(): void {
    const sortRecursive = (nodes: FileNode[]): void => {
      nodes.sort(compareNodes)
      for (const node of nodes) if (node.children.length > 0) sortRecursive(node.children)
    }
    sortRecursive(this.rootNodes)
  }

  setExpanded(path: string, expanded: boolean): void {
    const node = this.get(path)
    if (!node) return
    node.expanded = expanded
    this.emit()
  }

  expand(path: string): void {
    this.setExpanded(path, true)
  }

  collapse(path: string): void {
    this.setExpanded(path, false)
  }

  toggle(path: string): void {
    const node = this.get(path)
    if (!node) return
    node.expanded = !node.expanded
    this.emit()
  }

  expandAll(): void {
    for (const node of this.nodes.values()) node.expanded = true
    this.emit()
  }

  collapseAll(): void {
    for (const node of this.nodes.values()) node.expanded = false
    this.emit()
  }

  visibleRows(): FileRow[] {
    const rows: FileRow[] = []
    const walk = (nodes: readonly FileNode[], depth: number): void => {
      nodes.forEach((node, index) => {
        rows.push({
          node,
          depth,
          index: rows.length,
          isLast: index === nodes.length - 1,
          selected: this.selected.has(node.path),
          focused: this.focusedPath === node.path,
        })
        if (node.type === "directory" && node.expanded) walk(node.children, depth + 1)
      })
    }
    walk(this.rootNodes, 0)
    return rows
  }

  /** Rows matching a query, keeping ancestors so matches stay reachable. */
  search(query: string): FileRow[] {
    const needle = this.options.caseSensitive ? query : query.toLowerCase()
    if (!needle) return this.visibleRows()
    const matches = new Set<string>()
    for (const node of this.nodes.values()) {
      const name = this.options.caseSensitive ? node.name : node.name.toLowerCase()
      if (name.includes(needle)) {
        matches.add(node.path)
        let parent = node.parentId
        while (parent) {
          matches.add(parent)
          parent = this.nodes.get(parent)?.parentId ?? null
        }
      }
    }
    const rows: FileRow[] = []
    const walk = (nodes: readonly FileNode[], depth: number): void => {
      nodes.forEach((node, index) => {
        if (!matches.has(node.path)) return
        rows.push({
          node,
          depth,
          index: rows.length,
          isLast: index === nodes.length - 1,
          selected: this.selected.has(node.path),
          focused: this.focusedPath === node.path,
        })
        if (node.type === "directory") walk(node.children, depth + 1)
      })
    }
    walk(this.rootNodes, 0)
    return rows
  }

  select(path: string, options: SelectOptions = {}): void {
    const node = this.get(path)
    if (!node) return
    if (options.range && this.focusedPath) {
      const rows = this.visibleRows()
      const from = rows.findIndex((row) => row.node.path === this.focusedPath)
      const to = rows.findIndex((row) => row.node.path === node.path)
      if (from !== -1 && to !== -1) {
        if (!options.additive) this.selected.clear()
        const [start, end] = from < to ? [from, to] : [to, from]
        for (let index = start; index <= end; index++) this.selected.add(rows[index]!.node.path)
        this.focusedPath = node.path
        this.emit()
        return
      }
    }
    if (!options.additive) this.selected.clear()
    if (options.additive && this.selected.has(node.path)) this.selected.delete(node.path)
    else this.selected.add(node.path)
    this.focusedPath = node.path
    this.emit()
  }

  clearSelection(): void {
    this.selected.clear()
    this.emit()
  }

  selectAll(): void {
    for (const node of this.nodes.values()) this.selected.add(node.path)
    this.emit()
  }

  focus(path: string): void {
    if (!this.get(path)) return
    this.focusedPath = path
    this.emit()
  }

  /** Keyboard navigation over visible rows; returns the new focused path. */
  handleKey(key: string, modifiers: { shift?: boolean; meta?: boolean; now?: number } = {}): string | null {
    const rows = this.visibleRows()
    if (rows.length === 0) return null
    let index = rows.findIndex((row) => row.node.path === this.focusedPath)
    if (index === -1) index = 0
    const current = rows[index]!.node
    switch (key) {
      case "ArrowDown":
        index = Math.min(rows.length - 1, index + 1)
        break
      case "ArrowUp":
        index = Math.max(0, index - 1)
        break
      case "Home":
        index = 0
        break
      case "End":
        index = rows.length - 1
        break
      case "ArrowRight":
        if (current.type === "directory" && !current.expanded) this.setExpanded(current.path, true)
        else if (current.type === "directory" && current.children.length > 0)
          index = Math.min(rows.length - 1, index + 1)
        break
      case "ArrowLeft":
        if (current.type === "directory" && current.expanded) this.setExpanded(current.path, false)
        else if (current.parentId) {
          const parentIndex = rows.findIndex((row) => row.node.path === current.parentId)
          if (parentIndex !== -1) index = parentIndex
        }
        break
      case "Enter":
        if (current.type === "directory") this.toggle(current.path)
        this.select(current.path, { additive: modifiers.meta })
        break
      default:
        return this.typeaheadKey(key, rows, modifiers.now)
    }
    const next = rows[index]!.node
    if (modifiers.shift) this.select(next.path, { range: true })
    else this.focus(next.path)
    return next.path
  }

  private typeaheadKey(key: string, rows: FileRow[], now = Date.now()): string | null {
    if (key.length !== 1) return this.focusedPath
    if (now - this.typeaheadAt > 500) this.typeahead = ""
    this.typeaheadAt = now
    this.typeahead += key.toLowerCase()
    const match = rows.find((row) => row.node.name.toLowerCase().startsWith(this.typeahead))
    if (!match) return this.focusedPath
    this.focus(match.node.path)
    return match.node.path
  }

  ancestors(path: string): FileNode[] {
    const output: FileNode[] = []
    let node = this.get(path)
    while (node?.parentId) {
      const parent = this.nodes.get(node.parentId)
      if (!parent) break
      output.unshift(parent)
      node = parent
    }
    return output
  }

  flatten(): FileNode[] {
    const output: FileNode[] = []
    const walk = (nodes: readonly FileNode[]): void => {
      for (const node of nodes) {
        output.push(node)
        walk(node.children)
      }
    }
    walk(this.rootNodes)
    return output
  }

  subscribe(listener: (tree: FileTree) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emit(): void {
    if (this.listeners.size === 0) return
    for (const listener of [...this.listeners]) listener(this)
  }

  toJSON(): Array<{ path: string; type: FileNodeType; status: FileStatus }> {
    return this.flatten().map((node) => ({ path: node.path, type: node.type, status: node.status }))
  }
}

function normalizePath(path: string): string {
  return path.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+/g, "/").replace(/\/$/, "")
}

export function buildFileTree(inputs: readonly (string | FileInput)[], options?: FileTreeOptions): FileTree {
  return new FileTree(inputs, options)
}

/** Groups paths by their top-level directory, handy for repo summaries. */
export function groupByTopLevel(tree: FileTree): Map<string, string[]> {
  const groups = new Map<string, string[]>()
  for (const node of tree.flatten()) {
    if (node.type !== "file") continue
    const top = node.path.split("/")[0] ?? node.path
    const list = groups.get(top) ?? []
    list.push(node.path)
    groups.set(top, list)
  }
  return groups
}

/** Counts files per status for badge rendering. */
export function statusCounts(tree: FileTree): Record<FileStatus, number> {
  const counts: Record<FileStatus, number> = {
    added: 0,
    modified: 0,
    deleted: 0,
    renamed: 0,
    untracked: 0,
    conflict: 0,
    clean: 0,
  }
  for (const node of tree.flatten()) if (node.type === "file") counts[node.status] += 1
  return counts
}

/** Path segments with cumulative prefixes, used for breadcrumbs. */
export function breadcrumbs(path: string): Array<{ name: string; path: string }> {
  const segments = normalizePath(path).split("/")
  const output: Array<{ name: string; path: string }> = []
  segments.forEach((segment, index) => output.push({ name: segment, path: segments.slice(0, index + 1).join("/") }))
  return output
}
