// Copyright (c) 2027 onelpawarai. All rights reserved.

/** Structured results, causes and small data types for the effect runtime. */

export type Option<A> = { readonly _tag: "Some"; readonly value: A } | { readonly _tag: "None" }

export const Option = {
  some<A>(value: A): Option<A> {
    return { _tag: "Some", value }
  },
  none: { _tag: "None" } as Option<never>,
  fromNullable<A>(value: A | null | undefined): Option<NonNullable<A>> {
    return value === null || value === undefined ? (Option.none as Option<never>) : Option.some(value as NonNullable<A>)
  },
  isSome<A>(option: Option<A>): option is { _tag: "Some"; value: A } {
    return option._tag === "Some"
  },
  isNone<A>(option: Option<A>): option is { _tag: "None" } {
    return option._tag === "None"
  },
  getOrElse<A, B>(option: Option<A>, fallback: () => B): A | B {
    return option._tag === "Some" ? option.value : fallback()
  },
  map<A, B>(option: Option<A>, f: (a: A) => B): Option<B> {
    return option._tag === "Some" ? Option.some(f(option.value)) : Option.none
  },
  match<A, B>(option: Option<A>, handlers: { onNone: () => B; onSome: (a: A) => B }): B {
    return option._tag === "Some" ? handlers.onSome(option.value) : handlers.onNone()
  },
}

export type Either<R, L> = { readonly _tag: "Right"; readonly right: R } | { readonly _tag: "Left"; readonly left: L }

export const Either = {
  right<R, L = never>(right: R): Either<R, L> {
    return { _tag: "Right", right }
  },
  left<L, R = never>(left: L): Either<R, L> {
    return { _tag: "Left", left }
  },
  isRight<R, L>(either: Either<R, L>): either is { _tag: "Right"; right: R } {
    return either._tag === "Right"
  },
  isLeft<R, L>(either: Either<R, L>): either is { _tag: "Left"; left: L } {
    return either._tag === "Left"
  },
  map<R, L, B>(either: Either<R, L>, f: (r: R) => B): Either<B, L> {
    return either._tag === "Right" ? Either.right(f(either.right)) : either
  },
  mapLeft<R, L, B>(either: Either<R, L>, f: (l: L) => B): Either<R, B> {
    return either._tag === "Left" ? Either.left(f(either.left)) : either
  },
  match<R, L, B>(either: Either<R, L>, handlers: { onLeft: (l: L) => B; onRight: (r: R) => B }): B {
    return either._tag === "Right" ? handlers.onRight(either.right) : handlers.onLeft(either.left)
  },
}

export type Cause<E> =
  | { readonly _tag: "Fail"; readonly error: E }
  | { readonly _tag: "Die"; readonly defect: unknown }
  | { readonly _tag: "Interrupt"; readonly fiberId: number }
  | { readonly _tag: "Sequential"; readonly left: Cause<unknown>; readonly right: Cause<unknown> }
  | { readonly _tag: "Parallel"; readonly left: Cause<unknown>; readonly right: Cause<unknown> }

export const Cause = {
  fail<E>(error: E): Cause<E> {
    return { _tag: "Fail", error }
  },
  die(defect: unknown): Cause<never> {
    return { _tag: "Die", defect }
  },
  interrupt(fiberId: number): Cause<never> {
    return { _tag: "Interrupt", fiberId }
  },
  sequential(left: Cause<unknown>, right: Cause<unknown>): Cause<never> {
    return { _tag: "Sequential", left, right }
  },
  parallel(left: Cause<unknown>, right: Cause<unknown>): Cause<never> {
    return { _tag: "Parallel", left, right }
  },
  isFailure<E>(cause: Cause<E>): boolean {
    return cause._tag !== "Interrupt"
  },
  failureOption<E>(cause: Cause<E>): Option<E> {
    if (cause._tag === "Fail") return Option.some(cause.error)
    if (cause._tag === "Sequential" || cause._tag === "Parallel") {
      const left = Cause.failureOption(cause.left as Cause<E>)
      return left._tag === "Some" ? left : Cause.failureOption(cause.right as Cause<E>)
    }
    return Option.none
  },
  defects(cause: Cause<never>): unknown[] {
    if (cause._tag === "Die") return [cause.defect]
    if (cause._tag === "Sequential" || cause._tag === "Parallel")
      return [...Cause.defects(cause.left as Cause<never>), ...Cause.defects(cause.right as Cause<never>)]
    return []
  },
  isInterrupted(cause: Cause<never>): boolean {
    if (cause._tag === "Interrupt") return true
    if (cause._tag === "Sequential" || cause._tag === "Parallel")
      return Cause.isInterrupted(cause.left as Cause<never>) || Cause.isInterrupted(cause.right as Cause<never>)
    return false
  },
  pretty<E>(cause: Cause<E>): string {
    switch (cause._tag) {
      case "Fail":
        return `Failure(${cause.error instanceof Error ? cause.error.message : JSON.stringify(cause.error)})`
      case "Die":
        return `Defect(${cause.defect instanceof Error ? cause.defect.message : String(cause.defect)})`
      case "Interrupt":
        return `Interrupt(#${cause.fiberId})`
      case "Sequential":
        return `${Cause.pretty(cause.left as Cause<E>)} then ${Cause.pretty(cause.right as Cause<E>)}`
      case "Parallel":
        return `${Cause.pretty(cause.left as Cause<E>)} + ${Cause.pretty(cause.right as Cause<E>)}`
    }
  },
}

export type Exit<A, E = never> =
  | { readonly _tag: "Success"; readonly value: A }
  | { readonly _tag: "Failure"; readonly cause: Cause<E> }

export const Exit = {
  succeed<A>(value: A): Exit<A, never> {
    return { _tag: "Success", value }
  },
  fail<E>(error: E): Exit<never, E> {
    return { _tag: "Failure", cause: Cause.fail(error) }
  },
  die(defect: unknown): Exit<never, never> {
    return { _tag: "Failure", cause: Cause.die(defect) }
  },
  interrupt(fiberId = -1): Exit<never, never> {
    return { _tag: "Failure", cause: Cause.interrupt(fiberId) }
  },
  isSuccess<A, E>(exit: Exit<A, E>): exit is { _tag: "Success"; value: A } {
    return exit._tag === "Success"
  },
  isFailure<A, E>(exit: Exit<A, E>): exit is { _tag: "Failure"; cause: Cause<E> } {
    return exit._tag === "Failure"
  },
  getOrElse<A, E, B>(exit: Exit<A, E>, fallback: () => B): A | B {
    return exit._tag === "Success" ? exit.value : fallback()
  },
  match<A, E, B>(exit: Exit<A, E>, handlers: { onFailure: (cause: Cause<E>) => B; onSuccess: (a: A) => B }): B {
    return exit._tag === "Success" ? handlers.onSuccess(exit.value) : handlers.onFailure(exit.cause)
  },
}

/** Immutable, index-safe collection used by the Stream API. */
export type Chunk<A> = ReadonlyArray<A>

export const Chunk = {
  empty: [] as Chunk<never>,
  of<A>(...values: A[]): Chunk<A> {
    return values
  },
  fromIterable<A>(iterable: Iterable<A>): Chunk<A> {
    return Array.from(iterable)
  },
  map<A, B>(chunk: Chunk<A>, f: (a: A, index: number) => B): Chunk<B> {
    return chunk.map(f)
  },
  filter<A>(chunk: Chunk<A>, predicate: (a: A) => boolean): Chunk<A> {
    return chunk.filter(predicate)
  },
  flatMap<A, B>(chunk: Chunk<A>, f: (a: A) => Chunk<B>): Chunk<B> {
    return chunk.flatMap(f)
  },
  head<A>(chunk: Chunk<A>): Option<A> {
    return chunk.length > 0 ? Option.some(chunk[0]!) : Option.none
  },
  unsafeGet<A>(chunk: Chunk<A>, index: number): A {
    return chunk[index]!
  },
  size(chunk: Chunk<unknown>): number {
    return chunk.length
  },
  concat<A>(left: Chunk<A>, right: Chunk<A>): Chunk<A> {
    return [...left, ...right]
  },
  toReadonlyArray<A>(chunk: Chunk<A>): ReadonlyArray<A> {
    return chunk
  },
}
