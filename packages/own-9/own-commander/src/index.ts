// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Command line framework.
 *
 * A dependency-free replacement for `commander` with the pieces we rely on:
 * typed options (boolean, required value, optional value, variadic, negatable),
 * declared arguments (required, optional, variadic), nested subcommands, action
 * handlers, lifecycle hooks, generated help and version output, and an
 * overridable exit path so tests never terminate the process.
 */

export type OptionKind = 'boolean' | 'value' | 'optional' | 'variadic'

export interface OptionDefinition {
  flags: string
  description: string
  kind: OptionKind
  short?: string
  long?: string
  /** Attribute name on `opts()`, camelCased. */
  name: string
  defaultValue?: unknown
  /** Negatable (`--no-color`) options default to true. */
  negate: boolean
  required: boolean
  hidden: boolean
  choices?: string[]
  coerce?: (value: string) => unknown
}

export type ArgumentKind = 'required' | 'optional' | 'variadic'

export interface ArgumentDefinition {
  name: string
  description: string
  kind: ArgumentKind
  defaultValue?: unknown
  choices?: string[]
  coerce?: (value: string) => unknown
}

export interface OptionSpec {
  hidden?: boolean
  required?: boolean
  choices?: string[]
  coerce?: (value: string) => unknown
}

export interface ArgumentSpec {
  choices?: string[]
  coerce?: (value: string) => unknown
}

export type ActionHandler = (...args: unknown[]) => unknown | Promise<unknown>
export type HookName = 'preAction' | 'postAction' | 'preSubcommand'
export type HookHandler = (command: Command, actionCommand: Command) => unknown | Promise<unknown>

export interface CommandOptions {
  hidden?: boolean
  isDefault?: boolean
}

export class CommanderError extends Error {
  readonly code: string
  readonly exitCode: number
  constructor(message: string, code: string, exitCode = 1) {
    super(message)
    this.name = 'CommanderError'
    this.code = code
    this.exitCode = exitCode
  }
}

export interface OutputConfiguration {
  writeOut: (text: string) => void
  writeErr: (text: string) => void
}

const CAMEL_PATTERN = /-([a-z])/g

export function camelCase(value: string): string {
  return value.replace(CAMEL_PATTERN, (_, char: string) => char.toUpperCase())
}

function parseFlags(flags: string): { short?: string; long?: string; kind: OptionKind; negate: boolean } {
  let kind: OptionKind = 'boolean'
  let negate = false
  let short: string | undefined
  let long: string | undefined

  for (const raw of flags.split(/[ ,|]+/)) {
    const token = raw.trim()
    if (token === '') continue

    if (/^<.*\.\.\.>$/.test(token) || /^\[.*\.\.\.\]$/.test(token)) {
      kind = 'variadic'
      continue
    }
    if (/^<.+>$/.test(token)) {
      kind = 'value'
      continue
    }
    if (/^\[.+\]$/.test(token)) {
      if (kind === 'boolean') kind = 'optional'
      continue
    }

    if (token.startsWith('--')) {
      let name = token.slice(2)
      const attached = /^(.*?)(<|\.\.\.|\[)/.exec(name)
      if (attached) {
        name = attached[1]!
        const marker = attached[2]!
        if (marker === '...') kind = 'variadic'
        else if (marker === '<') kind = name.includes('[') ? 'optional' : 'value'
        else kind = 'optional'
      }
      if (name.endsWith('...')) {
        name = name.slice(0, -3)
        kind = 'variadic'
      }
      if (name.startsWith('no-')) {
        negate = true
        name = name.slice(3)
      }
      long = name
    } else if (token.startsWith('-')) {
      short = token.slice(1)
    }
  }

  return { short, long, kind, negate }
}

export class Command {
  name: string
  descriptionText = ''
  versionText: string | undefined
  usageText: string | undefined
  private options: OptionDefinition[] = []
  private argumentDefs: ArgumentDefinition[] = []
  private subcommands: Command[] = []
  private actionHandler: ActionHandler | undefined
  private hooks = new Map<HookName, HookHandler[]>()
  private aliases: string[] = []
  private output: OutputConfiguration = {
    writeOut: (text) => process.stdout.write(text),
    writeErr: (text) => process.stderr.write(text),
  }
  private exitHandler: ((code: number) => void) | undefined
  private helpEnabled = true
  private versionEnabled = true
  private allowExcessArguments = true
  private allowUnknownOption = false
  private parsedOptions: Record<string, unknown> = {}
  private parsedArgs: unknown[] = []
  private rawArgs: string[] = []
  private parent: Command | undefined
  hidden: boolean
  isDefault: boolean

  constructor(name = '') {
    this.name = name
    const parts = name.split(/\s+/)
    this.hidden = false
    this.isDefault = false
    if (parts.length > 1) {
      this.name = parts[0]!
      for (const part of parts.slice(1)) this.argument(part, '')
    }
    this.addOption('-h, --help', 'display help for command')
  }

  /* ---------------------------------------------------------------- options */

  addOption(flags: string, description = '', defaultValue?: unknown, spec: OptionSpec = {}): this {
    const parsed = parseFlags(flags)
    const name = camelCase(parsed.long ?? parsed.short ?? flags)
    const definition: OptionDefinition = {
      flags,
      description,
      kind: parsed.kind,
      short: parsed.short,
      long: parsed.long,
      name,
      defaultValue: parsed.negate ? true : defaultValue,
      negate: parsed.negate,
      required: spec.required ?? false,
      hidden: spec.hidden ?? false,
      choices: spec.choices,
      coerce: spec.coerce,
    }
    this.options.push(definition)
    return this
  }

  option(flags: string, description = '', defaultValue?: unknown, spec?: OptionSpec): this {
    return this.addOption(flags, description, defaultValue, spec)
  }

  requiredOption(flags: string, description = '', defaultValue?: unknown, spec: OptionSpec = {}): this {
    return this.addOption(flags, description, defaultValue, { ...spec, required: true })
  }

  /* -------------------------------------------------------------- arguments */

  argument(name: string, description = '', defaultValue?: unknown, spec: ArgumentSpec = {}): this {
    const trimmed = name.trim()
    const kind: ArgumentKind = /^<.+(\.\.\.)?>$/.test(trimmed) && trimmed.includes('...')
      ? 'variadic'
      : trimmed.startsWith('<')
        ? 'required'
        : /^\[.+(\.\.\.)?\]$/.test(trimmed) && trimmed.includes('...')
          ? 'variadic'
          : 'optional'
    const bare = trimmed.replace(/[[\]<>.]/g, '').trim()
    this.argumentDefs.push({ name: bare, description, kind, defaultValue, choices: spec.choices, coerce: spec.coerce })
    return this
  }

  arguments(names: string): this {
    for (const part of names.split(/\s+/)) if (part !== '') this.argument(part, '')
    return this
  }

  /* --------------------------------------------------------------- commands */

  command(nameAndArgs: string, description?: string | CommandOptions): Command {
    const child = new Command(nameAndArgs)
    if (typeof description === 'string') child.description(description)
    else if (description) {
      child.hidden = description.hidden ?? false
      child.isDefault = description.isDefault ?? false
    }
    child.parent = this
    this.subcommands.push(child)
    return child
  }

  addCommand(command: Command): this {
    command.parent = this
    this.subcommands.push(command)
    return this
  }

  action(handler: ActionHandler): this {
    this.actionHandler = handler
    return this
  }

  description(text: string): this {
    this.descriptionText = text
    return this
  }

  version(value: string, flags = '-V, --version'): this {
    this.versionText = value
    const parsed = parseFlags(flags)
    this.addOption(flags, 'output the version number', undefined, { hidden: false })
    void parsed
    return this
  }

  usage(text: string): this {
    this.usageText = text
    return this
  }

  alias(value: string): this {
    this.aliases.push(value)
    return this
  }

  hook(name: HookName, handler: HookHandler): this {
    const list = this.hooks.get(name) ?? []
    list.push(handler)
    this.hooks.set(name, list)
    return this
  }

  allowExcessArgumentsHandler(allow = true): this {
    this.allowExcessArguments = allow
    return this
  }

  allowUnknownOptions(allow = true): this {
    this.allowUnknownOption = allow
    return this
  }

  disableHelp(): this {
    this.helpEnabled = false
    return this
  }

  configureOutput(config: Partial<OutputConfiguration>): this {
    this.output = { ...this.output, ...config }
    return this
  }

  exitOverride(handler?: (code: number) => void): this {
    this.exitHandler = handler ?? ((code) => {
      throw new CommanderError('process.exit', 'commander.exit', code)
    })
    return this
  }

  /* ----------------------------------------------------------------- output */

  helpInformation(): string {
    const lines: string[] = []
    const usage =
      this.usageText ??
      [this.name, ...this.argumentDefs.map((arg) => this.formatArgument(arg)), '[options]', this.subcommands.length ? '[command]' : '']
        .filter(Boolean)
        .join(' ')
    lines.push(`Usage: ${usage}`)
    if (this.descriptionText) lines.push('', this.descriptionText)
    if (this.argumentDefs.length > 0) {
      lines.push('', 'Arguments:')
      const width = Math.max(...this.argumentDefs.map((arg) => arg.name.length))
      for (const arg of this.argumentDefs) lines.push(`  ${arg.name.padEnd(width)}  ${arg.description}`)
    }
    const visible = this.options.filter((option) => !option.hidden)
    if (visible.length > 0) {
      lines.push('', 'Options:')
      const formatted = visible.map((option) => ({ flags: option.flags, description: option.description }))
      const width = Math.max(...formatted.map((entry) => entry.flags.length))
      for (const entry of formatted) lines.push(`  ${entry.flags.padEnd(width)}  ${entry.description}`)
    }
    const subs = this.subcommands.filter((sub) => !sub.hidden)
    if (subs.length > 0) {
      lines.push('', 'Commands:')
      const width = Math.max(...subs.map((sub) => sub.name.length))
      for (const sub of subs) lines.push(`  ${sub.name.padEnd(width)}  ${sub.descriptionText}`)
    }
    return `${lines.join('\n')}\n`
  }

  private formatArgument(arg: ArgumentDefinition): string {
    if (arg.kind === 'required') return `<${arg.name}>`
    if (arg.kind === 'variadic') return `[${arg.name}...]`
    return `[${arg.name}]`
  }

  outputHelp(): void {
    this.output.writeOut(this.helpInformation())
  }

  /* ------------------------------------------------------------------ parse */

  opts<T extends Record<string, unknown> = Record<string, unknown>>(): T {
    return this.parsedOptions as T
  }

  get processedArgs(): unknown[] {
    return this.parsedArgs
  }

  get args(): string[] {
    return this.rawArgs
  }

  /** All options, including inherited from parents. */
  optionsList(): OptionDefinition[] {
    return [...this.options]
  }

  async parseAsync(argv = process.argv, options: { from?: 'node' | 'user' } = {}): Promise<this> {
    await this.parse(argv, options)
    return this
  }

  async parse(argv = process.argv, options: { from?: 'node' | 'user' } = {}): Promise<this> {
    const from = options.from ?? 'node'
    const args = from === 'node' ? argv.slice(2) : [...argv]
    await this.parseInternal(args)
    return this
  }

  private async parseInternal(args: string[]): Promise<void> {
    this.parsedOptions = {}
    this.parsedArgs = []
    this.rawArgs = args

    for (const option of this.options) {
      if (option.defaultValue !== undefined) {
        this.parsedOptions[option.name] = option.coerce ? option.coerce(String(option.defaultValue)) : option.defaultValue
      } else if (option.negate) this.parsedOptions[option.name] = true
    }

    const positionals: string[] = []
    let index = 0
    let literal = false

    while (index < args.length) {
      const token = args[index]!
      if (literal) {
        positionals.push(token)
        index++
        continue
      }
      if (token === '--') {
        literal = true
        index++
        continue
      }
      const sub = this.subcommands.find((entry) => entry.name === token || entry.aliases.includes(token))
      if (sub) {
        await this.runHooks('preSubcommand', sub)
        await sub.parseInternal(args.slice(index + 1))
        return
      }
      if (token.startsWith('--') && token.length > 2) {
        const [flag, inlineValue] = splitFlag(token)
        const option = this.options.find((entry) => entry.long === flag || (entry.negate && `no-${entry.long}` === flag))
        if (!option) {
          if (this.allowUnknownOption) {
            positionals.push(token)
            index++
            continue
          }
          this.fail(`unknown option '${token}'`, 'commander.unknownOption')
        }
        index = this.consumeOption(option!, args, index, inlineValue)
        continue
      }
      if (token.startsWith('-') && token.length > 1 && !/^-\d/.test(token)) {
        const letters = token.slice(1).split('')
        let next = index + 1
        for (let cursor = 0; cursor < letters.length; cursor++) {
          const letter = letters[cursor]!
          const option = this.options.find((entry) => entry.short === letter)
          if (!option) {
            if (this.allowUnknownOption) continue
            this.fail(`unknown option '-${letter}'`, 'commander.unknownOption')
          }
          const rest = letters.slice(cursor + 1).join('')
          const inline = rest === '' ? undefined : rest
          if (option!.kind !== 'boolean') {
            next = this.consumeOption(option!, args, index, inline)
            break
          }
          this.assignOption(option!, true)
        }
        index = next
        continue
      }
      positionals.push(token)
      index++
    }

    // Version and help short-circuit before validation.
    if (this.versionText !== undefined && this.parsedOptions.version === true) {
      this.output.writeOut(`${this.versionText}\n`)
      this.exit(0)
      return
    }
    if (this.helpEnabled && this.parsedOptions.help === true) {
      this.outputHelp()
      this.exit(0)
      return
    }

    for (const option of this.options) {
      if (option.required && this.parsedOptions[option.name] === undefined) {
        this.fail(`required option '${option.flags}' not specified`, 'commander.missingMandatoryOptionValue')
      }
    }

    const subcommand = this.resolveSubcommand(positionals[0])
    if (subcommand) {
      const rest = positionals.slice(1)
      await this.runHooks('preSubcommand', subcommand)
      await subcommand.parseInternal(rest)
      return
    }

    this.assignPositionals(positionals)
    await this.runHooks('preAction', this)
    if (this.actionHandler) await this.actionHandler(...this.parsedArgs, this.parsedOptions)
    await this.runHooks('postAction', this)
  }

  private resolveSubcommand(token: string | undefined): Command | undefined {
    if (this.subcommands.length === 0) return undefined
    if (token) {
      const found = this.subcommands.find((sub) => sub.name === token || sub.aliases.includes(token))
      if (found) return found
    }
    return this.subcommands.find((sub) => sub.isDefault)
  }

  private async runHooks(name: HookName, actionCommand: Command): Promise<void> {
    const chain: Command[] = []
    let current: Command | undefined = this
    while (current) {
      chain.unshift(current)
      current = current.parent
    }
    for (const command of chain) {
      for (const hook of command.hooks.get(name) ?? []) await hook(command, actionCommand)
    }
  }

  private consumeOption(option: OptionDefinition, args: string[], index: number, inline: string | undefined): number {
    if (option.kind === 'boolean') {
      this.assignOption(option, true)
      return index + 1
    }
    if (option.kind === 'variadic') {
      const values: string[] = []
      let cursor = index + 1
      while (cursor < args.length && !args[cursor]!.startsWith('-')) values.push(args[cursor++]!)
      this.assignOption(option, this.applyCoercion(option, values))
      return cursor
    }
    if (inline !== undefined) {
      this.assignOption(option, this.applyCoercion(option, inline))
      return index + 1
    }
    const next = args[index + 1]
    if (next === undefined || (next.startsWith('-') && option.kind === 'value')) {
      if (option.kind === 'optional') {
        this.assignOption(option, true)
        return index + 1
      }
      this.fail(`option '${option.flags}' argument missing`, 'commander.optionMissingArgument')
    }
    this.assignOption(option, this.applyCoercion(option, next!))
    return index + 2
  }

  private applyCoercion(option: OptionDefinition, value: unknown): unknown {
    if (option.choices && typeof value === 'string' && !option.choices.includes(value)) {
      this.fail(`option '${option.flags}' must be one of: ${option.choices.join(', ')}`, 'commander.invalidOptionArgument')
    }
    if (option.coerce && typeof value === 'string') return option.coerce(value)
    if (Array.isArray(value) && option.coerce) return value.map((entry) => option.coerce!(entry))
    return value
  }

  private assignOption(option: OptionDefinition, value: unknown): void {
    if (option.negate) {
      this.parsedOptions[option.name] = value === true ? false : true
      return
    }
    if (option.kind === 'variadic') {
      const existing = this.parsedOptions[option.name]
      const next = Array.isArray(value) ? value : [value]
      this.parsedOptions[option.name] = Array.isArray(existing) ? [...existing, ...next] : next
      return
    }
    this.parsedOptions[option.name] = value
  }

  private assignPositionals(values: string[]): void {
    let cursor = 0
    for (const argument of this.argumentDefs) {
      if (argument.kind === 'variadic') {
        const rest = values.slice(cursor)
        this.parsedArgs.push(rest.length === 0 ? (argument.defaultValue ?? []) : rest)
        cursor = values.length
        continue
      }
      const value = values[cursor]
      if (value === undefined) {
        if (argument.kind === 'required' && argument.defaultValue === undefined) {
          this.fail(`missing required argument '${argument.name}'`, 'commander.missingArgument')
        }
        this.parsedArgs.push(argument.defaultValue)
        continue
      }
      if (argument.choices && !argument.choices.includes(value)) {
        this.fail(`argument '${argument.name}' must be one of: ${argument.choices.join(', ')}`, 'commander.invalidArgument')
      }
      this.parsedArgs.push(argument.coerce ? argument.coerce(value) : value)
      cursor++
    }
    if (!this.allowExcessArguments && cursor < values.length) {
      this.fail(`too many arguments: ${values.slice(cursor).join(' ')}`, 'commander.excessArguments')
    }
    if (this.argumentDefs.length === 0) this.parsedArgs = values
  }

  private fail(message: string, code: string): never {
    const error = new CommanderError(`error: ${message}`, code)
    this.output.writeErr(`${error.message}\n`)
    if (this.exitHandler) {
      this.exitHandler(1)
      throw error
    }
    throw error
  }

  private exit(code: number): void {
    if (this.exitHandler) {
      this.exitHandler(code)
      return
    }
    if (typeof process !== 'undefined' && typeof process.exit === 'function') process.exit(code)
  }
}

function splitFlag(token: string): [string, string | undefined] {
  const body = token.slice(2)
  const equals = body.indexOf('=')
  if (equals === -1) return [body, undefined]
  return [body.slice(0, equals), body.slice(equals + 1)]
}

export function createCommand(name?: string): Command {
  return new Command(name)
}
