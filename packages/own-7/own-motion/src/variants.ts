// Copyright (c) 2026 onelpawarai. All rights reserved.

import type { AnimateOptions, AnimatableValue } from "./animate.ts"

export interface VariantTransition extends Omit<AnimateOptions, "onUpdate" | "onComplete" | "scheduler" | "clock"> {}

export interface Variant {
  transition?: VariantTransition
  transitionEnd?: Record<string, VariantTransition>
  delayChildren?: number
  staggerChildren?: number
  staggerDirection?: 1 | -1
  when?: "beforeChildren" | "afterChildren"
  inherit?: boolean | Variant
  [key: string]: unknown
}

export type VariantLabels = string | readonly string[] | Variant | VariantResolver
export type VariantResolver = (custom: unknown, current: string | undefined) => Variant | string | undefined

export type Variants = Record<string, Variant | VariantResolver>

export interface ResolveVariantOptions {
  custom?: unknown
  current?: string
  variants?: Variants
  label?: VariantLabels
}

/** Resolves a label, array of labels, resolver function or inline variant into a plain variant. */
export function resolveVariant(options: ResolveVariantOptions): Variant | undefined {
  const { label, variants, custom, current } = options
  if (!label) return undefined
  if (typeof label === "string") return lookupVariant(label, variants, custom, current)
  if (Array.isArray(label)) {
    for (let i = label.length - 1; i >= 0; i--) {
      const resolved = lookupVariant(label[i] as string, variants, custom, current)
      if (resolved) return resolved
    }
    return undefined
  }
  if (typeof label === "function") {
    const result = (label as VariantResolver)(custom, current)
    if (typeof result === "string") return lookupVariant(result, variants, custom, current)
    return result ?? undefined
  }
  return label as Variant
}

function lookupVariant(
  label: string,
  variants: Variants | undefined,
  custom: unknown,
  current: string | undefined,
): Variant | undefined {
  const definition = variants?.[label]
  if (!definition) return undefined
  if (typeof definition === "function") {
    const resolved = definition(custom, current)
    if (typeof resolved === "string") return lookupVariant(resolved, variants, custom, current)
    return resolved ?? undefined
  }
  return definition
}

export interface VariantInheritance {
  parent?: Variant
  variant: Variant
}

/** Merges `inherit` chains so a child can reuse a parent's values. */
export function inheritVariant(variant: Variant, parent?: Variant): Variant {
  const inherit = (variant as Record<string, unknown>).inherit as boolean | Variant | undefined
  if (!inherit) return variant
  const base = typeof inherit === "object" ? inherit : parent
  if (!base) return variant
  const { inherit: _inherit, ...rest } = variant
  return { ...base, ...rest }
}

export function variantTargetValues(variant: Variant | undefined): Record<string, AnimatableValue> {
  const output: Record<string, AnimatableValue> = {}
  if (!variant) return output
  for (const [key, value] of Object.entries(variant)) {
    if (RESERVED.has(key)) continue
    if (typeof value === "number" || typeof value === "string") output[key] = value
  }
  return output
}

const RESERVED = new Set([
  "transition",
  "transitionEnd",
  "delayChildren",
  "staggerChildren",
  "staggerDirection",
  "when",
  "inherit",
  "onUpdate",
  "onComplete",
])

export interface Orchestration {
  when: "beforeChildren" | "afterChildren"
  delayChildren: number
  staggerChildren: number
  staggerDirection: 1 | -1
}

export function resolveOrchestration(variant: Variant | undefined): Orchestration {
  return {
    when: variant?.when ?? "beforeChildren",
    delayChildren: typeof variant?.delayChildren === "number" ? variant.delayChildren : 0,
    staggerChildren: typeof variant?.staggerChildren === "number" ? variant.staggerChildren : 0,
    staggerDirection: variant?.staggerDirection === -1 ? -1 : 1,
  }
}

export interface ChildSchedule {
  index: number
  delay: number
  parentDelay: number
  order: "child-first" | "parent-first"
}

/** Computes per-child delays for a variant tree, honouring stagger direction and `when`. */
export function scheduleChildren(orchestration: Orchestration, childCount: number): ChildSchedule[] {
  const schedule: ChildSchedule[] = []
  for (let index = 0; index < childCount; index++) {
    const position = orchestration.staggerDirection === -1 ? childCount - 1 - index : index
    schedule.push({
      index,
      delay: orchestration.delayChildren + orchestration.staggerChildren * position,
      parentDelay:
        orchestration.when === "afterChildren"
          ? orchestration.delayChildren + orchestration.staggerChildren * childCount
          : 0,
      order: orchestration.when === "afterChildren" ? "child-first" : "parent-first",
    })
  }
  return schedule
}

export interface VariantPlanStep {
  index: number
  delay: number
  values: Record<string, AnimatableValue>
  transition: VariantTransition | undefined
}

/** Flattens a parent variant and its children into an ordered animation plan. */
export function planVariantAnimation(
  parent: Variant | undefined,
  children: readonly (Variant | undefined)[],
): { parentStep: VariantPlanStep; childSteps: VariantPlanStep[] } {
  const orchestration = resolveOrchestration(parent)
  const schedule = scheduleChildren(orchestration, children.length)
  const parentTransition = parent?.transition
  const parentStep: VariantPlanStep = {
    index: -1,
    delay: orchestration.when === "afterChildren" ? (schedule[0]?.parentDelay ?? 0) : 0,
    values: variantTargetValues(parent),
    transition: parentTransition,
  }
  const childSteps = children.map((child, index) => {
    const entry = schedule[index]!
    const staggerDelay = entry.delay - orchestration.delayChildren
    return {
      index,
      delay: orchestration.when === "beforeChildren" ? entry.delay : staggerDelay,
      values: variantTargetValues(child),
      transition: child?.transition,
    }
  })
  return { parentStep, childSteps }
}

export function mergeTransitions(...transitions: Array<VariantTransition | undefined>): VariantTransition {
  return Object.assign({}, ...transitions.filter(Boolean)) as VariantTransition
}
