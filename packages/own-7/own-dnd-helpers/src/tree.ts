// Copyright (c) 2027 onelpawarai. All rights reserved.

export interface TreeNode<T> {
  id: string
  data?: T
  children?: TreeNode<T>[]
}

export interface TreePathNode<T> {
  node: TreeNode<T>
  index: number
}

export type DropPosition = "before" | "after" | "inside"

export function createNode<T>(id: string, data?: T, children: TreeNode<T>[] = []): TreeNode<T> {
  return { id, data, children }
}

export function flattenTree<T>(
  nodes: readonly TreeNode<T>[],
  depth = 0,
): Array<{ node: TreeNode<T>; depth: number; parentId: string | null; index: number }> {
  const output: Array<{ node: TreeNode<T>; depth: number; parentId: string | null; index: number }> = []
  nodes.forEach((node, index) => {
    output.push({ node, depth, parentId: null, index })
    if (node.children && node.children.length > 0) {
      for (const child of flattenTree(node.children, depth + 1)) output.push({ ...child, parentId: node.id })
    }
  })
  return output
}

export function findNode<T>(nodes: readonly TreeNode<T>[], id: string): TreeNode<T> | undefined {
  for (const node of nodes) {
    if (node.id === id) return node
    const found = node.children ? findNode(node.children, id) : undefined
    if (found) return found
  }
  return undefined
}

/** Path from the root to the node, inclusive. */
export function findPath<T>(nodes: readonly TreeNode<T>[], id: string): TreePathNode<T>[] | null {
  for (let index = 0; index < nodes.length; index++) {
    const node = nodes[index]!
    if (node.id === id) return [{ node, index }]
    if (node.children) {
      const childPath = findPath(node.children, id)
      if (childPath) return [{ node, index }, ...childPath]
    }
  }
  return null
}

export function getParent<T>(nodes: readonly TreeNode<T>[], id: string): TreeNode<T> | null {
  const path = findPath(nodes, id)
  return path && path.length > 1 ? path[path.length - 2]!.node : null
}

export function isDescendant<T>(nodes: readonly TreeNode<T>[], ancestorId: string, candidateId: string): boolean {
  const ancestor = findNode(nodes, ancestorId)
  if (!ancestor || !ancestor.children) return false
  return findNode(ancestor.children, candidateId) !== undefined
}

export function walkTree<T>(
  nodes: readonly TreeNode<T>[],
  visit: (node: TreeNode<T>, depth: number, parent: TreeNode<T> | null) => void,
  depth = 0,
  parent: TreeNode<T> | null = null,
): void {
  for (const node of nodes) {
    visit(node, depth, parent)
    if (node.children) walkTree(node.children, visit, depth + 1, node)
  }
}

export function countNodes<T>(nodes: readonly TreeNode<T>[]): number {
  let count = 0
  walkTree(nodes, () => count++)
  return count
}

export function treeDepth<T>(nodes: readonly TreeNode<T>[]): number {
  let depth = 0
  walkTree(nodes, (_node, level) => {
    depth = Math.max(depth, level + 1)
  })
  return depth
}

export function insertNode<T>(
  nodes: readonly TreeNode<T>[],
  parentId: string | null,
  node: TreeNode<T>,
  index?: number,
): TreeNode<T>[] {
  const clone: TreeNode<T>[] = nodes.map((current) => ({
    ...current,
    children: current.children ? [...current.children] : [],
  }))
  if (parentId === null) {
    const position = index === undefined ? clone.length : Math.min(Math.max(0, index), clone.length)
    clone.splice(position, 0, node)
    return clone
  }
  const parent = findNode(clone, parentId)
  if (!parent) throw new Error(`Parent ${parentId} not found`)
  parent.children = parent.children ?? []
  const position = index === undefined ? parent.children.length : Math.min(Math.max(0, index), parent.children.length)
  parent.children.splice(position, 0, node)
  return clone
}

export function removeNode<T>(nodes: readonly TreeNode<T>[], id: string): TreeNode<T>[] {
  return nodes
    .filter((node) => node.id !== id)
    .map((node) => ({ ...node, children: node.children ? removeNode(node.children, id) : [] }))
}

export function updateNode<T>(
  nodes: readonly TreeNode<T>[],
  id: string,
  updater: (node: TreeNode<T>) => TreeNode<T>,
): TreeNode<T>[] {
  return nodes.map((node) => {
    if (node.id === id) return updater(node)
    return node.children ? { ...node, children: updateNode(node.children, id, updater) } : node
  })
}

/** Moves a node to a new parent/index, refusing to move a node into its own subtree. */
export function moveNode<T>(
  nodes: readonly TreeNode<T>[],
  id: string,
  parentId: string | null,
  index?: number,
): TreeNode<T>[] {
  if (parentId === id) throw new Error("Cannot move a node into itself")
  if (parentId && isDescendant(nodes, id, parentId)) throw new Error("Cannot move a node into its own descendant")
  const node = findNode(nodes, id)
  if (!node) throw new Error(`Node ${id} not found`)
  const without = removeNode(nodes, id)
  return insertNode(without, parentId, node, index)
}

/** Moves a node next to a target node, either before, after or inside it. */
export function moveNodeRelative<T>(
  nodes: readonly TreeNode<T>[],
  id: string,
  targetId: string,
  position: DropPosition,
): TreeNode<T>[] {
  if (id === targetId) return nodes as TreeNode<T>[]
  const path = findPath(nodes, targetId)
  if (!path) throw new Error(`Target ${targetId} not found`)
  if (position === "inside") return moveNode(nodes, id, targetId)
  const parentId = path.length > 1 ? path[path.length - 2]!.node.id : null
  const targetIndex = path[path.length - 1]!.index
  const movingIndexPath = findPath(nodes, id)
  const sameParent =
    movingIndexPath &&
    movingIndexPath.length === path.length &&
    (movingIndexPath[movingIndexPath.length - 2]?.node.id ?? null) === parentId
  const sourceIndex = movingIndexPath?.[movingIndexPath.length - 1]?.index ?? -1
  let insertIndex = position === "before" ? targetIndex : targetIndex + 1
  if (sameParent && sourceIndex < insertIndex) insertIndex -= 1
  return moveNode(nodes, id, parentId, insertIndex)
}

/** Computes the visible flat rows for a tree with collapsed nodes. */
export function visibleRows<T>(
  nodes: readonly TreeNode<T>[],
  collapsed: ReadonlySet<string>,
): Array<{ node: TreeNode<T>; depth: number; parentId: string | null; index: number; hasChildren: boolean }> {
  const rows: Array<{
    node: TreeNode<T>
    depth: number
    parentId: string | null
    index: number
    hasChildren: boolean
  }> = []
  const visit = (list: readonly TreeNode<T>[], depth: number, parentId: string | null): void => {
    list.forEach((node, index) => {
      const hasChildren = (node.children?.length ?? 0) > 0
      rows.push({ node, depth, parentId, index, hasChildren })
      if (hasChildren && !collapsed.has(node.id)) visit(node.children!, depth + 1, node.id)
    })
  }
  visit(nodes, 0, null)
  return rows
}

/** Filters a tree while keeping ancestors of matches. */
export function filterTree<T>(nodes: readonly TreeNode<T>[], predicate: (node: TreeNode<T>) => boolean): TreeNode<T>[] {
  const output: TreeNode<T>[] = []
  for (const node of nodes) {
    const children = node.children ? filterTree(node.children, predicate) : []
    if (predicate(node) || children.length > 0) output.push({ ...node, children })
  }
  return output
}
