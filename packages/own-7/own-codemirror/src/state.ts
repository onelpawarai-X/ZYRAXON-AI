// Copyright (c) 2027 onelpawarai. All rights reserved.

import { ChangeSet, type ChangeSpec, type Assoc } from "./change.ts"

export interface Line {
  number: number
  from: number
  to: number
  text: string
}

/** Immutable line-indexed document. */
export class Text {
  private readonly text: string
  private readonly starts: number[]

  constructor(text: string) {
    this.text = text
    const starts = [0]
    for (let index = 0; index < text.length; index++) if (text.charCodeAt(index) === 10) starts.push(index + 1)
    this.starts = starts
  }

  static of(text: string): Text {
    return new Text(text)
  }

  get length(): number {
    return this.text.length
  }

  get lines(): number {
    return this.starts.length
  }

  get lineBreak(): string {
    return this.text.includes("\r\n") ? "\r\n" : "\n"
  }

  toString(): string {
    return this.text
  }

  slice(from = 0, to = this.text.length): string {
    return this.text.slice(Math.max(0, from), Math.max(0, to))
  }

  line(number: number): Line {
    const index = Math.min(Math.max(1, number), this.lines) - 1
    const from = this.starts[index]!
    const rawTo = index + 1 < this.starts.length ? this.starts[index + 1]! - 1 : this.text.length
    const to = rawTo > from && this.text[rawTo - 1] === "\r" ? rawTo - 1 : rawTo
    return { number: index + 1, from, to, text: this.text.slice(from, to) }
  }

  lineAt(position: number): Line {
    let low = 0
    let high = this.starts.length - 1
    while (low < high) {
      const mid = (low + high + 1) >> 1
      if (this.starts[mid]! <= position) low = mid
      else high = mid - 1
    }
    return this.line(low + 1)
  }

  lineNumberAt(position: number): number {
    return this.lineAt(position).number
  }

  replace(from: number, to: number, insert: string): Text {
    return new Text(this.text.slice(0, from) + insert + this.text.slice(to))
  }

  append(other: Text | string): Text {
    return new Text(this.text + other.toString())
  }
}

export class SelectionRange {
  readonly anchor: number
  readonly head: number

  constructor(anchor: number, head: number) {
    this.anchor = Math.max(0, anchor)
    this.head = Math.max(0, head)
  }

  get from(): number {
    return Math.min(this.anchor, this.head)
  }

  get to(): number {
    return Math.max(this.anchor, this.head)
  }

  get empty(): boolean {
    return this.anchor === this.head
  }

  map(changes: ChangeSet, assoc: Assoc = 1): SelectionRange {
    if (this.empty) {
      const pos = changes.mapPos(this.head, assoc)
      return new SelectionRange(pos, pos)
    }
    return new SelectionRange(changes.mapPos(this.anchor, -1), changes.mapPos(this.head, 1))
  }

  eq(other: SelectionRange): boolean {
    return this.anchor === other.anchor && this.head === other.head
  }
}

export class EditorSelection {
  readonly ranges: readonly SelectionRange[]

  constructor(ranges: readonly SelectionRange[]) {
    if (ranges.length === 0) throw new RangeError("Selection needs at least one range")
    this.ranges = ranges
  }

  get main(): SelectionRange {
    return this.ranges[this.ranges.length - 1]!
  }

  static single(anchor: number, head = anchor): EditorSelection {
    return new EditorSelection([new SelectionRange(anchor, head)])
  }

  static cursor(position: number): EditorSelection {
    return EditorSelection.single(position, position)
  }

  static range(from: number, to: number): EditorSelection {
    return EditorSelection.single(from, to)
  }

  static create(ranges: ReadonlyArray<{ anchor: number; head: number }>): EditorSelection {
    return new EditorSelection(ranges.map((range) => new SelectionRange(range.anchor, range.head)))
  }

  map(changes: ChangeSet, assoc: Assoc = 1): EditorSelection {
    return new EditorSelection(this.ranges.map((range) => range.map(changes, assoc)))
  }

  eq(other: EditorSelection): boolean {
    return (
      this.ranges.length === other.ranges.length && this.ranges.every((range, index) => range.eq(other.ranges[index]!))
    )
  }
}

export type Extension = unknown

export interface FacetConfig<T, C = T> {
  combine?: (values: readonly T[]) => C
  default?: C
  static?: boolean
}

export class Facet<T, C = T> {
  readonly combine: (values: readonly T[]) => C
  readonly defaultValue: C | undefined
  private readonly isStatic: boolean

  private constructor(config: FacetConfig<T, C>) {
    this.combine = config.combine ?? ((values) => values[values.length - 1] as unknown as C)
    this.defaultValue = config.default
    this.isStatic = config.static ?? false
  }

  static define<T, C = T>(config: FacetConfig<T, C> = {}): Facet<T, C> {
    return new Facet<T, C>(config)
  }

  of(...values: T[]): Extension {
    return { facetProvider: this, values }
  }

  get static(): boolean {
    return this.isStatic
  }
}

export class StateEffect<T> {
  readonly value: T

  constructor(value: T) {
    this.value = value
  }

  static define<T>(): { of(value: T): StateEffect<T>; is(value: unknown): value is StateEffect<T> } {
    const effects = new WeakSet<StateEffect<T>>()
    const type = {
      of(value: T): StateEffect<T> {
        const effect = new StateEffect(value)
        effects.add(effect)
        return effect
      },
      is(value: unknown): value is StateEffect<T> {
        return value instanceof StateEffect && effects.has(value as StateEffect<T>)
      },
    }
    return type
  }
}

export class StateField<T> {
  readonly create: (state: EditorState) => T
  readonly updateFn: (value: T, transaction: Transaction) => T
  private constructor(config: { create: (state: EditorState) => T; update: (value: T, tr: Transaction) => T }) {
    this.create = config.create
    this.updateFn = config.update
  }

  static define<T>(config: {
    create: (state: EditorState) => T
    update: (value: T, tr: Transaction) => T
  }): StateField<T> {
    return new StateField<T>(config)
  }

  init(state: EditorState): T {
    return this.create(state)
  }

  update(value: T, transaction: Transaction): T {
    return this.updateFn(value, transaction)
  }
}

export class Compartment {
  private extension: Extension = []

  of(extension: Extension): Extension {
    this.extension = extension
    return { compartment: this, extension }
  }

  reconfigure(extension: Extension): StateEffect<{ compartment: Compartment; extension: Extension }> {
    this.extension = extension
    return StateEffect.define<{ compartment: Compartment; extension: Extension }>().of({ compartment: this, extension })
  }

  get current(): Extension {
    return this.extension
  }
}

export class Annotation<T> {
  readonly value: T

  constructor(value: T) {
    this.value = value
  }

  static define<T>(): { of(value: T): Annotation<T>; is(value: unknown): value is Annotation<T> } {
    const values = new WeakSet<Annotation<T>>()
    return {
      of(value: T): Annotation<T> {
        const annotation = new Annotation(value)
        values.add(annotation)
        return annotation
      },
      is(value: unknown): value is Annotation<T> {
        return value instanceof Annotation && values.has(value as Annotation<T>)
      },
    }
  }
}

export interface KeyBinding {
  key: string
  run: StateCommand
  shift?: StateCommand
  preventDefault?: boolean
  scope?: string
}

export type StateCommand = (target: { state: EditorState; dispatch: (transaction: TransactionSpec) => void }) => boolean

export interface TransactionFilter {
  filter: (transaction: Transaction) => TransactionSpec | readonly TransactionSpec[] | null
}

export interface TransactionExtender {
  extender: (transaction: Transaction) => TransactionSpec | null
}

export interface TransactionSpec {
  changes?: ChangeSet | ChangeSpec | readonly ChangeSpec[]
  selection?: EditorSelection
  effects?: StateEffect<any> | readonly StateEffect<any>[]
  annotations?: Annotation<any> | readonly Annotation<any>[]
  scrollIntoView?: boolean
  userEvent?: string
  sequential?: boolean
}

interface Configuration {
  fields: StateField<any>[]
  facetValues: Map<Facet<any, any>, any[]>
  filters: TransactionFilter[]
  extenders: TransactionExtender[]
  keymaps: KeyBinding[]
  compartments: Compartment[]
}

const tabSizeFacet = Facet.define<number>({ combine: (values) => values[0] ?? 4, default: 4 })
const readOnlyFacet = Facet.define<boolean>({ combine: (values) => values.some(Boolean), default: false })
const lineSeparatorFacet = Facet.define<string>({ combine: (values) => values[0] ?? "\n", default: "\n" })
const keymapFacet = Facet.define<KeyBinding, readonly KeyBinding[]>({ combine: (values) => values, default: [] })
const changeFilterFacet = Facet.define<
  { filter: (changes: ChangeSet) => ChangeSet },
  readonly { filter: (changes: ChangeSet) => ChangeSet }[]
>({ combine: (values) => values, default: [] })
const updateListenerFacet = Facet.define<
  (update: { state: EditorState; transactions: readonly Transaction[] }) => void,
  ReadonlyArray<(update: { state: EditorState; transactions: readonly Transaction[] }) => void>
>({ combine: (values) => values, default: [] })

export interface EditorStateConfig {
  doc?: string | Text
  selection?: EditorSelection
  extensions?: Extension | readonly Extension[]
}

export class EditorState {
  readonly doc: Text
  readonly selection: EditorSelection
  readonly tabSize: number
  readonly readOnly: boolean
  readonly lineBreak: string
  private readonly config: Configuration
  private readonly sourceExtension: Extension
  private readonly fieldValues: Map<StateField<any>, any>
  private readonly computedFacets = new Map<Facet<any, any>, unknown>()
  private listenerState: { lastTransactions: Transaction[] } = { lastTransactions: [] }

  private constructor(
    doc: Text,
    selection: EditorSelection,
    config: Configuration,
    fieldValues: Map<StateField<any>, any>,
    sourceExtension: Extension = [],
  ) {
    this.doc = doc
    this.selection = selection
    this.config = config
    this.sourceExtension = sourceExtension
    this.fieldValues = fieldValues
    this.tabSize = this.facet(tabSizeFacet)
    this.readOnly = this.facet(readOnlyFacet)
    this.lineBreak = this.facet(lineSeparatorFacet)
  }

  static create(config: EditorStateConfig = {}): EditorState {
    const built = buildConfiguration(config.extensions ?? [])
    const doc = typeof config.doc === "string" ? new Text(config.doc) : (config.doc ?? new Text(""))
    const selection = config.selection ?? EditorSelection.cursor(0)
    const fieldValues = new Map<StateField<any>, any>()
    const placeholder = new EditorState(doc, selection, built, fieldValues, config.extensions ?? [])
    for (const field of built.fields) fieldValues.set(field, field.init(placeholder))
    return new EditorState(doc, selection, built, fieldValues, config.extensions ?? [])
  }

  field<T>(field: StateField<T>, required = true): T | undefined {
    if (!this.fieldValues.has(field)) {
      if (required) throw new Error("State field is not part of this editor configuration")
      return undefined
    }
    return this.fieldValues.get(field) as T
  }

  facet<C>(facet: Facet<any, C>): C {
    if (this.computedFacets.has(facet)) return this.computedFacets.get(facet) as C
    const values = this.config.facetValues.get(facet) ?? []
    const combined = values.length > 0 ? facet.combine(values) : (facet.defaultValue as C)
    this.computedFacets.set(facet, combined)
    return combined
  }

  get keymaps(): readonly KeyBinding[] {
    return this.facet(keymapFacet)
  }

  get updateListeners(): ReadonlyArray<(update: { state: EditorState; transactions: readonly Transaction[] }) => void> {
    return this.facet(updateListenerFacet)
  }

  update(...specs: TransactionSpec[]): Transaction {
    let current: EditorState = this
    const transactions: Transaction[] = []
    for (const spec of specs) {
      const transaction = current.startTransaction(spec)
      current = transaction.state
      transactions.push(transaction)
    }
    current.listenerState = { lastTransactions: transactions }
    for (const listener of current.updateListeners) listener({ state: current, transactions })
    return transactions[transactions.length - 1]!
  }

  private startTransaction(spec: TransactionSpec): Transaction {
    const changes = spec.changes instanceof ChangeSet ? spec.changes : ChangeSet.of(spec.changes ?? [])
    const filtered = this.applyChangeFilters(changes)
    let effective: TransactionSpec = {
      changes: filtered,
      selection: spec.selection ?? this.selection.map(filtered),
      effects: spec.effects ? (Array.isArray(spec.effects) ? spec.effects : [spec.effects]) : [],
      annotations: spec.annotations ? (Array.isArray(spec.annotations) ? spec.annotations : [spec.annotations]) : [],
      scrollIntoView: spec.scrollIntoView ?? false,
      userEvent: spec.userEvent,
    }

    for (const filter of this.config.filters) {
      const draft = this.buildTransaction(effective)
      const result = filter.filter(draft)
      if (!result) continue
      const specs = Array.isArray(result) ? result : [result as TransactionSpec]
      for (const entry of specs) effective = mergeSpecs(effective, entry)
    }
    const draft = this.buildTransaction(effective)
    for (const extender of this.config.extenders) {
      const result = extender.extender(draft)
      if (result) effective = mergeSpecs(effective, result)
    }

    const finalTransaction = this.buildTransaction(effective)
    const reconfigured = finalTransaction.effects.some((effect) => {
      const value = effect.value as { compartment?: unknown } | null
      return Boolean(value && typeof value === "object" && "compartment" in value)
    })
    const nextConfig = reconfigured ? buildConfiguration(this.sourceExtension) : this.config
    const nextValues = new Map<StateField<any>, any>()
    for (const field of nextConfig.fields) {
      if (this.fieldValues.has(field))
        nextValues.set(field, field.update(this.fieldValues.get(field), finalTransaction))
      else nextValues.set(field, field.init(this))
    }
    const nextState = new EditorState(
      finalTransaction.newDoc,
      clampSelection(finalTransaction.selection, finalTransaction.newDoc.length),
      nextConfig,
      nextValues,
      this.sourceExtension,
    )
    finalTransaction.finish(nextState)
    return finalTransaction
  }

  private buildTransaction(spec: TransactionSpec): Transaction {
    const changes = spec.changes instanceof ChangeSet ? spec.changes : ChangeSet.of(spec.changes ?? [])
    const newDoc = changes.empty ? this.doc : new Text(changes.apply(this.doc.toString()))
    const selection = clampSelection(spec.selection ?? this.selection.map(changes), newDoc.length)
    return new Transaction({
      startState: this,
      state: this,
      changes,
      newDoc,
      selection,
      effects: toArray(spec.effects),
      annotations: toArray(spec.annotations),
      scrollIntoView: spec.scrollIntoView ?? false,
      userEvent: spec.userEvent,
    })
  }

  private applyChangeFilters(changes: ChangeSet): ChangeSet {
    let result = changes
    for (const entry of this.facet(changeFilterFacet)) result = entry.filter(result)
    return result
  }

  toJSON(): { doc: string; selection: Array<{ anchor: number; head: number }> } {
    return {
      doc: this.doc.toString(),
      selection: this.selection.ranges.map((range) => ({ anchor: range.anchor, head: range.head })),
    }
  }

  get transactionCount(): number {
    return this.listenerState.lastTransactions.length
  }
}

function mergeSpecs(a: TransactionSpec, b: TransactionSpec): TransactionSpec {
  return {
    changes: b.changes ?? a.changes,
    selection: b.selection ?? a.selection,
    effects: [...toArray(a.effects), ...toArray(b.effects)],
    annotations: [...toArray(a.annotations), ...toArray(b.annotations)],
    scrollIntoView: b.scrollIntoView ?? a.scrollIntoView,
    userEvent: b.userEvent ?? a.userEvent,
  }
}

function toArray<T>(value: T | readonly T[] | undefined): T[] {
  if (value === undefined) return []
  return Array.isArray(value) ? [...(value as readonly T[])] : [value as T]
}

function clampSelection(selection: EditorSelection, length: number): EditorSelection {
  return new EditorSelection(
    selection.ranges.map((range) => new SelectionRange(Math.min(range.anchor, length), Math.min(range.head, length))),
  )
}

export interface TransactionInit {
  startState: EditorState
  state: EditorState
  changes: ChangeSet
  newDoc: Text
  selection: EditorSelection
  effects: StateEffect<any>[]
  annotations: Annotation<any>[]
  scrollIntoView: boolean
  userEvent?: string
}

export class Transaction {
  readonly startState: EditorState
  private currentState: EditorState
  readonly changes: ChangeSet
  readonly newDoc: Text
  readonly selection: EditorSelection
  readonly effects: readonly StateEffect<any>[]
  readonly annotations: readonly Annotation<any>[]
  readonly scrollIntoView: boolean
  readonly userEvent: string | undefined

  static addToHistory = Annotation.define<boolean>()
  static time = Annotation.define<number>()
  static userEvent = Annotation.define<string>()

  constructor(init: TransactionInit) {
    this.startState = init.startState
    this.currentState = init.state
    this.changes = init.changes
    this.newDoc = init.newDoc
    this.selection = init.selection
    this.effects = init.effects
    this.annotations = init.annotations
    this.scrollIntoView = init.scrollIntoView
    this.userEvent = init.userEvent
  }

  get state(): EditorState {
    return this.currentState
  }

  get docChanged(): boolean {
    return !this.changes.empty
  }

  finish(state: EditorState): void {
    this.currentState = state
  }

  annotation<T>(type: { is(value: unknown): value is Annotation<T> }): T | undefined {
    for (const annotation of this.annotations) if (type.is(annotation)) return annotation.value
    return undefined
  }

  effect<T>(type: { is(value: unknown): value is StateEffect<T> }): T | undefined {
    for (const effect of this.effects) if (type.is(effect)) return effect.value
    return undefined
  }
}

export function buildConfiguration(extension: Extension | readonly Extension[]): Configuration {
  const config: Configuration = {
    fields: [],
    facetValues: new Map(),
    filters: [],
    extenders: [],
    keymaps: [],
    compartments: [],
  }
  const visit = (value: unknown): void => {
    if (value === null || value === undefined || value === false) return
    if (Array.isArray(value)) {
      for (const entry of value) visit(entry)
      return
    }
    if (value instanceof StateField) {
      if (!config.fields.includes(value)) config.fields.push(value)
      return
    }
    if (value instanceof Compartment) {
      config.compartments.push(value)
      visit(value.current)
      return
    }
    if (typeof value === "object") {
      const record = value as Record<string, unknown>
      if ("compartment" in record && "extension" in record) {
        visit((record.compartment as Compartment).current)
        return
      }
      if ("facetProvider" in record && "values" in record) {
        const facet = record.facetProvider as Facet<any, any>
        const existing = config.facetValues.get(facet) ?? []
        config.facetValues.set(facet, [...existing, ...(record.values as any[])])
        return
      }
      if (typeof record.filter === "function") {
        config.filters.push(value as TransactionFilter)
        return
      }
      if (typeof record.extender === "function") {
        config.extenders.push(value as TransactionExtender)
        return
      }
      if (Array.isArray(record.keymap)) {
        config.keymaps.push(...(record.keymap as KeyBinding[]))
        return
      }
      if (Array.isArray(record.bindings)) {
        config.keymaps.push(...(record.bindings as KeyBinding[]))
      }
    }
  }
  visit(extension)
  return config
}

export const EditorStateFacets = {
  tabSize: tabSizeFacet,
  readOnly: readOnlyFacet,
  lineSeparator: lineSeparatorFacet,
  keymap: keymapFacet,
  changeFilter: changeFilterFacet,
  updateListener: updateListenerFacet,
}

export const EditorStateConfigFacets = EditorStateFacets

export function editorStateFacet<T, C>(facet: Facet<T, C>, value: T): Extension {
  return facet.of(value)
}

export function transactionFilter(filter: TransactionFilter["filter"]): Extension {
  return { filter }
}

export function transactionExtender(extender: TransactionExtender["extender"]): Extension {
  return { extender }
}

export function changeFilter(filter: (changes: ChangeSet) => ChangeSet): Extension {
  return { facetProvider: changeFilterFacet, values: [{ filter }] }
}

export function updateListener(
  listener: (update: { state: EditorState; transactions: readonly Transaction[] }) => void,
): Extension {
  return { facetProvider: updateListenerFacet, values: [listener] }
}
