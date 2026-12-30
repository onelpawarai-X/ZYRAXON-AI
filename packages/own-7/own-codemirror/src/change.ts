// Copyright (c) 2026 onelpawarai. All rights reserved.

export interface Change {
  from: number
  to: number
  insert: string
}

export interface ChangeSpec {
  from: number
  to?: number
  insert?: string
}

export type Assoc = -1 | 1

interface Piece {
  text: string
  original: boolean
  origFrom: number
  origTo: number
}

function normalize(specs: readonly ChangeSpec[]): Change[] {
  const changes = specs
    .map((spec) => ({ from: spec.from, to: spec.to ?? spec.from, insert: spec.insert ?? "" }))
    .sort((a, b) => a.from - b.from || a.to - b.to)
  const merged: Change[] = []
  for (const change of changes) {
    if (change.from < 0 || change.to < change.from) throw new RangeError(`Invalid change ${change.from}-${change.to}`)
    const last = merged[merged.length - 1]
    if (last && change.from <= last.to) {
      if (change.to <= last.to) continue
      last.insert += change.insert
      last.to = change.to
    } else merged.push({ ...change })
  }
  return merged
}

/** Immutable set of non-overlapping changes with position mapping. */
export class ChangeSet {
  readonly changes: readonly Change[]
  private readonly lengthAfter: number

  private constructor(changes: readonly Change[], lengthAfter: number) {
    this.changes = changes
    this.lengthAfter = lengthAfter
  }

  static empty: ChangeSet = new ChangeSet([], 0)

  static of(specs: readonly ChangeSpec[] | ChangeSpec): ChangeSet {
    const list = Array.isArray(specs) ? specs : [specs as ChangeSpec]
    return new ChangeSet(normalize(list), 0)
  }

  get empty(): boolean {
    return this.changes.length === 0
  }

  get size(): number {
    return this.changes.length
  }

  /** Length delta applied by this set. */
  get delta(): number {
    return this.changes.reduce((total, change) => total + change.insert.length - (change.to - change.from), 0)
  }

  /** Resulting document length given an original length. */
  applyLength(originalLength: number): number {
    return originalLength + this.delta
  }

  get newLength(): number {
    return this.lengthAfter
  }

  apply(doc: string): string {
    let result = ""
    let cursor = 0
    for (const change of this.changes) {
      result += doc.slice(cursor, change.from) + change.insert
      cursor = change.to
    }
    return result + doc.slice(cursor)
  }

  mapPos(position: number, assoc: Assoc = 1): number {
    let offset = 0
    for (const change of this.changes) {
      if (position < change.from) break
      if (position > change.to) {
        offset += change.insert.length - (change.to - change.from)
        continue
      }
      return change.from + offset + (assoc < 0 ? 0 : change.insert.length)
    }
    return position + offset
  }

  /** Maps a position through the set while tracking which change touched it. */
  mapPosWithChange(position: number, assoc: Assoc = 1): { pos: number; change: Change | null } {
    let offset = 0
    for (const change of this.changes) {
      if (position < change.from) break
      if (position > change.to) {
        offset += change.insert.length - (change.to - change.from)
        continue
      }
      const pos = change.from + offset + (assoc < 0 ? 0 : change.insert.length)
      return { pos, change }
    }
    return { pos: position + offset, change: null }
  }

  invert(doc: string): ChangeSet {
    let offset = 0
    const inverted = this.changes.map((change) => {
      const from = change.from + offset
      const to = from + change.insert.length
      offset += change.insert.length - (change.to - change.from)
      return { from, to, insert: doc.slice(change.from, change.to) }
    })
    return new ChangeSet(normalize(inverted), 0)
  }

  /** Composes `this` with a later set, producing one set against the original doc. */
  compose(other: ChangeSet, originalLength: number): ChangeSet {
    if (this.empty) return other
    if (other.empty) return this
    const second = applyToPieces(applyToPieces(identityPieces(originalLength), this.changes), other.changes)
    return new ChangeSet(piecesToChanges(identityPieces(originalLength), second), 0)
  }

  /** Restricts the set to changes inside `[from, to)`. */
  slice(from: number, to: number): ChangeSet {
    return new ChangeSet(
      this.changes
        .filter((change) => change.from >= from && change.to <= to)
        .map((change) => ({ from: change.from - from, to: change.to - from, insert: change.insert })),
      0,
    )
  }

  /** Maps every change through an outer set (used when rebasing). */
  map(outer: ChangeSet): ChangeSet {
    return new ChangeSet(
      this.changes.map((change) => {
        const from = outer.mapPos(change.from, 1)
        const to = outer.mapPos(change.to, -1)
        return { from, to: Math.max(from, to), insert: change.insert }
      }),
      0,
    )
  }

  iterChanges(callback: (fromA: number, toA: number, fromB: number, toB: number, inserted: string) => void): void {
    let posA = 0
    let posB = 0
    for (const change of this.changes) {
      posB += change.from - posA
      callback(change.from, change.to, posB, posB + change.insert.length, change.insert)
      posA = change.to
      posB += change.insert.length
    }
  }

  toString(): string {
    return this.changes.map((change) => `${change.from}-${change.to}:${JSON.stringify(change.insert)}`).join(",")
  }
}

function identityPieces(length: number): Piece[] {
  return [{ text: "", original: true, origFrom: 0, origTo: length }]
}

function pieceLength(piece: Piece): number {
  return piece.original ? piece.origTo - piece.origFrom : piece.text.length
}

function slicePiece(piece: Piece, from: number, to: number): Piece {
  if (piece.original) return { text: "", original: true, origFrom: piece.origFrom + from, origTo: piece.origFrom + to }
  return { text: piece.text.slice(from, to), original: false, origFrom: piece.origFrom, origTo: piece.origTo }
}

function applyToPieces(pieces: readonly Piece[], changes: readonly Change[]): Piece[] {
  let result: Piece[] = [...pieces]
  let offset = 0
  for (const change of changes) {
    const from = change.from + offset
    const to = change.to + offset
    const next: Piece[] = []
    let inserted = false
    const insertAt = (position: number): void => {
      if (inserted || position < from) return
      inserted = true
      if (change.insert.length > 0) next.push({ text: change.insert, original: false, origFrom: from, origTo: from })
    }
    let position = 0
    for (const piece of result) {
      const length = pieceLength(piece)
      const start = position
      const end = position + length
      position = end
      if (end <= from) {
        next.push(piece)
        continue
      }
      if (start >= to) {
        insertAt(start)
        next.push(piece)
        continue
      }
      if (start < from) next.push(slicePiece(piece, 0, from - start))
      insertAt(Math.max(from, start))
      if (end > to) next.push(slicePiece(piece, to - start, length))
    }
    insertAt(position)
    result = next
    offset += change.insert.length - (change.to - change.from)
  }
  return result
}

function piecesToChanges(before: readonly Piece[], after: readonly Piece[]): Change[] {
  const length = before.reduce((total, piece) => total + pieceLength(piece), 0)
  const changes: Change[] = []
  let cursor = 0
  let pending: Change | null = null
  const flush = (): void => {
    if (!pending) return
    changes.push(pending)
    pending = null
  }
  for (const piece of after) {
    if (piece.original) {
      if (piece.origFrom > cursor) {
        if (!pending) pending = { from: cursor, to: piece.origFrom, insert: "" }
        else pending.to = Math.max(pending.to, piece.origFrom)
      }
      flush()
      cursor = Math.max(cursor, piece.origTo)
    } else if (!pending) {
      pending = { from: cursor, to: cursor, insert: piece.text }
    } else {
      pending.insert += piece.text
    }
  }
  if (cursor < length) {
    if (!pending) pending = { from: cursor, to: length, insert: "" }
    else pending.to = length
  }
  flush()
  return normalize(changes)
}
