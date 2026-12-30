// Copyright (c) 2026 onelpawarai. All rights reserved.

import { createMemo, createSignal, untrack, type Accessor } from '@zyraxon-ai/own-reactive'

export type Dictionary = { [key: string]: string | Dictionary }
export type Params = Record<string, unknown>

const MISSING = Symbol('missing')

function isDictionary(value: unknown): value is Dictionary {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Look up a dot-path key in a nested dictionary. */
export function resolveKey(dict: Dictionary | undefined, key: string): string | undefined {
  if (!dict) return undefined
  if (typeof dict[key] === 'string') return dict[key] as string
  const segments = key.split('.')
  let cursor: Dictionary | string | undefined = dict
  for (const segment of segments) {
    if (typeof cursor !== 'object' || cursor === null) return undefined
    cursor = cursor[segment]
  }
  return typeof cursor === 'string' ? cursor : undefined
}

/** Flatten a nested dictionary into dot-path keys. */
export function flattenDictionary(dict: Dictionary, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(dict)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (typeof value === 'string') out[path] = value
    else Object.assign(out, flattenDictionary(value, path))
  }
  return out
}

function splitTopLevel(input: string, separator = ','): string[] {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < input.length; i++) {
    const char = input[i]
    if (char === '{') depth++
    else if (char === '}') depth--
    else if (char === separator && depth === 0) {
      parts.push(input.slice(start, i))
      start = i + 1
    }
  }
  parts.push(input.slice(start))
  return parts
}

function parseBranches(input: string): Record<string, string> {
  const branches: Record<string, string> = {}
  let i = 0
  while (i < input.length) {
    while (i < input.length && /\s/.test(input[i]!)) i++
    let selector = ''
    while (i < input.length && !/\s/.test(input[i]!) && input[i] !== '{') {
      selector += input[i]
      i++
    }
    while (i < input.length && /\s/.test(input[i]!)) i++
    if (input[i] !== '{') break
    let depth = 1
    let j = i + 1
    while (j < input.length && depth > 0) {
      if (input[j] === '{') depth++
      else if (input[j] === '}') depth--
      if (depth === 0) break
      j++
    }
    branches[selector] = input.slice(i + 1, j)
    i = j + 1
  }
  return branches
}

function formatValue(value: unknown, locale: string): string {
  if (value === undefined || value === null) return ''
  if (value instanceof Date) return new Intl.DateTimeFormat(locale).format(value)
  if (typeof value === 'number') return new Intl.NumberFormat(locale).format(value)
  return String(value)
}

function formatPlaceholder(inner: string, params: Params, locale: string): string {
  const parts = splitTopLevel(inner)
  const name = parts[0]!.trim()
  const value = params[name]
  if (parts.length === 1) {
    return value === undefined ? `{${inner}}` : formatValue(value, locale)
  }
  const type = parts[1]!.trim()
  const rest = parts.slice(2).join(',').trim()
  if (type === 'plural') {
    const count = Number(value)
    const branches = parseBranches(rest)
    const rule = new Intl.PluralRules(locale).select(count)
    // Exact matches (=0, =1, …) win over CLDR categories.
    const branch = branches[`=${count}`] ?? branches[rule] ?? branches.other ?? ''
    return formatMessage(branch, { ...params, '#': count }, locale)
  }
  if (type === 'selectordinal') {
    const count = Number(value)
    const branches = parseBranches(rest)
    const rule = new Intl.PluralRules(locale, { type: 'ordinal' }).select(count)
    return formatMessage(branches[rule] ?? branches.other ?? '', { ...params, '#': count }, locale)
  }
  if (type === 'select') {
    const branches = parseBranches(rest)
    const branch = branches[String(value)] ?? branches.other ?? ''
    return formatMessage(branch, params, locale)
  }
  if (type === 'number') return new Intl.NumberFormat(locale).format(Number(value))
  if (type === 'date') return new Intl.DateTimeFormat(locale).format(new Date(value as any))
  if (type === 'time') {
    return new Intl.DateTimeFormat(locale, { timeStyle: 'short' }).format(new Date(value as any))
  }
  return formatValue(value, locale)
}

/** ICU-style message formatter: interpolation, plural, selectordinal and select. */
export function formatMessage(template: string, params: Params = {}, locale = 'en'): string {
  let out = ''
  let i = 0
  while (i < template.length) {
    const char = template[i]!
    if (char === '{') {
      let depth = 1
      let j = i + 1
      while (j < template.length && depth > 0) {
        if (template[j] === '{') depth++
        else if (template[j] === '}') depth--
        if (depth === 0) break
        j++
      }
      out += formatPlaceholder(template.slice(i + 1, j), params, locale)
      i = j + 1
      continue
    }
    if (char === '#' && params['#'] !== undefined) {
      out += String(params['#'])
      i++
      continue
    }
    out += char
    i++
  }
  return out
}

/** Interpolate `{name}` placeholders without ICU features. */
export function interpolate(template: string, params: Params = {}): string {
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    params[name] === undefined ? match : String(params[name]),
  )
}

export interface TranslatorOptions {
  dict: Dictionary
  locale?: string
  fallbackDict?: Dictionary
  fallbackLocale?: string
  onMissing?: (key: string, locale: string) => string
}

export interface Translator {
  (key: string, params?: Params): string
  has: (key: string) => boolean
  keys: () => string[]
  number: (value: number, options?: Intl.NumberFormatOptions) => string
  date: (value: Date | number, options?: Intl.DateTimeFormatOptions) => string
  relative: (value: number, unit: Intl.RelativeTimeFormatUnit) => string
  plural: (count: number) => Intl.LDMLPluralRule
}

/** Build a pure translator function from a dictionary (no reactivity needed). */
export function createTranslator(options: TranslatorOptions): Translator {
  const locale = options.locale ?? 'en'
  const flat = flattenDictionary(options.dict)
  const fallbackFlat = options.fallbackDict ? flattenDictionary(options.fallbackDict) : undefined
  const numberFormat = new Map<string, Intl.NumberFormat>()
  const dateFormat = new Map<string, Intl.DateTimeFormat>()

  const t = ((key: string, params?: Params) => {
    const template = flat[key] ?? fallbackFlat?.[key]
    if (template === undefined) {
      if (options.onMissing) return options.onMissing(key, locale)
      return key
    }
    return formatMessage(template, params, locale)
  }) as Translator

  t.has = (key) => flat[key] !== undefined || fallbackFlat?.[key] !== undefined
  t.keys = () => Object.keys(flat)
  t.number = (value, formatOptions) => {
    const cacheKey = JSON.stringify(formatOptions ?? {})
    let formatter = numberFormat.get(cacheKey)
    if (!formatter) {
      formatter = new Intl.NumberFormat(locale, formatOptions)
      numberFormat.set(cacheKey, formatter)
    }
    return formatter.format(value)
  }
  t.date = (value, formatOptions) => {
    const cacheKey = JSON.stringify(formatOptions ?? {})
    let formatter = dateFormat.get(cacheKey)
    if (!formatter) {
      formatter = new Intl.DateTimeFormat(locale, formatOptions)
      dateFormat.set(cacheKey, formatter)
    }
    return formatter.format(value)
  }
  t.relative = (value, unit) => new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(value, unit)
  t.plural = (count) => new Intl.PluralRules(locale).select(count)
  return t
}

export interface I18nOptions {
  dict: Dictionary | Accessor<Dictionary>
  locale?: string | Accessor<string>
  fallbackDict?: Dictionary | Accessor<Dictionary>
  fallbackLocale?: string
  onMissing?: (key: string, locale: string) => string
}

export interface I18n {
  t: (key: string, params?: Params) => string
  readonly dict: Accessor<Dictionary>
  readonly locale: Accessor<string>
  setLocale: (locale: string) => void
  setDict: (dict: Dictionary) => void
  has: (key: string) => boolean
  readonly keys: Accessor<string[]>
  readonly translator: Accessor<Translator>
}

const read = <T,>(value: T | Accessor<T>): T =>
  typeof value === 'function' ? (value as Accessor<T>)() : value

/**
 * Reactive i18n: switching locale or dictionary re-runs only the computations
 * that read a translation.
 */
export function createI18n(options: I18nOptions): I18n {
  const initialLocale = untrack(() => read(options.locale ?? 'en'))
  const [localeSignal, setLocaleSignal] = createSignal(initialLocale)
  const [dictSignal, setDictSignal] = createSignal<Dictionary>(untrack(() => read(options.dict)))
  // `setLocale` works even when the caller owns the locale signal.
  const [override, setOverride] = createSignal<string | null>(null)

  const dict = options.dict && typeof options.dict === 'function' ? (options.dict as Accessor<Dictionary>) : dictSignal
  const locale: Accessor<string> =
    options.locale && typeof options.locale === 'function'
      ? () => override() ?? (options.locale as Accessor<string>)()
      : localeSignal

  const translator = createMemo(() =>
    createTranslator({
      dict: dict(),
      locale: locale(),
      fallbackDict: options.fallbackDict ? read(options.fallbackDict) : undefined,
      fallbackLocale: options.fallbackLocale,
      onMissing: options.onMissing,
    }),
  )

  const keys = createMemo(() => translator().keys())

  return {
    t: (key, params) => translator()(key, params),
    get dict() {
      return dict
    },
    get locale() {
      return locale
    },
    setLocale: (next) => {
      if (options.locale && typeof options.locale === 'function') setOverride(next)
      else setLocaleSignal(next)
    },
    setDict: (next) => setDictSignal(next),
    has: (key) => translator().has(key),
    get keys() {
      return keys
    },
    get translator() {
      return translator
    },
  }
}

/** Translate with an explicit dictionary and locale (non-reactive helper). */
export function translate(
  dict: Dictionary,
  key: string,
  params?: Params,
  locale = 'en',
  fallbackDict?: Dictionary,
): string {
  const template = resolveKey(dict, key) ?? (fallbackDict ? resolveKey(fallbackDict, key) : undefined)
  if (template === undefined) return key
  return formatMessage(template, params, locale)
}

export { MISSING }
