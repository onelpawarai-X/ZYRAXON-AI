// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import { createEffect, createRoot, createSignal } from '@zyraxon-ai/own-reactive'
import {
  createI18n,
  createTranslator,
  flattenDictionary,
  formatMessage,
  interpolate,
  resolveKey,
  translate,
} from '../src/index.ts'

const en = {
  greeting: 'Hello {name}!',
  nested: { deep: { value: 'found' } },
  items: '{count, plural, one {# item} other {# items}}',
  inbox: '{count, plural, =0 {No messages} one {# message} other {# messages}}',
  gender: '{gender, select, male {He} female {She} other {They}} replied',
  place: '{rank, selectordinal, one {#st} two {#nd} few {#rd} other {#th}} place',
  price: 'Total: {amount, number}',
}

const de = {
  greeting: 'Hallo {name}!',
  items: '{count, plural, one {# Artikel} other {# Artikel}}',
}

describe('formatMessage', () => {
  test('interpolates simple placeholders', () => {
    expect(formatMessage('Hello {name}!', { name: 'Ada' })).toBe('Hello Ada!')
    expect(formatMessage('Missing {name}!')).toBe('Missing {name}!')
  })

  test('handles plural rules', () => {
    expect(formatMessage(en.items, { count: 1 }, 'en')).toBe('1 item')
    expect(formatMessage(en.items, { count: 5 }, 'en')).toBe('5 items')
    expect(formatMessage(en.inbox, { count: 0 }, 'en')).toBe('No messages')
  })

  test('handles select', () => {
    expect(formatMessage(en.gender, { gender: 'female' }, 'en')).toBe('She replied')
    expect(formatMessage(en.gender, { gender: 'unknown' }, 'en')).toBe('They replied')
  })

  test('handles selectordinal', () => {
    expect(formatMessage(en.place, { rank: 1 }, 'en')).toBe('1st place')
    expect(formatMessage(en.place, { rank: 2 }, 'en')).toBe('2nd place')
    expect(formatMessage(en.place, { rank: 3 }, 'en')).toBe('3rd place')
    expect(formatMessage(en.place, { rank: 11 }, 'en')).toBe('11th place')
  })

  test('formats numbers with the locale', () => {
    expect(formatMessage(en.price, { amount: 1234.5 }, 'en-US')).toBe('Total: 1,234.5')
    expect(formatMessage(en.price, { amount: 1234.5 }, 'de-DE')).toBe('Total: 1.234,5')
  })

  test('interpolate only replaces simple params', () => {
    expect(interpolate('{a}-{b}', { a: 1 })).toBe('1-{b}')
  })
})

describe('dictionaries', () => {
  test('resolveKey and flattenDictionary', () => {
    expect(resolveKey(en, 'nested.deep.value')).toBe('found')
    expect(resolveKey(en, 'nope')).toBeUndefined()
    const flat = flattenDictionary(en)
    expect(flat['nested.deep.value']).toBe('found')
    expect(flat.greeting).toBe('Hello {name}!')
  })

  test('translate falls back to the fallback dictionary', () => {
    expect(translate(de, 'greeting', { name: 'Ada' }, 'de')).toBe('Hallo Ada!')
    expect(translate(de, 'nested.deep.value', undefined, 'de', en)).toBe('found')
    expect(translate(de, 'missing.key', undefined, 'de')).toBe('missing.key')
  })
})

describe('createTranslator', () => {
  test('exposes helpers and missing-key hooks', () => {
    const t = createTranslator({ dict: en, locale: 'en-US', onMissing: (key) => `!${key}` })
    expect(t('greeting', { name: 'Grace' })).toBe('Hello Grace!')
    expect(t.has('greeting')).toBe(true)
    expect(t.has('nope')).toBe(false)
    expect(t('nope')).toBe('!nope')
    expect(t.number(1000)).toBe('1,000')
    expect(t.date(new Date('2024-01-15T00:00:00Z'), { timeZone: 'UTC', dateStyle: 'short' })).toBe('1/15/24')
    expect(t.relative(-1, 'day')).toBe('yesterday')
    expect(t.plural(1)).toBe('one')
    expect(t.keys().length).toBeGreaterThan(3)
  })
})

describe('createI18n', () => {
  test('switches locale reactively', () => {
    const [locale, setLocale] = createSignal('en')
    const dictionaries: Record<string, typeof en> = { en, de: { ...en, ...de } }
    const i18n = createRoot(() => createI18n({ dict: () => dictionaries[locale()]!, locale }))
    const seen: string[] = []
    createRoot(() => createEffect(() => seen.push(i18n.t('greeting', { name: 'Ada' }))))
    expect(seen).toEqual(['Hello Ada!'])
    setLocale('de')
    expect(i18n.locale()).toBe('de')
    expect(seen.at(-1)).toBe('Hallo Ada!')
  })

  test('swapping dictionaries updates translations', () => {
    const i18n = createRoot(() => createI18n({ dict: en }))
    expect(i18n.t('nested.deep.value')).toBe('found')
    i18n.setDict({ nested: { deep: { value: 'replaced' } } })
    expect(i18n.t('nested.deep.value')).toBe('replaced')
    expect(i18n.has('nested.deep.value')).toBe(true)
    expect(i18n.keys()).toContain('nested.deep.value')
  })

  test('accepts accessor dictionaries', () => {
    const [dict, setDict] = createSignal<any>(en)
    const i18n = createRoot(() => createI18n({ dict, locale: 'en' }))
    expect(i18n.t('items', { count: 2 })).toBe('2 items')
    setDict(de)
    expect(i18n.t('items', { count: 2 })).toBe('2 Artikel')
  })
})
