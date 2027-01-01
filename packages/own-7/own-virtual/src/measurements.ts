// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Binary indexed tree over item sizes. Point updates and prefix sums are O(log n),
 * which keeps measurement-heavy lists cheap compared with rebuilding prefix arrays.
 */
export class FenwickTree {
  private tree: Float64Array
  private values: Float64Array
  private length: number

  constructor(size: number) {
    this.length = Math.max(0, size)
    this.tree = new Float64Array(this.length + 1)
    this.values = new Float64Array(this.length)
  }

  get size(): number {
    return this.length
  }

  get(index: number): number {
    return this.values[index] ?? 0
  }

  /** Replaces one entry, propagating the delta through the tree. */
  set(index: number, value: number): void {
    if (index < 0 || index >= this.length) return
    const delta = value - this.values[index]!
    if (delta === 0) return
    this.values[index] = value
    this.updateTree(index, delta)
  }

  add(index: number, delta: number): void {
    if (index < 0 || index >= this.length || delta === 0) return
    this.values[index] = (this.values[index] ?? 0) + delta
    this.updateTree(index, delta)
  }

  private updateTree(index: number, delta: number): void {
    for (let i = index + 1; i <= this.length; i += i & -i) this.tree[i] = (this.tree[i] ?? 0) + delta
  }

  /** Sum of sizes in `[0, index)`. */
  prefixSum(index: number): number {
    let total = 0
    let i = Math.min(Math.max(index, 0), this.length)
    while (i > 0) {
      total += this.tree[i] ?? 0
      i -= i & -i
    }
    return total
  }

  total(): number {
    return this.prefixSum(this.length)
  }

  /** Largest index whose prefix sum is <= offset (clamped to the last item). */
  findIndex(offset: number): number {
    if (this.length === 0) return -1
    if (offset <= 0) return 0
    let index = 0
    let remaining = offset
    let bit = 1
    while (bit * 2 <= this.length) bit *= 2
    for (; bit > 0; bit >>= 1) {
      const next = index + bit
      if (next <= this.length) {
        const value = this.tree[next] ?? 0
        if (value <= remaining) {
          index = next
          remaining -= value
        }
      }
    }
    return Math.min(index, this.length - 1)
  }

  /** Rebuilds the tree from a full size array in O(n). */
  rebuild(sizes: ArrayLike<number>): void {
    this.length = sizes.length
    this.tree = new Float64Array(this.length + 1)
    this.values = new Float64Array(this.length)
    for (let i = 0; i < this.length; i++) {
      const value = sizes[i] ?? 0
      this.values[i] = value
      for (let j = i + 1; j <= this.length; j += j & -j) this.tree[j] = (this.tree[j] ?? 0) + value
    }
  }

  toArray(): number[] {
    return Array.from(this.values)
  }
}

/** Fenwick-backed collection of lane trees for masonry/grid layouts. */
export class LaneMeasurements {
  readonly lanes: FenwickTree[]
  private assignments = new Map<number, number>()

  constructor(
    private count: number,
    laneCount: number,
    private readonly estimate: (index: number) => number,
  ) {
    this.lanes = Array.from({ length: Math.max(1, laneCount) }, () => new FenwickTree(count))
  }

  get laneCount(): number {
    return this.lanes.length
  }

  laneOf(index: number): number {
    return this.assignments.get(index) ?? index % this.lanes.length
  }

  startOf(index: number): number {
    const lane = this.laneOf(index)
    return this.lanes[lane]!.prefixSum(index)
  }

  sizeOf(index: number): number {
    return this.lanes[this.laneOf(index)]!.get(index) || this.estimate(index)
  }

  total(): number {
    let total = 0
    for (const lane of this.lanes) total = Math.max(total, lane.total())
    return total
  }

  setSize(index: number, size: number): number {
    const lane = this.laneOf(index)
    const tree = this.lanes[lane]!
    const previous = tree.get(index)
    tree.set(index, size)
    return previous
  }

  indexAt(offset: number, lane: number): number {
    return this.lanes[lane]!.findIndex(offset)
  }
}
