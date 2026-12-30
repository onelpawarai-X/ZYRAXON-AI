// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import {
  BufferTarget,
  CANCEL,
  center,
  ConfirmPrompt,
  Enquirer,
  InputPrompt,
  MultiSelectPrompt,
  normalizeChoices,
  NumberPrompt,
  PasswordPrompt,
  ScriptedKeys,
  SelectPrompt,
} from '../src/index.ts'

const key = (name: string, extra: Record<string, unknown> = {}) => ({ name, ...extra })
const char = (input: string) => ({ name: input, input })

describe('input prompt', () => {
  test('edits and submits text', async () => {
    const prompt = new InputPrompt({ name: 'a', message: 'Name' })
    for (const input of ['h', 'i']) prompt.keypress(char(input))
    prompt.keypress(key('enter'))
    expect(prompt.state.value).toBe('hi')
    expect(prompt.state.submitted).toBe(true)
  })

  test('cursor movement and deletion', () => {
    const prompt = new InputPrompt({ name: 'a', message: 'Name', initial: 'abc' })
    prompt.keypress(key('left'))
    prompt.keypress(char('X'))
    expect(prompt.state.value).toBe('abXc')
    prompt.keypress(key('backspace'))
    expect(prompt.state.value).toBe('abc')
    prompt.keypress(key('home'))
    prompt.keypress(key('delete'))
    expect(prompt.state.value).toBe('bc')
  })

  test('validation errors keep the prompt open', () => {
    const prompt = new InputPrompt({
      name: 'a',
      message: 'Name',
      validate: (value) => (String(value).length >= 2 ? true : 'too short'),
    })
    prompt.keypress(char('a'))
    prompt.keypress(key('enter'))
    expect(prompt.state.done).toBe(false)
    expect(prompt.state.error).toBe('too short')
    prompt.keypress(char('b'))
    prompt.keypress(key('enter'))
    expect(prompt.state.done).toBe(true)
  })

  test('ctrl+c cancels', () => {
    const prompt = new InputPrompt({ name: 'a', message: 'Name' })
    prompt.keypress(key('c', { ctrl: true }))
    expect(prompt.state.cancelled).toBe(true)
    expect(prompt.state.done).toBe(true)
  })

  test('render includes the pointer and message', () => {
    const prompt = new InputPrompt({ name: 'a', message: 'Name', hint: 'your name' })
    const rendered = prompt.render()
    expect(rendered).toContain('Name')
    expect(rendered).toContain('your name')
    expect(rendered).toContain('❯')
  })
})

describe('number and password prompts', () => {
  test('number prompt rejects non numeric input and parses the result', () => {
    const prompt = new NumberPrompt({ name: 'n', message: 'Count' })
    prompt.keypress(char('x'))
    expect(prompt.state.value).toBe('')
    prompt.keypress(char('4'))
    prompt.keypress(char('2'))
    prompt.keypress(key('enter'))
    expect(prompt.state.value).toBe(42)
  })

  test('number prompt flags empty submits', () => {
    const prompt = new NumberPrompt({ name: 'n', message: 'Count' })
    prompt.keypress(key('enter'))
    expect(prompt.state.error).toBe('expected a number')
  })

  test('password prompt masks output', () => {
    const prompt = new PasswordPrompt({ name: 'p', message: 'Secret' })
    for (const input of ['a', 'b', 'c']) prompt.keypress(char(input))
    expect(prompt.render()).toContain('***')
    expect(prompt.render()).not.toContain('abc')
  })
})

describe('confirm prompt', () => {
  test('toggles with space and submits', () => {
    const prompt = new ConfirmPrompt({ name: 'c', message: 'Sure?' })
    expect(prompt.state.value).toBe(false)
    prompt.keypress(key('space'))
    prompt.keypress(key('enter'))
    expect(prompt.state.value).toBe(true)
    expect(prompt.state.done).toBe(true)
  })

  test('y and n shortcuts submit immediately', () => {
    const yes = new ConfirmPrompt({ name: 'c', message: 'Sure?' })
    yes.keypress(char('y'))
    expect(yes.state.value).toBe(true)
    expect(yes.state.done).toBe(true)

    const no = new ConfirmPrompt({ name: 'c', message: 'Sure?', initial: true })
    no.keypress(char('n'))
    expect(no.state.value).toBe(false)
  })

  test('answer rendering uses yes/no', () => {
    const prompt = new ConfirmPrompt({ name: 'c', message: 'Sure?', initial: true })
    expect(prompt.renderAnswer()).toContain('yes')
  })
})

describe('select prompts', () => {
  test('normalizes string and object choices', () => {
    const choices = normalizeChoices({
      name: 's',
      message: 'pick',
      choices: ['a', { name: 'B', value: 'b' }, { message: 'C', value: 'c', disabled: true }],
    })
    expect(choices).toEqual([
      { name: 'a', value: 'a', disabled: false },
      { name: 'B', value: 'b', disabled: false },
      { name: 'C', value: 'c', disabled: true },
    ])
  })

  test('navigation skips disabled choices', () => {
    const prompt = new SelectPrompt({
      name: 's',
      message: 'pick',
      choices: [{ name: 'a', value: 'a', disabled: true }, 'b', 'c'],
    })
    expect(prompt.state.index).toBe(1)
    prompt.keypress(key('down'))
    expect(prompt.state.index).toBe(2)
    prompt.keypress(key('down'))
    expect(prompt.state.index).toBe(1)
  })

  test('enter selects the highlighted choice', () => {
    const prompt = new SelectPrompt({ name: 's', message: 'pick', choices: ['a', 'b'] })
    prompt.keypress(key('down'))
    prompt.keypress(key('enter'))
    expect(prompt.state.value).toBe('b')
    expect(prompt.renderAnswer()).toContain('b')
  })

  test('initial choice is preselected', () => {
    const prompt = new SelectPrompt({ name: 's', message: 'pick', choices: ['a', 'b'], initial: 'b' })
    expect(prompt.state.index).toBe(1)
  })

  test('empty choices throw', () => {
    expect(() => new SelectPrompt({ name: 's', message: 'pick', choices: [] })).toThrow(RangeError)
  })

  test('multiselect toggles and collects values', () => {
    const prompt = new MultiSelectPrompt({ name: 'm', message: 'pick', choices: ['a', 'b', 'c'] })
    prompt.keypress(key('space'))
    prompt.keypress(key('down'))
    prompt.keypress(key('down'))
    prompt.keypress(key('space'))
    prompt.keypress(key('enter'))
    expect(prompt.state.value).toEqual(['a', 'c'])
    expect(prompt.renderAnswer()).toContain('a, c')
  })

  test('multiselect select-all', () => {
    const prompt = new MultiSelectPrompt({ name: 'm', message: 'pick', choices: ['a', 'b'] })
    prompt.keypress(char('a'))
    prompt.keypress(key('enter'))
    expect(prompt.state.value).toEqual(['a', 'b'])
  })
})

describe('engine', () => {
  test('runs questions in order and collects answers', async () => {
    const target = new BufferTarget()
    const engine = new Enquirer(new ScriptedKeys([char('a'), key('enter'), char('y')]), target)
    const answers = await engine.prompt([
      { name: 'name', type: 'input', message: 'Name' },
      { name: 'ok', type: 'confirm', message: 'Ok?' },
    ])
    expect(answers).toEqual({ name: 'a', ok: true })
    expect(target.text).toContain('Name')
  })

  test('result transforms and format functions apply', async () => {
    const engine = new Enquirer(new ScriptedKeys([char('7'), key('enter')]), new BufferTarget())
    const answers = await engine.prompt([
      {
        name: 'count',
        type: 'number',
        message: 'Count',
        result: (value) => Number(value) * 2,
        format: (value) => `#${value}`,
      },
    ])
    expect(answers.count).toBe(14)
  })

  test('when and skip gate questions', async () => {
    const engine = new Enquirer(new ScriptedKeys([char('y'), char('z'), key('enter')]), new BufferTarget())
    const answers = await engine.prompt([
      { name: 'first', type: 'confirm', message: 'First?' },
      { name: 'skipped', type: 'input', message: 'Skip me', skip: true },
      { name: 'gated', type: 'input', message: 'Gated', when: (answers) => answers.first === true },
      { name: 'never', type: 'input', message: 'Never', when: () => false },
    ])
    expect(answers).toEqual({ first: true, gated: 'z' })
  })

  test('cancel stops the sequence and returns collected answers', async () => {
    const engine = new Enquirer(new ScriptedKeys([{ name: 'c', input: 'c', ctrl: true }]), new BufferTarget())
    const answers = await engine.prompt([{ name: 'name', type: 'input', message: 'Name' }])
    expect(answers).toEqual({})
    expect(typeof CANCEL).toBe("symbol")
  })

  test('custom prompt types can be registered', async () => {
    const engine = new Enquirer(new ScriptedKeys([key('enter')]), new BufferTarget())
    engine.register('custom', (question) => {
      const prompt = new InputPrompt(question)
      prompt.state.value = 'custom-value'
      return prompt
    })
    const answers = await engine.prompt([{ name: 'c', type: 'custom', message: 'Custom' }])
    expect(answers.c).toBe('custom-value')
  })

  test('interactive targets erase previous frames', async () => {
    const target = new BufferTarget(true)
    const engine = new Enquirer(new ScriptedKeys([char('a'), char('b'), key('enter')]), target)
    await engine.prompt([{ name: 'name', type: 'input', message: 'Name' }])
    expect(target.text).toContain('\u001b[')
  })

  test('create() builds prompts without running them', () => {
    const engine = new Enquirer(new ScriptedKeys([]), new BufferTarget())
    const prompt = engine.create({ name: 'x', type: 'select', message: 'Pick', choices: ['a'] })
    expect(prompt).toBeInstanceOf(SelectPrompt)
    expect(() => engine.create({ name: 'x', type: 'nope', message: 'x' })).toThrow(TypeError)
  })

  test('scripted keys report remaining count', () => {
    const keys = new ScriptedKeys([char('a')])
    expect(keys.remaining).toBe(1)
    void keys.next()
    expect(keys.remaining).toBe(0)
  })

  test('center pads to the requested width', () => {
    expect(center('ab', 6)).toBe('  ab')
    expect(center('abcdef', 4)).toBe('abcd')
  })
})
