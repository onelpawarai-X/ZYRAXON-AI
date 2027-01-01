// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import {
  applyTextKey,
  bold,
  box,
  confirm,
  deleteAt,
  deleteBefore,
  group,
  insertAt,
  intro,
  isCancel,
  MemoryIO,
  multiselect,
  note,
  outro,
  password,
  renderText,
  select,
  text,
} from '../src/index.ts'
import type { PromptState } from '../src/index.ts'

const state = (value = '', cursor = value.length): PromptState => ({
  message: 'msg',
  value,
  cursor,
  submitted: false,
  cancelled: false,
})

describe('text editing', () => {
  test('insertAt respects the cursor', () => {
    expect(insertAt('ac', 1, 'b')).toEqual({ value: 'abc', cursor: 2 })
  })

  test('deleteBefore and deleteAt', () => {
    expect(deleteBefore('abc', 2)).toEqual({ value: 'ac', cursor: 1 })
    expect(deleteBefore('abc', 0)).toEqual({ value: 'abc', cursor: 0 })
    expect(deleteAt('abc', 1)).toEqual({ value: 'ac', cursor: 1 })
    expect(deleteAt('abc', 5)).toEqual({ value: 'abc', cursor: 5 })
  })

  test('applyTextKey handles navigation and editing', () => {
    let current = state('hello')
    current = applyTextKey(current, { name: 'left', ctrl: false, shift: false, meta: false })
    expect(current.cursor).toBe(4)
    current = applyTextKey(current, { name: 'x', ctrl: false, shift: false, meta: false, input: 'x' })
    expect(current.value).toBe('hellxo')
    current = applyTextKey(current, { name: 'home', ctrl: false, shift: false, meta: false })
    expect(current.cursor).toBe(0)
    current = applyTextKey(current, { name: 'end', ctrl: false, shift: false, meta: false })
    expect(current.cursor).toBe(6)
    current = applyTextKey(current, { name: 'backspace', ctrl: false, shift: false, meta: false })
    expect(current.value).toBe('hellx')
    current = applyTextKey(current, { name: 'u', ctrl: true, shift: false, meta: false })
    expect(current.value).toBe('')
  })

  test('ctrl+c cancels and enter submits', () => {
    expect(applyTextKey(state('a'), { name: 'c', ctrl: true, shift: false, meta: false }).cancelled).toBe(true)
    expect(applyTextKey(state('a'), { name: 'enter', ctrl: false, shift: false, meta: false }).submitted).toBe(true)
  })

  test('renderText shows placeholder and errors', () => {
    expect(renderText(state(''), { placeholder: 'type here' })).toContain('type here')
    expect(renderText({ ...state('x'), error: 'bad' })).toContain('bad')
    expect(renderText({ ...state('x'), submitted: true })).toContain('◇')
    expect(renderText({ ...state('x'), cancelled: true })).toContain('cancelled')
  })
})

describe('text prompt', () => {
  test('collects characters until enter', async () => {
    const io = new MemoryIO(['h', 'i', '\r'])
    const result = await text({ message: 'name' }, io)
    expect(result).toBe('hi')
    expect(io.text).toContain('name')
  })

  test('applies the default value on empty submit', async () => {
    const io = new MemoryIO(['\r'])
    expect(await text({ message: 'name', defaultValue: 'anon' }, io)).toBe('anon')
  })

  test('validates and retries', async () => {
    const io = new MemoryIO(['a', '\r', 'b', '\r'])
    const result = await text(
      {
        message: 'name',
        validate: (value) => (value.length > 1 ? undefined : 'too short'),
      },
      io,
    )
    expect(result).toBe('ab')
    expect(io.text).toContain('too short')
  })

  test('ctrl+c returns the cancel sentinel', async () => {
    const io = new MemoryIO(['\u0003'])
    const result = await text({ message: 'name' }, io)
    expect(isCancel(result)).toBe(true)
  })

  test('initial value and cursor editing', async () => {
    const io = new MemoryIO(['\u001b[D', '\u001b[D', 'x', '\r'])
    const result = await text({ message: 'name', initialValue: 'abc' }, io)
    expect(result).toBe('axbc')
  })
})

describe('password prompt', () => {
  test('masks input and returns the raw value', async () => {
    const io = new MemoryIO(['s', 'e', 'c', 'r', 'e', 't', '\r'])
    const result = await password({ message: 'token' }, io)
    expect(result).toBe('secret')
    expect(io.text).toContain('••••••')
    expect(io.text).not.toContain('secret')
  })

  test('cancel path', async () => {
    const io = new MemoryIO(['\u0003'])
    expect(isCancel(await password({ message: 'token' }, io))).toBe(true)
  })
})

describe('confirm prompt', () => {
  test('enter accepts the default', async () => {
    const io = new MemoryIO(['\r'])
    expect(await confirm({ message: 'continue?', defaultValue: true }, io)).toBe(true)
  })

  test('arrows toggle the value', async () => {
    const io = new MemoryIO(['\u001b[C', '\r'])
    expect(await confirm({ message: 'continue?', defaultValue: false }, io)).toBe(true)
  })

  test('y and n shortcuts', async () => {
    expect(await confirm({ message: 'q' }, new MemoryIO(['y']))).toBe(true)
    expect(await confirm({ message: 'q' }, new MemoryIO(['n']))).toBe(false)
  })

  test('cancel', async () => {
    expect(isCancel(await confirm({ message: 'q' }, new MemoryIO(['\u0003'])))).toBe(true)
  })
})

describe('select prompt', () => {
  test('arrow navigation picks an option', async () => {
    const io = new MemoryIO(['\u001b[B', '\r'])
    const result = await select(
      { message: 'pick', options: [{ value: 'a' }, { value: 'b' }, { value: 'c' }] },
      io,
    )
    expect(result).toBe('b')
  })

  test('number shortcuts', async () => {
    const io = new MemoryIO(['3'])
    const result = await select({ message: 'pick', options: [{ value: 'a' }, { value: 'b' }, { value: 'c' }] }, io)
    expect(result).toBe('c')
  })

  test('disabled options are skipped', async () => {
    const io = new MemoryIO(['\r'])
    const result = await select(
      { message: 'pick', options: [{ value: 'a', disabled: true }, { value: 'b' }] },
      io,
    )
    expect(result).toBe('b')
  })

  test('renders hints and labels', async () => {
    const io = new MemoryIO(['\r'])
    await select(
      { message: 'pick', options: [{ value: 'a', label: 'Alpha', hint: 'first' }] },
      io,
    )
    expect(io.text).toContain('Alpha')
    expect(io.text).toContain('first')
  })

  test('empty option lists throw', async () => {
    await expect(select({ message: 'pick', options: [] }, new MemoryIO([]))).rejects.toThrow(RangeError)
  })

  test('cancel', async () => {
    expect(isCancel(await select({ message: 'p', options: [{ value: 'a' }] }, new MemoryIO(['\u0003'])))).toBe(true)
  })
})

describe('multiselect prompt', () => {
  test('toggles selections with space', async () => {
    const io = new MemoryIO([' ', '\u001b[B', ' ', '\r'])
    const result = await multiselect(
      { message: 'pick', options: [{ value: 'a' }, { value: 'b' }, { value: 'c' }] },
      io,
    )
    expect(result).toEqual(['a', 'b'])
  })

  test('select all with a', async () => {
    const io = new MemoryIO(['a', '\r'])
    const result = await multiselect({ message: 'pick', options: [{ value: 'a' }, { value: 'b' }] }, io)
    expect(result).toEqual(['a', 'b'])
  })

  test('required blocks empty submit', async () => {
    const io = new MemoryIO(['\r', ' ', '\r'])
    const result = await multiselect({ message: 'pick', options: [{ value: 'a' }], required: true }, io)
    expect(result).toEqual(['a'])
  })

  test('cancel', async () => {
    expect(isCancel(await multiselect({ message: 'p', options: [{ value: 'a' }] }, new MemoryIO(['\u0003'])))).toBe(true)
  })
})

describe('chrome helpers', () => {
  test('intro, outro and note write to the io', () => {
    const io = new MemoryIO()
    intro('setup', io)
    outro('done', io)
    note('line one\nline two', 'Summary', io)
    expect(io.text).toContain('setup')
    expect(io.text).toContain('done')
    expect(io.text).toContain('Summary')
    expect(io.text).toContain('line two')
  })

  test('box draws a frame', () => {
    const framed = box(['a', 'bb'])
    expect(framed.split('\n')[0]).toBe('┌────┐')
    expect(framed.split('\n').at(-1)).toBe('└────┘')
  })

  test('group threads results between steps', async () => {
    const io = new MemoryIO(['a', '\r', 'y'])
    const result = await group<{ name: string; ok: boolean }>({
      name: () => text({ message: 'name' }, io),
      ok: () => confirm({ message: 'ok?' }, io),
    })
    expect(result).toEqual({ name: 'a', ok: true })
  })

  test('group stops on cancel', async () => {
    const io = new MemoryIO(['\u0003'])
    const result = await group<{ name: string }>({
      name: () => text({ message: 'name' }, io),
    })
    expect(isCancel(result)).toBe(true)
  })

  test('bold wraps with SGR', () => {
    expect(bold('x')).toBe('\u001b[1mx\u001b[22m')
  })
})
