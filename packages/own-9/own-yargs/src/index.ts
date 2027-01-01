// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Argument parser with command modules.
 *
 * A dependency-free `yargs` replacement covering the surface we use: typed
 * options, positionals, defaults, aliases, choices, coercion, validation
 * (`demandOption`, `check`, `strict`), command modules with builders, middleware,
 * generated help/version output and a pluggable failure handler.
 */

export type PrimitiveType = 'string' | 'number' | 'boolean' | 'array'

export interface OptionConfig {
  type?: PrimitiveType
  alias?: string | string[]
  default?: unknown
  describe?: string
  demandOption?: boolean | string
  choices?: readonly unknown[]
  coerce?: (value: unknown) => unknown
  hidden?: boolean
  requiresArg?: boolean
  group?: string
}

export interface PositionalConfig {
  type?: PrimitiveType
  describe?: string
  default?: unknown
  choices?: readonly unknown[]
  coerce?: (value: unknown) => unknown
  demandOption?: boolean
}

export interface ParsedValues {
  _: Array<string | number>
  $0: string
  [key: string]: unknown
}

export interface Argv {
  _: Array<string | number>
  $0: string
  [key: string]: unknown
}

export type Middleware = (argv: Argv) => void | Record<string, unknown>
export type CheckFunction = (argv: Argv) => boolean | string
export type CommandHandler = (argv: Argv) => void | Promise<void>
export type CommandBuilder = (yargs: Yargs) => Yargs

export interface CommandModule {
  command: string
  describe: string
  builder?: CommandBuilder
  handler: CommandHandler
  aliases?: string[]
}

export interface YargsError {
  message: string
  kind: 'unknown-argument' | 'missing-argument' | 'invalid-value' | 'check-failed' | 'missing-command' | 'help' | 'version'
}

export class YargsExitError extends Error {
  readonly kind: YargsError['kind']
  readonly exitCode: number
  constructor(message: string, kind: YargsError['kind'], exitCode = 1) {
    super(message)
    this.name = 'YargsExitError'
    this.kind = kind
    this.exitCode = exitCode
  }
}

const CAMEL = /-([a-z])/g

export function camelize(key: string): string {
  return key.replace(CAMEL, (_, char: string) => char.toUpperCase())
}

export function dasherize(key: string): string {
  return key.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`)
}

function isNumeric(value: string): boolean {
  return /^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value)
}

function coercePrimitive(value: unknown, type: PrimitiveType | undefined): unknown {
  if (type === undefined) {
    if (typeof value === 'string' && isNumeric(value)) return Number(value)
    return value
  }
  switch (type) {
    case 'number': {
      const number = Number(value)
      if (Number.isNaN(number)) throw new YargsExitError(`Invalid number: ${String(value)}`, 'invalid-value')
      return number
    }
    case 'boolean':
      if (typeof value === 'boolean') return value
      if (value === 'true') return true
      if (value === 'false') return false
      return Boolean(value)
    case 'array':
      return Array.isArray(value) ? value : [value]
    case 'string':
      return value === undefined || value === null ? value : String(value)
  }
}

export class Yargs {
  private readonly scriptName: string
  private rawArgs: string[]
  private optionConfigs = new Map<string, OptionConfig>()
  private positionalConfigs: Array<{ name: string; config: PositionalConfig }> = []
  private commands: CommandModule[] = []
  private middlewares: Middleware[] = []
  private checks: CheckFunction[] = []
  private strictMode = false
  private demandCommandCount: number | undefined
  private helpEnabled = false
  private versionValue: string | undefined
  private usageText: string | undefined
  private epilogueText: string | undefined
  private examples: Array<{ command: string; description: string }> = []
  private failHandler: ((error: YargsError) => void) | undefined
  private output: { out: (text: string) => void; err: (text: string) => void }
  private exitHandler: ((code: number) => void) | undefined
  private parsed: Argv | undefined
  private showHelpAfterError = false

  constructor(argv: string[] = [], scriptName = 'script') {
    this.rawArgs = argv
    this.scriptName = scriptName
    this.output = { out: (text) => process.stdout.write(text), err: (text) => process.stderr.write(text) }
  }

  /* ------------------------------------------------------------ definition */

  option(name: string, config: OptionConfig = {}): this {
    const existing = this.optionConfigs.get(name) ?? {}
    this.optionConfigs.set(name, { ...existing, ...config })
    for (const alias of toArray(config.alias)) {
      if (!this.optionConfigs.has(alias)) this.optionConfigs.set(alias, { ...config, alias: name })
    }
    return this
  }

  options(configs: Record<string, OptionConfig>): this {
    for (const [name, config] of Object.entries(configs)) this.option(name, config)
    return this
  }

  positional(name: string, config: PositionalConfig = {}): this {
    this.positionalConfigs.push({ name, config })
    return this
  }

  alias(name: string, alias: string | string[]): this {
    return this.option(name, { alias })
  }

  default(name: string, value: unknown): this {
    return this.option(name, { default: value })
  }

  coerce(name: string, fn: (value: unknown) => unknown): this {
    return this.option(name, { coerce: fn })
  }

  choices(name: string, values: readonly unknown[]): this {
    return this.option(name, { choices: values })
  }

  demandOption(name: string | string[], message?: string): this {
    for (const key of toArray(name)) this.option(key, { demandOption: message ?? true })
    return this
  }

  demandCommand(count = 1, message?: string): this {
    this.demandCommandCount = count
    if (message) this.demandCommandMessage = message
    return this
  }

  private demandCommandMessage: string | undefined

  strict(enabled = true): this {
    this.strictMode = enabled
    return this
  }

  help(enabled = true): this {
    this.helpEnabled = enabled
    return this
  }

  version(value: string): this {
    this.versionValue = value
    return this
  }

  usage(text: string): this {
    this.usageText = text
    return this
  }

  epilogue(text: string): this {
    this.epilogueText = text
    return this
  }

  example(command: string, description: string): this {
    this.examples.push({ command, description })
    return this
  }

  command(
    command: string | CommandModule,
    description?: string,
    builder?: CommandBuilder,
    handler?: CommandHandler,
  ): this {
    if (typeof command === 'object') {
      this.commands.push(command)
      return this
    }
    if (!handler) throw new TypeError('command requires a handler')
    const [name, ...aliasPart] = command.split('|')
    this.commands.push({
      command: name!.trim(),
      describe: description ?? '',
      builder,
      handler,
      aliases: aliasPart.map((alias) => alias.trim()),
    })
    return this
  }

  check(fn: CheckFunction): this {
    this.checks.push(fn)
    return this
  }

  middleware(fn: Middleware): this {
    this.middlewares.push(fn)
    return this
  }

  fail(handler: (error: YargsError) => void): this {
    this.failHandler = handler
    return this
  }

  configureOutput(config: { out?: (text: string) => void; err?: (text: string) => void }): this {
    this.output = { ...this.output, ...config }
    return this
  }

  exitProcess(onExit?: (code: number) => void): this {
    this.exitHandler = onExit ?? ((code) => {
      throw new YargsExitError('process.exit', 'help', code)
    })
    return this
  }

  /* ---------------------------------------------------------------- parsing */

  private tokenize(args: string[]): { values: Map<string, unknown>; positionals: string[]; unknown: string[] } {
    const values = new Map<string, unknown>()
    const positionals: string[] = []
    const unknown: string[] = []
    let literal = false

    for (let index = 0; index < args.length; index++) {
      const token = args[index]!
      if (literal) {
        positionals.push(token)
        continue
      }
      if (token === '--') {
        literal = true
        continue
      }
      if (token.startsWith('--')) {
        const body = token.slice(2)
        const equals = body.indexOf('=')
        const rawKey = equals === -1 ? body : body.slice(0, equals)
        const inline = equals === -1 ? undefined : body.slice(equals + 1)
        const negated = rawKey.startsWith('no-') && !this.optionConfigs.has(rawKey)
        const key = negated ? rawKey.slice(3) : rawKey
        if (!this.isKnown(key)) unknown.push(token)
        if (negated) {
          values.set(key, false)
          continue
        }
        const config = this.configFor(key)
        if (inline !== undefined) {
          values.set(key, this.pushValue(values.get(key), inline, config))
          continue
        }
        const next = args[index + 1]
        const expectsValue =
          config?.type !== 'boolean' && next !== undefined && (!next.startsWith('-') || /^-\d/.test(next))
        if (expectsValue) {
          values.set(key, this.pushValue(values.get(key), next!, config))
          index++
        } else {
          values.set(key, this.pushValue(values.get(key), true, config))
        }
        continue
      }
      if (token.startsWith('-') && token.length > 1 && !/^-\d/.test(token)) {
        const letters = token.slice(1).split('')
        for (let cursor = 0; cursor < letters.length; cursor++) {
          const letter = letters[cursor]!
          if (!this.isKnown(letter)) unknown.push(`-${letter}`)
          const config = this.configFor(letter)
          const rest = letters.slice(cursor + 1).join('')
          if (config?.type && config.type !== 'boolean' && rest !== '') {
            values.set(letter, this.pushValue(values.get(letter), rest, config))
            break
          }
          const next = args[index + 1]
          if (config?.type !== 'boolean' && rest === '' && next !== undefined && !next.startsWith('-')) {
            values.set(letter, this.pushValue(values.get(letter), next, config))
            index++
            break
          }
          values.set(letter, this.pushValue(values.get(letter), true, config))
        }
        continue
      }
      positionals.push(token)
    }

    return { values, positionals, unknown }
  }

  private pushValue(previous: unknown, value: unknown, config: OptionConfig | undefined): unknown {
    const isArray = config?.type === 'array' || Array.isArray(previous)
    if (previous === undefined) return isArray ? [value] : value
    if (isArray) return [...(Array.isArray(previous) ? previous : [previous]), value]
    return value
  }

  private isKnown(name: string): boolean {
    if (this.optionConfigs.has(name)) return true
    if (name === 'help' || name === 'version') return true
    if (this.strictMode) return false
    return true
  }

  private configFor(name: string): OptionConfig | undefined {
    return this.optionConfigs.get(name)
  }

  /** Parse the arguments and run the matching command. */
  async parseAsync(): Promise<Argv> {
    return this.parse()
  }

  async parse(): Promise<Argv> {
    try {
      const { values, positionals, unknown } = this.tokenize(this.rawArgs)

      if (this.helpEnabled && values.get('help') === true) {
        this.showHelp()
        this.finish('help', 0)
      }
      if (this.versionValue !== undefined && values.get('version') === true) {
        this.output.out(`${this.versionValue}\n`)
        this.finish('version', 0)
      }

      if (this.strictMode && unknown.length > 0) {
        this.report(`Unknown argument: ${unknown[0]}`, 'unknown-argument')
      }

      let argv: Argv = { _: [], $0: this.scriptName }

      // Command dispatch: the first positional may name a command.
      const command = this.commands.find((entry) =>
        [entry.command.split(/\s+/)[0]!, ...(entry.aliases ?? [])].includes(String(positionals[0])),
      )
      let remaining = positionals
      let positionalOffset = 0
      if (command) {
        remaining = positionals.slice(1)
        positionalOffset = 1
        command.builder?.(this)
      }

      for (const [key, value] of values) {
        const config = this.configFor(key)
        const resolved = config === undefined && typeof value === 'string' ? coercePrimitive(value, undefined) : value
        this.assignValue(argv, key, resolved)
      }
      this.applyAliases(argv)

      // Defaults and coercion for declared options.
      for (const [name, config] of this.optionConfigs) {
        if (argv[name] === undefined && config.default !== undefined) argv[name] = config.default
        if (argv[name] !== undefined) {
          argv[name] = this.finalize(name, argv[name], config)
        }
      }

      remaining.forEach((value, index) => {
        const declaration = this.positionalConfigs[index]
        if (!declaration) {
          argv._.push(isNumeric(value) ? Number(value) : value)
          return
        }
        let resolved: unknown = value
        if (declaration.config.choices && !declaration.config.choices.includes(resolved)) {
          this.report(
            `Invalid values:\n  Argument: ${declaration.name}, Given: ${String(resolved)}, Choices: ${declaration.config.choices.join(', ')}`,
            'invalid-value',
          )
        }
        resolved = coercePrimitive(resolved, declaration.config.type)
        if (declaration.config.coerce) resolved = declaration.config.coerce(resolved)
        argv[declaration.name] = resolved
        argv._.push(isNumeric(value) ? Number(value) : value)
      })

      for (const declaration of this.positionalConfigs) {
        if (argv[declaration.name] === undefined && declaration.config.default !== undefined) {
          argv[declaration.name] = declaration.config.default
        }
        if (declaration.config.demandOption && argv[declaration.name] === undefined) {
          this.report(`Missing required argument: ${declaration.name}`, 'missing-argument')
        }
      }

      // Required options.
      for (const [name, config] of this.optionConfigs) {
        if (!config.demandOption) continue
        const value = argv[name] ?? argv[camelize(name)]
        if (value === undefined) {
          const message = typeof config.demandOption === 'string' ? config.demandOption : `Missing required argument: ${name}`
          this.report(message, 'missing-argument')
        }
      }

      for (const middleware of this.middlewares) {
        const patch = middleware(argv)
        if (patch) Object.assign(argv, patch)
      }

      for (const check of this.checks) {
        const result = check(argv)
        if (result === false) this.report('Argument check failed', 'check-failed')
        if (typeof result === 'string') this.report(result, 'check-failed')
      }

      if (command) {
        await command.handler(argv)
      } else if (this.demandCommandCount !== undefined && remaining.length === 0) {
        this.report(this.demandCommandMessage ?? 'Not enough non-option arguments: got 0, need at least 1', 'missing-command')
      }

      void positionalOffset
      this.parsed = argv
      return argv
    } catch (error) {
      if (error instanceof YargsExitError) {
        if (error.exitCode !== 0 && !this.failHandler && this.showHelpAfterError) this.showHelp()
        throw error
      }
      throw error
    }
  }

  get argv(): Argv {
    return this.parsed ?? { _: [], $0: this.scriptName }
  }

  private assignValue(argv: Argv, key: string, value: unknown): void {
    if (key.includes('.')) {
      const parts = key.split('.')
      let cursor: Record<string, unknown> = argv
      for (const part of parts.slice(0, -1)) {
        if (typeof cursor[part] !== 'object' || cursor[part] === null) cursor[part] = {}
        cursor = cursor[part] as Record<string, unknown>
      }
      cursor[parts[parts.length - 1]!] = value
      return
    }
    argv[key] = value
    argv[camelize(key)] = value
  }

  private applyAliases(argv: Argv): void {
    for (const [name, config] of this.optionConfigs) {
      const aliases = toArray(config.alias)
      for (const alias of aliases) {
        if (argv[alias] !== undefined) {
          argv[name] = argv[alias]
          argv[camelize(name)] = argv[alias]
        } else if (argv[name] !== undefined) {
          argv[alias] = argv[name]
          argv[camelize(alias)] = argv[name]
        }
      }
    }
  }

  private finalize(name: string, value: unknown, config: OptionConfig): unknown {
    if (config.choices && !config.choices.includes(value)) {
      this.report(
        `Invalid values:\n  Argument: ${name}, Given: ${String(value)}, Choices: ${config.choices.join(', ')}`,
        'invalid-value',
      )
    }
    let resolved = coercePrimitive(value, config.type)
    if (config.coerce) resolved = config.coerce(resolved)
    return resolved
  }

  private report(message: string, kind: YargsError['kind']): never {
    this.output.err(`${message}\n`)
    if (this.failHandler) this.failHandler({ message, kind })
    throw new YargsExitError(message, kind)
  }

  private finish(kind: 'help' | 'version', code: number): never {
    if (this.exitHandler) {
      this.exitHandler(code)
      throw new YargsExitError(kind, kind, code)
    }
    throw new YargsExitError(kind, kind, code)
  }

  /* ------------------------------------------------------------------- help */

  getHelp(): string {
    const lines: string[] = []
    const usage = this.usageText ?? `${this.scriptName} [command] [options]`
    lines.push(`Usage: ${usage}`)
    const visibleOptions = [...this.optionConfigs.entries()].filter(([, config]) => !config.hidden)
    const seen = new Set<string>()
    const rows: Array<{ flags: string; description: string }> = []
    for (const [name, config] of visibleOptions) {
      const canonical = toArray(config.alias).includes(name) ? String(toArray(config.alias).find((alias) => alias !== name)) : name
      if (seen.has(canonical)) continue
      seen.add(canonical)
      const aliases = toArray(config.alias).filter((alias) => alias !== canonical)
      const flags = [`--${canonical}`, ...aliases.map((alias) => (alias.length === 1 ? `-${alias}` : `--${alias}`))].join(', ')
      const suffix = config.type && config.type !== 'boolean' ? ` <${config.type}>` : ''
      rows.push({ flags: `${flags}${suffix}`, description: config.describe ?? '' })
    }
    if (this.helpEnabled) rows.push({ flags: '--help', description: 'Show help' })
    if (this.versionValue !== undefined) rows.push({ flags: '--version', description: 'Show version number' })
    if (rows.length > 0) {
      lines.push('', 'Options:')
      const width = Math.max(...rows.map((row) => row.flags.length))
      for (const row of rows) lines.push(`  ${row.flags.padEnd(width)}  ${row.description}`.trimEnd())
    }
    if (this.commands.length > 0) {
      lines.push('', 'Commands:')
      const width = Math.max(...this.commands.map((command) => command.command.length))
      for (const command of this.commands) lines.push(`  ${command.command.padEnd(width)}  ${command.describe}`)
    }
    if (this.examples.length > 0) {
      lines.push('', 'Examples:')
      for (const example of this.examples) lines.push(`  ${example.command}  ${example.description}`)
    }
    if (this.epilogueText) lines.push('', this.epilogueText)
    return `${lines.join('\n')}\n`
  }

  showHelp(): void {
    this.output.out(this.getHelp())
  }
}

function toArray<T>(value: T | T[] | undefined): T[] {
  if (value === undefined) return []
  return Array.isArray(value) ? value : [value]
}

export function yargs(argv: string[] = [], scriptName = 'script'): Yargs {
  return new Yargs(argv, scriptName)
}

export default yargs
