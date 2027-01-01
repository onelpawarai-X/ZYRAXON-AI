// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import { camelCase, Command, CommanderError, createCommand } from '../src/index.ts'

function capture(command: Command) {
  const out: string[] = []
  const err: string[] = []
  command.configureOutput({ writeOut: (text) => out.push(text), writeErr: (text) => err.push(text) })
  command.exitOverride(() => {})
  return { out, err, stdout: () => out.join(''), stderr: () => err.join('') }
}

describe('parsing', () => {
  test('boolean, value and short options', async () => {
    const program = createCommand('serve')
    capture(program)
    program.option('-p, --port <number>', 'port').option('-v, --verbose', 'verbose')
    await program.parse(['--port', '3000', '--verbose'], { from: 'user' })
    expect(program.opts()).toEqual({ port: '3000', verbose: true })
  })

  test('inline values and short flag groups', async () => {
    const program = createCommand('build')
    capture(program)
    program.option('-a, --all').option('-d, --debug').option('-o, --out <file>')
    await program.parse(['-ad', '-oout.txt'], { from: 'user' })
    expect(program.opts()).toEqual({ all: true, debug: true, out: 'out.txt' })
    const inline = createCommand('build')
    capture(inline)
    inline.option('-p, --port <number>')
    await inline.parse(['--port=8080'], { from: 'user' })
    expect(inline.opts()).toEqual({ port: '8080' })
  })

  test('negatable options default to true', async () => {
    const program = createCommand('x')
    capture(program)
    program.option('--color').option('--no-cache')
    await program.parse([], { from: 'user' })
    expect(program.opts()).toEqual({ color: undefined, cache: true })
    const disabled = createCommand('x')
    capture(disabled)
    disabled.option('--no-cache')
    await disabled.parse(['--no-cache'], { from: 'user' })
    expect(disabled.opts()).toEqual({ cache: false })
  })

  test('variadic options accumulate', async () => {
    const program = createCommand('x')
    capture(program)
    program.option('-i, --include <pattern...>')
    await program.parse(['-i', 'a', 'b', '-i', 'c'], { from: 'user' })
    expect(program.opts()).toEqual({ include: ['a', 'b', 'c'] })
  })

  test('optional values fall back to true', async () => {
    const program = createCommand('x')
    capture(program)
    program.option('--level [n]')
    await program.parse(['--level'], { from: 'user' })
    expect(program.opts()).toEqual({ level: true })
  })

  test('defaults and coercion', async () => {
    const program = createCommand('x')
    capture(program)
    program.option('-n, --count <n>', 'count', '1', { coerce: Number })
    await program.parse([], { from: 'user' })
    expect(program.opts()).toEqual({ count: 1 })
    const parsed = createCommand('x')
    capture(parsed)
    parsed.option('-n, --count <n>', '', undefined, { coerce: Number })
    await parsed.parse(['-n', '42'], { from: 'user' })
    expect(parsed.opts()).toEqual({ count: 42 })
  })

  test('choices are validated', async () => {
    const program = createCommand('x')
    const { stderr } = capture(program)
    program.option('--format <fmt>', '', 'json', { choices: ['json', 'yaml'] })
    await expect(program.parse(['--format', 'xml'], { from: 'user' })).rejects.toThrow(CommanderError)
    expect(stderr()).toContain('must be one of')
  })

  test('double dash stops option parsing', async () => {
    const program = createCommand('x')
    capture(program)
    program.argument('<files...>', 'files')
    await program.parse(['--', '--not-a-flag'], { from: 'user' })
    expect(program.processedArgs).toEqual([['--not-a-flag']])
  })

  test('unknown options fail unless allowed', async () => {
    const strict = createCommand('x')
    capture(strict)
    await expect(strict.parse(['--nope'], { from: 'user' })).rejects.toThrow(/unknown option/)
    const loose = createCommand('x')
    capture(loose)
    loose.allowUnknownOptions()
    await loose.parse(['--nope'], { from: 'user' })
    expect(loose.processedArgs).toEqual(['--nope'])
  })
})

describe('arguments', () => {
  test('required, optional and variadic arguments', async () => {
    const program = createCommand('cp')
    capture(program)
    program.argument('<src>').argument('[dest]', 'destination', 'out').argument('[rest...]')
    await program.parse(['a', 'b', 'c', 'd'], { from: 'user' })
    expect(program.processedArgs).toEqual(['a', 'b', ['c', 'd']])
  })

  test('missing required argument throws', async () => {
    const program = createCommand('cp')
    const { stderr } = capture(program)
    program.argument('<src>')
    await expect(program.parse([], { from: 'user' })).rejects.toThrow(/missing required argument/)
    expect(stderr()).toContain('missing required argument')
  })

  test('argument coercion and choices', async () => {
    const program = createCommand('x')
    capture(program)
    program.argument('<n>', '', undefined, { coerce: Number })
    await program.parse(['7'], { from: 'user' })
    expect(program.processedArgs).toEqual([7])

    const choice = createCommand('x')
    capture(choice)
    choice.argument('<mode>', '', undefined, { choices: ['a', 'b'] })
    await expect(choice.parse(['c'], { from: 'user' })).rejects.toThrow(/must be one of/)
  })

  test('excess arguments can be rejected', async () => {
    const program = createCommand('x')
    capture(program)
    program.argument('<one>')
    program.allowExcessArgumentsHandler(false)
    await expect(program.parse(['a', 'b'], { from: 'user' })).rejects.toThrow(/too many arguments/)
  })

  test('actions receive arguments and options', async () => {
    const program = createCommand('greet')
    capture(program)
    program.argument('<name>').option('-l, --loud')
    let received: unknown[] = []
    program.action((name, options) => {
      received = [name, options]
    })
    await program.parse(['world', '--loud'], { from: 'user' })
    expect(received).toEqual(['world', { loud: true }])
  })
})

describe('subcommands', () => {
  test('nested commands parse their own options', async () => {
    const program = createCommand('zyraxon')
    capture(program)
    const build = program.command('build [target]').description('build the app')
    capture(build)
    build.option('--minify')
    let args: unknown[] = []
    build.action((target, options) => {
      args = [target, options]
    })
    await program.parse(['build', 'web', '--minify'], { from: 'user' })
    expect(args).toEqual(['web', { minify: true }])
  })

  test('command aliases resolve', async () => {
    const program = createCommand('zyraxon')
    capture(program)
    const serve = program.command('serve').alias('s')
    capture(serve)
    let ran = false
    serve.action(() => {
      ran = true
    })
    await program.parse(['s'], { from: 'user' })
    expect(ran).toBe(true)
  })

  test('default subcommands run without a name', async () => {
    const program = createCommand('zyraxon')
    capture(program)
    const run = program.command('run', { isDefault: true })
    capture(run)
    let ran = false
    run.action(() => {
      ran = true
    })
    await program.parse([], { from: 'user' })
    expect(ran).toBe(true)
  })

  test('preAction hooks run before actions', async () => {
    const program = createCommand('x')
    capture(program)
    const log: string[] = []
    program.hook('preAction', () => {
      log.push('pre')
    })
    program.hook('postAction', () => {
      log.push('post')
    })
    program.action(() => {
      log.push('action')
    })
    await program.parse([], { from: 'user' })
    expect(log).toEqual(['pre', 'action', 'post'])
  })
})

describe('output', () => {
  test('help lists usage, arguments, options and commands', () => {
    const program = createCommand('zyraxon')
    capture(program)
    program.description('AI dev tool').argument('<file>', 'input file').option('-p, --port <n>', 'port to bind')
    program.command('build').description('build it')
    const help = program.helpInformation()
    expect(help).toContain('Usage: zyraxon <file> [options]')
    expect(help).toContain('AI dev tool')
    expect(help).toContain('Arguments:')
    expect(help).toContain('-p, --port <n>')
    expect(help).toContain('Commands:')
    expect(help).toContain('build')
  })

  test('hidden options and commands are omitted', () => {
    const program = createCommand('x')
    capture(program)
    program.option('--secret', 'hidden', undefined, { hidden: true })
    program.command('internal', { hidden: true })
    const help = program.helpInformation()
    expect(help).not.toContain('--secret')
    expect(help).not.toContain('internal')
  })

  test('--help prints help and exits 0', async () => {
    const program = createCommand('x')
    const { stdout } = capture(program)
    program.description('described')
    await program.parse(['--help'], { from: 'user' })
    expect(stdout()).toContain('described')
  })

  test('--version prints the version', async () => {
    const program = createCommand('x')
    const { stdout } = capture(program)
    program.version('1.2.3')
    await program.parse(['--version'], { from: 'user' })
    expect(stdout()).toBe('1.2.3\n')
  })

  test('required options are enforced', async () => {
    const program = createCommand('x')
    capture(program)
    program.requiredOption('-t, --token <token>')
    await expect(program.parse([], { from: 'user' })).rejects.toThrow(/required option/)
  })

  test('usage can be overridden', () => {
    const program = createCommand('x')
    capture(program)
    program.usage('x <custom>')
    expect(program.helpInformation().startsWith('Usage: x <custom>')).toBe(true)
  })

  test('camelCase helper', () => {
    expect(camelCase('dry-run')).toBe('dryRun')
    expect(camelCase('a-b-c')).toBe('aBC')
  })

  test('CommanderError carries code and exit code', async () => {
    const program = createCommand('x')
    capture(program)
    try {
      await program.parse(['--bogus'], { from: 'user' })
      throw new Error('should have thrown')
    } catch (error) {
      expect(error).toBeInstanceOf(CommanderError)
      expect((error as CommanderError).code).toBe('commander.unknownOption')
    }
  })

  test('option flag without value fails', async () => {
    const program = createCommand('x')
    capture(program)
    program.option('--port <n>')
    await expect(program.parse(['--port'], { from: 'user' })).rejects.toThrow(/argument missing/)
  })

  test('Command instances can be composed manually', async () => {
    const program = new Command('root')
    capture(program)
    const child = new Command('child')
    capture(child)
    child.option('--flag')
    let seen: Record<string, unknown> | undefined
    child.action((options) => {
      seen = options as Record<string, unknown>
    })
    program.addCommand(child)
    await program.parse(['child', '--flag'], { from: 'user' })
    expect(seen).toEqual({ flag: true })
  })
})
