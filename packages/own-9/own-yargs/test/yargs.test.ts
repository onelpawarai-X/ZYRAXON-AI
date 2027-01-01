// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import { camelize, dasherize, yargs, YargsExitError } from '../src/index.ts'

function parser(args: string[]) {
  const instance = yargs(args, 'zyraxon')
  instance.configureOutput({ out: () => {}, err: () => {} })
  instance.exitProcess(() => {})
  return instance
}

describe('option parsing', () => {
  test('long options with values and booleans', async () => {
    const instance = parser(['--port', '3000', '--verbose'])
    instance.options({ port: { type: 'number' }, verbose: { type: 'boolean' } })
    const argv = await instance.parse()
    expect(argv.port).toBe(3000)
    expect(argv.verbose).toBe(true)
  })

  test('inline values and negation', async () => {
    const instance = parser(['--name=zyraxon', '--no-cache'])
    instance.options({ name: { type: 'string' }, cache: { type: 'boolean', default: true } })
    const argv = await instance.parse()
    expect(argv.name).toBe('zyraxon')
    expect(argv.cache).toBe(false)
  })

  test('short options and groups', async () => {
    const instance = parser(['-vd', '-n', '5'])
    instance.options({ v: { type: 'boolean' }, d: { type: 'boolean' }, n: { type: 'number' } })
    const argv = await instance.parse()
    expect(argv.v).toBe(true)
    expect(argv.d).toBe(true)
    expect(argv.n).toBe(5)
  })

  test('array options accumulate', async () => {
    const instance = parser(['--tag', 'a', '--tag', 'b'])
    instance.options({ tag: { type: 'array' } })
    const argv = await instance.parse()
    expect(argv.tag).toEqual(['a', 'b'])
  })

  test('numbers are inferred without config', async () => {
    const instance = parser(['--count', '3'])
    const argv = await instance.parse()
    expect(argv.count).toBe(3)
  })

  test('dotted keys become nested objects', async () => {
    const instance = parser(['--db.host', 'localhost'])
    const argv = await instance.parse()
    expect(argv.db).toEqual({ host: 'localhost' })
  })

  test('aliases mirror values in both directions', async () => {
    const instance = parser(['-p', '80'])
    instance.option('port', { alias: 'p', type: 'number' })
    const argv = await instance.parse()
    expect(argv.port).toBe(80)
    expect(argv.p).toBe(80)
  })

  test('camelCase mirrors dashed names', async () => {
    const instance = parser(['--dry-run'])
    instance.option('dry-run', { type: 'boolean' })
    const argv = await instance.parse()
    expect(argv['dry-run']).toBe(true)
    expect(argv.dryRun).toBe(true)
    expect(camelize('dry-run')).toBe('dryRun')
    expect(dasherize('dryRun')).toBe('dry-run')
  })

  test('double dash keeps literals as positionals', async () => {
    const instance = parser(['--', '--literal'])
    const argv = await instance.parse()
    expect(argv._).toEqual(['--literal'])
  })

  test('defaults apply when absent', async () => {
    const instance = parser([])
    instance.options({ retries: { type: 'number', default: 3 }, name: { default: 'anon' } })
    const argv = await instance.parse()
    expect(argv.retries).toBe(3)
    expect(argv.name).toBe('anon')
  })

  test('coercion runs after type coercion', async () => {
    const instance = parser(['--ids', '1,2,3'])
    instance.option('ids', { type: 'string', coerce: (value) => String(value).split(',').map(Number) })
    const argv = await instance.parse()
    expect(argv.ids).toEqual([1, 2, 3])
  })

  test('choices are enforced', async () => {
    const instance = parser(['--format', 'xml'])
    instance.option('format', { choices: ['json', 'yaml'] })
    await expect(instance.parse()).rejects.toThrow(/Choices/)
  })

  test('invalid numbers fail', async () => {
    const instance = parser(['--count', 'abc'])
    instance.option('count', { type: 'number' })
    await expect(instance.parse()).rejects.toThrow(/Invalid number/)
  })
})

describe('positionals', () => {
  test('declared positionals are typed and named', async () => {
    const instance = parser(['file.txt', '3'])
    instance.positional('file', { type: 'string' }).positional('count', { type: 'number' })
    const argv = await instance.parse()
    expect(argv.file).toBe('file.txt')
    expect(argv.count).toBe(3)
    expect(argv._).toEqual(['file.txt', 3])
  })

  test('undeclared positionals land in _', async () => {
    const instance = parser(['a', 'b'])
    const argv = await instance.parse()
    expect(argv._).toEqual(['a', 'b'])
  })

  test('demandOption on positionals', async () => {
    const instance = parser([])
    instance.positional('target', { demandOption: true })
    await expect(instance.parse()).rejects.toThrow(/Missing required argument/)
  })

  test('positional defaults and choices', async () => {
    const instance = parser(['json'])
    instance.positional('format', { default: 'text', choices: ['json', 'text'] })
    const argv = await instance.parse()
    expect(argv.format).toBe('json')

    const invalid = parser(['xml'])
    invalid.positional('format', { choices: ['json', 'text'] })
    await expect(invalid.parse()).rejects.toThrow(/Choices/)
  })
})

describe('validation', () => {
  test('demandOption reports missing values', async () => {
    const instance = parser([])
    instance.option('token', { demandOption: true, describe: 'API token' })
    await expect(instance.parse()).rejects.toThrow(/Missing required argument: token/)
  })

  test('custom demand message', async () => {
    const instance = parser([])
    instance.option('token', { demandOption: 'token is required' })
    await expect(instance.parse()).rejects.toThrow(/token is required/)
  })

  test('check functions can fail with a message', async () => {
    const instance = parser(['--min', '10', '--max', '1'])
    instance.options({ min: { type: 'number' }, max: { type: 'number' } })
    instance.check((argv) => Number(argv.min) <= Number(argv.max) || 'min must be <= max')
    await expect(instance.parse()).rejects.toThrow(/min must be <= max/)
  })

  test('strict mode rejects unknown flags', async () => {
    const instance = parser(['--known', '--bogus'])
    instance.option('known', { type: 'boolean' }).strict()
    await expect(instance.parse()).rejects.toThrow(/Unknown argument/)
  })

  test('fail handler observes errors', async () => {
    const errors: string[] = []
    const instance = parser(['--bogus'])
    instance.strict().fail((error) => errors.push(error.kind))
    await expect(instance.parse()).rejects.toThrow(YargsExitError)
    expect(errors).toEqual(['unknown-argument'])
  })
})

describe('commands', () => {
  test('command builders add options and receive argv', async () => {
    const instance = parser(['build', 'web', '--minify'])
    let received: Record<string, unknown> = {}
    instance.command(
      'build [target]',
      'build the project',
      (y) => y.option('minify', { type: 'boolean' }).positional('target', { type: 'string' }),
      (argv) => {
        received = { target: argv.target, minify: argv.minify }
      },
    )
    await instance.parse()
    expect(received).toEqual({ target: 'web', minify: true })
  })

  test('command modules with aliases', async () => {
    const instance = parser(['s'])
    let ran = false
    instance.command({
      command: 'serve',
      describe: 'start server',
      aliases: ['s'],
      handler: () => {
        ran = true
      },
    })
    await instance.parse()
    expect(ran).toBe(true)
  })

  test('demandCommand requires a command', async () => {
    const instance = parser([])
    instance.command('build', 'build', undefined, () => {})
    instance.demandCommand(1, 'a command is required')
    await expect(instance.parse()).rejects.toThrow(/a command is required/)
  })

  test('middleware can enrich argv', async () => {
    const instance = parser([])
    instance.middleware((argv) => ({ cwd: '/tmp' }))
    const argv = await instance.parse()
    expect(argv.cwd).toBe('/tmp')
  })
})

describe('output', () => {
  test('help lists options, commands and examples', () => {
    const instance = parser([])
    instance
      .usage('zyraxon <command> [options]')
      .option('port', { type: 'number', describe: 'port to bind', alias: 'p' })
      .option('secret', { hidden: true })
      .command('build', 'build the project', undefined, () => {})
      .example('zyraxon build', 'build once')
      .epilogue('docs: https://example.dev')
      .help()
    const help = instance.getHelp()
    expect(help).toContain('Usage: zyraxon <command> [options]')
    expect(help).toContain('--port, -p <number>')
    expect(help).toContain('build the project')
    expect(help).toContain('zyraxon build')
    expect(help).toContain('docs:')
    expect(help).not.toContain('--secret')
  })

  test('--help prints and exits zero', async () => {
    const out: string[] = []
    const instance = yargs(['--help'], 'zyraxon')
    instance.configureOutput({ out: (text) => out.push(text), err: () => {} })
    instance.help()
    await expect(instance.parse()).rejects.toMatchObject({ kind: 'help' })
    expect(out.join('')).toContain('Usage:')
  })

  test('--version prints the version', async () => {
    const out: string[] = []
    const instance = yargs(['--version'], 'zyraxon')
    instance.configureOutput({ out: (text) => out.push(text), err: () => {} })
    instance.version('20.7.0')
    await expect(instance.parse()).rejects.toMatchObject({ kind: 'version' })
    expect(out.join('')).toBe('20.7.0\n')
  })

  test('argv accessor returns the last parse', async () => {
    const instance = parser(['--x', '1'])
    await instance.parse()
    expect(instance.argv.x).toBe(1)
  })
})
