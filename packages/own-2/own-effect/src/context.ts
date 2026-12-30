// Copyright (c) 2026 onelpawarai. All rights reserved.

import { Exit } from "./core.ts"
import { service } from "./effect.ts"
import type { Context, Effect, Layer as LayerType, RuntimeContext, Tag } from "./types.ts"

export const emptyContext: Context<never> = { map: new Map(), _A: () => undefined as never }

export function makeContext<A>(entries: Iterable<readonly [unknown, unknown]>): Context<A> {
  return { map: new Map(entries), _A: () => undefined as unknown as A }
}

export function mergeContexts<A, B>(left: Context<A>, right: Context<B>): Context<A | B> {
  return makeContext([...left.map, ...right.map])
}

/** Service tag; the key doubles as the DI token. */
export function Tag<I, S>(key: string): Tag<I, S> {
  return {
    key,
    _I: () => undefined as unknown as I,
    _S: () => undefined as unknown as S,
    of(service: S): Context<I> {
      return makeContext([[key, service]])
    },
  }
}

export type LayerBuilder<A, E = never> = (ctx: RuntimeContext) => Promise<Exit<Context<A>, E>>

export function layerOf<A, E = never>(build: LayerBuilder<A, E>): LayerType<A, E, never> {
  return { _tag: "Layer", _A: () => undefined as unknown as A, _E: () => undefined as unknown as E, _R: () => undefined as never, build }
}

export const Layer = {
  empty: layerOf(async () => Exit.succeed(emptyContext as Context<never>)),

  succeed<I, S>(tag: Tag<I, S>, service: S): LayerType<I, never, never> {
    return layerOf(async () => Exit.succeed(tag.of(service) as Context<I>))
  },

  effect<I, S, E = never, R = never>(tag: Tag<I, S>, effect: Effect<S, E, R>): LayerType<I, E, R> {
    return layerOf(async (ctx) => {
      const exit = await effect.run(ctx)
      if (!Exit.isSuccess(exit)) return exit as Exit<Context<I>, E>
      return Exit.succeed(tag.of(exit.value) as Context<I>)
    })
  },

  fromEffect<A, E = never, R = never>(effect: Effect<Context<A>, E, R>): LayerType<A, E, R> {
    return layerOf((ctx) => effect.run(ctx))
  },

  fromContext<A>(context: Context<A>): LayerType<A, never, never> {
    return layerOf(async () => Exit.succeed(context))
  },

  merge<A, E, R, B, E2, R2>(left: LayerType<A, E, R>, right: LayerType<B, E2, R2>): LayerType<A & B, E | E2, R | R2> {
    return layerOf(async (ctx) => {
      const leftExit = await left.build(ctx)
      if (!Exit.isSuccess(leftExit)) return leftExit as Exit<Context<A & B>, E | E2>
      const rightExit = await right.build(ctx)
      if (!Exit.isSuccess(rightExit)) return rightExit as Exit<Context<A & B>, E | E2>
      return Exit.succeed(mergeContexts(leftExit.value, rightExit.value) as Context<A & B>)
    })
  },

  mergeAll<A, E, R>(...layers: LayerType<any, E, R>[]): LayerType<A, E, R> {
    return layers.reduce<LayerType<any, E, R>>((acc, layer) => Layer.merge(acc, layer), Layer.empty as LayerType<any, E, R>)
  },

  /** Feeds this layer's output into `that`'s requirements, keeping only `A`. */
  provide<A, E, R, B, E2>(self: LayerType<A, E, R>, that: LayerType<B, E2, A>): LayerType<A, E | E2, R> {
    return layerOf(async (ctx) => {
      const provided = await self.build(ctx)
      if (!Exit.isSuccess(provided)) return provided as Exit<Context<A>, E | E2>
      const services = new Map(ctx.services)
      for (const [key, value] of provided.value.map) services.set(key, value)
      const built = await that.build({ ...ctx, services })
      if (!Exit.isSuccess(built)) return built as Exit<Context<A>, E | E2>
      return Exit.succeed(mergeContexts(provided.value, built.value) as Context<A>)
    })
  },

  /** Like `provide`, but the resulting context keeps both layers. */
  provideMerge<A, E, R, B, E2>(self: LayerType<A, E, R>, that: LayerType<B, E2, A>): LayerType<A & B, E | E2, R> {
    return layerOf(async (ctx) => {
      const provided = await self.build(ctx)
      if (!Exit.isSuccess(provided)) return provided as Exit<Context<A & B>, E | E2>
      const services = new Map(ctx.services)
      for (const [key, value] of provided.value.map) services.set(key, value)
      const built = await that.build({ ...ctx, services })
      if (!Exit.isSuccess(built)) return built as Exit<Context<A & B>, E | E2>
      return Exit.succeed(mergeContexts(provided.value, built.value) as Context<A & B>)
    })
  },

  scoped<A, E = never, R = never>(f: (scope: import("./types.ts").Scope) => Effect<Context<A>, E, R>): LayerType<A, E, R> {
    return layerOf((ctx) =>
      f({
        closed: false,
        addFinalizer() {},
        async close() {},
      }).run(ctx),
    )
  },

  /** Runs a layer and returns the populated context. */
  async build<A, E, R>(layer: LayerType<A, E, R>, ctx: RuntimeContext): Promise<Exit<Context<A>, E>> {
    return layer.build(ctx)
  },
}

export const serviceOptionFrom = <I, S>(tag: Tag<I, S>, ctx: RuntimeContext) => ctx.services.get(tag.key) as S | undefined

export const requireService = <I, S>(tag: Tag<I, S>) => service(tag)
