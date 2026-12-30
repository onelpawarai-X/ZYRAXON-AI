// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * npm configuration: layered npmrc files, environment variables, argv,
 * typed definitions, validation and credential helpers.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, isAbsolute, join, resolve } from "node:path"
import { valid as validSemver } from "@zyraxon-ai/own-semver"
import { parseIni, stringifyIni, type IniValue } from "./ini.ts"

export * from "./ini.ts"

export type ConfigType = "String" | "Number" | "Boolean" | "Path" | "URL" | "SemVer" | "List" | "Null"

export interface ConfigDefinition {
  key: string
  type: ConfigType
  default?: unknown
  description?: string
  deprecated?: string
  short?: string
  envExport?: boolean
}

export class ConfigError extends Error {
  readonly code: string
  readonly key?: string

  constructor(message: string, code = "ECONFIG", key?: string) {
    super(message)
    this.name = "ConfigError"
    this.code = code
    this.key = key
  }
}

const def = (key: string, type: ConfigType, defaultValue?: unknown, description?: string, short?: string): ConfigDefinition => ({
  key,
  type,
  default: defaultValue,
  description,
  short,
})

/** Built-in npm configuration definitions (typed subset of npm's own list). */
export const definitions: ConfigDefinition[] = [
  def("_auth", "String", undefined, "Base64-encoded authentication string"),
  def("_authToken", "String", undefined, "Registry authentication token"),
  def("access", "String", "restricted", "Default access level for scoped packages"),
  def("all", "Boolean", false, "Operate on all packages"),
  def("audit", "Boolean", true, "Run an audit after install"),
  def("audit-level", "String", "high", "Minimum vulnerability level that fails the audit"),
  def("bin-links", "Boolean", true, "Create symlinks for package executables"),
  def("ca", "String", undefined, "Certificate authority"),
  def("cache", "Path", join(homedir(), ".npm"), "Cache directory"),
  def("certfile", "Path", undefined, "Client certificate file"),
  def("color", "Boolean", true, "Enable colour output"),
  def("depth", "Number", Infinity, "Dependency tree depth"),
  def("dev", "Boolean", true, "Include dev dependencies"),
  def("dry-run", "Boolean", false, "Report without making changes"),
  def("editor", "String", process.env.EDITOR ?? "vi", "Editor used by npm edit"),
  def("engine-strict", "Boolean", false, "Refuse packages whose engines do not match"),
  def("fetch-retries", "Number", 2, "Retries for failed fetches"),
  def("fetch-retry-factor", "Number", 10, "Exponential factor for fetch retries"),
  def("fetch-retry-mintimeout", "Number", 10_000, "Minimum fetch retry timeout"),
  def("fetch-retry-maxtimeout", "Number", 60_000, "Maximum fetch retry timeout"),
  def("force", "Boolean", false, "Force unsafe operations", "f"),
  def("fund", "Boolean", true, "Show funding information"),
  def("git", "String", "git", "Git binary to use"),
  def("global", "Boolean", false, "Operate globally", "g"),
  def("globalconfig", "Path", join(homedir(), ".npmrc"), "Global npmrc path"),
  def("https-proxy", "URL", undefined, "HTTPS proxy"),
  def("ignore-scripts", "Boolean", false, "Do not run package scripts"),
  def("include", "List", [], "Dependency types to include"),
  def("init-author-name", "String", "", "Default author name"),
  def("init-author-email", "String", "", "Default author email"),
  def("init-author-url", "String", "", "Default author URL"),
  def("init-license", "String", "ISC", "Default license"),
  def("init-version", "SemVer", "1.0.0", "Default initial version"),
  def("json", "Boolean", false, "Emit JSON output"),
  def("key", "String", undefined, "Client key"),
  def("legacy-peer-deps", "Boolean", false, "Ignore peer dependency conflicts"),
  def("link", "Boolean", false, "Link packages instead of installing"),
  def("loglevel", "String", "notice", "Log level"),
  def("logs-dir", "Path", undefined, "Log directory"),
  def("logs-max", "Number", 10, "Number of logs to keep"),
  def("maxsockets", "Number", 15, "Maximum concurrent sockets"),
  def("noproxy", "List", [], "Hosts that bypass the proxy"),
  def("offline", "Boolean", false, "Never touch the network"),
  def("omit", "List", [], "Dependency types to omit"),
  def("optional", "Boolean", true, "Include optional dependencies"),
  def("otp", "String", undefined, "One-time password"),
  def("package-lock", "Boolean", true, "Write a package-lock.json"),
  def("package-lock-only", "Boolean", false, "Only update the lockfile"),
  def("parseable", "Boolean", false, "Machine-parseable output"),
  def("prefer-offline", "Boolean", false, "Prefer cache over the network"),
  def("prefer-online", "Boolean", false, "Revalidate cache entries"),
  def("prefix", "Path", undefined, "Global install prefix"),
  def("production", "Boolean", undefined, "Alias for --omit=dev"),
  def("progress", "Boolean", true, "Show progress bars"),
  def("provenance", "Boolean", false, "Generate provenance attestations"),
  def("proxy", "URL", undefined, "HTTP proxy"),
  def("registry", "URL", "https://registry.npmjs.org/", "Default registry"),
  def("save", "Boolean", true, "Save dependencies to package.json"),
  def("save-dev", "Boolean", false, "Save as a dev dependency"),
  def("save-exact", "Boolean", false, "Save exact versions"),
  def("save-optional", "Boolean", false, "Save as an optional dependency"),
  def("save-peer", "Boolean", false, "Save as a peer dependency"),
  def("scope", "String", "", "Default scope"),
  def("script-shell", "Path", undefined, "Shell used for lifecycle scripts"),
  def("strict-peer-deps", "Boolean", false, "Fail on peer dependency conflicts"),
  def("strict-ssl", "Boolean", true, "Validate TLS certificates"),
  def("tag", "String", "latest", "Default dist-tag"),
  def("umask", "Number", 0o022, "File creation mask"),
  def("unicode", "Boolean", false, "Use unicode output"),
  def("update-notifier", "Boolean", true, "Check for updates"),
  def("user-agent", "String", "zyraxon-own/0.1.0", "User agent"),
  def("userconfig", "Path", join(homedir(), ".npmrc"), "User npmrc path"),
  def("workspaces", "Boolean", false, "Enable workspaces"),
  def("yes", "Boolean", false, "Answer yes to prompts", "y"),
]

export interface ConfigOptions {
  argv?: string[]
  env?: NodeJS.ProcessEnv
  cwd?: string
  /** Directory that holds `etc/npmrc` (defaults to the install prefix). */
  globalPrefix?: string
  definitions?: ConfigDefinition[]
  /** Treat unknown keys as errors instead of warnings. Default false. */
  strict?: boolean
}

type ConfigSource = "default" | "global" | "user" | "project" | "env" | "argv" | "cli"

interface ValueRecord {
  value: unknown
  source: ConfigSource
}

const NPM_CONFIG_PREFIX = "npm_config_"

export class Config {
  data: Record<string, unknown> = {}
  readonly warnings: string[] = []
  readonly errors: string[] = []
  readonly cwd: string
  readonly globalPrefix: string
  private readonly env: NodeJS.ProcessEnv
  private readonly argv: string[]
  private readonly defs = new Map<string, ConfigDefinition>()
  private readonly sources = new Map<string, ConfigSource>()
  private readonly strict: boolean

  constructor(options: ConfigOptions = {}) {
    this.cwd = resolve(options.cwd ?? process.cwd())
    this.env = options.env ?? process.env
    this.argv = options.argv ?? []
    this.globalPrefix = options.globalPrefix ?? this.env.PREFIX ?? dirname(process.execPath)
    this.strict = Boolean(options.strict)
    for (const definition of options.definitions ?? definitions) this.defs.set(definition.key, definition)
  }

  /** Loads defaults, npmrc layers, environment and argv in precedence order. */
  load(): this {
    this.data = {}
    this.sources.clear()
    this.warnings.length = 0
    this.errors.length = 0

    for (const definition of this.defs.values()) {
      if (definition.default !== undefined) {
        this.data[definition.key] = definition.default
        this.sources.set(definition.key, "default")
      }
    }

    this.loadFile(join(this.globalPrefix, "etc", "npmrc"), "global")
    this.loadFile(this.env.npm_config_userconfig ?? join(homedir(), ".npmrc"), "user")
    this.loadFile(join(this.cwd, ".npmrc"), "project")
    this.loadEnv()
    this.loadArgv()
    return this
  }

  private loadFile(path: string, source: ConfigSource): void {
    if (!existsSync(path)) return
    let content: string
    try {
      content = readFileSync(path, "utf8")
    } catch (error) {
      this.warnings.push(`cannot read ${path}: ${(error as Error).message}`)
      return
    }
    const parsed = parseIni(content, this.env)
    for (const [key, value] of Object.entries(parsed)) this.assign(key, value, source)
  }

  private loadEnv(): void {
    for (const [rawKey, rawValue] of Object.entries(this.env)) {
      if (rawValue === undefined) continue
      if (!rawKey.toLowerCase().startsWith(NPM_CONFIG_PREFIX)) continue
      const key = rawKey.slice(NPM_CONFIG_PREFIX.length).replace(/_/g, "-")
      this.assign(key, rawValue, "env")
    }
  }

  private loadArgv(): void {
    const argv = this.argv
    for (let index = 0; index < argv.length; index++) {
      const argument = argv[index]!
      if (!argument.startsWith("-")) continue
      const short = argument.startsWith("--") ? undefined : argument.slice(1)
      let key: string
      let value: string | boolean

      if (short) {
        const definition = [...this.defs.values()].find((candidate) => candidate.short === short)
        if (!definition) continue
        key = definition.key
        value = true
      } else {
        const body = argument.slice(2)
        const equals = body.indexOf("=")
        if (equals !== -1) {
          key = body.slice(0, equals)
          value = body.slice(equals + 1)
        } else if (body.startsWith("no-")) {
          key = body.slice(3)
          value = false
        } else {
          key = body
          const next = argv[index + 1]
          if (next !== undefined && !next.startsWith("-")) {
            value = next
            index++
          } else value = true
        }
      }
      this.assign(key, value, "cli")
    }
  }

  private assign(key: string, rawValue: IniValue | string | boolean, source: ConfigSource): void {
    const normalized = key.trim()
    const definition = this.defs.get(normalized)
    if (!definition) {
      this.data[normalized] = rawValue
      this.sources.set(normalized, source)
      const message = `unknown config key: ${normalized}`
      if (this.strict) this.errors.push(message)
      else this.warnings.push(message)
      return
    }
    if (definition.deprecated) this.warnings.push(`${normalized} is deprecated: ${definition.deprecated}`)
    const { value, warning } = this.coerce(definition, rawValue)
    if (warning) {
      this.warnings.push(warning)
      return
    }
    this.data[normalized] = value
    this.sources.set(normalized, source)
  }

  private coerce(definition: ConfigDefinition, rawValue: unknown): { value?: unknown; warning?: string } {
    const invalid = (): { warning: string } => ({
      warning: `invalid value for ${definition.key} (${definition.type}): ${String(rawValue)}`,
    })

    if (Array.isArray(rawValue)) {
      if (definition.type === "List") return { value: rawValue.map(String) }
      return { value: rawValue.at(-1) === undefined ? undefined : this.coerce(definition, rawValue.at(-1)).value }
    }

    const text = typeof rawValue === "boolean" ? String(rawValue) : String(rawValue ?? "")

    switch (definition.type) {
      case "Boolean": {
        const normalized = text.trim().toLowerCase()
        if (["", "true", "1", "yes", "on"].includes(normalized)) return { value: true }
        if (["false", "0", "no", "off"].includes(normalized)) return { value: false }
        return invalid()
      }
      case "Number": {
        if (text.trim() === "Infinity") return { value: Infinity }
        const number = Number(text)
        if (!Number.isFinite(number)) return invalid()
        return { value: number }
      }
      case "Path": {
        const expanded = text.startsWith("~/") ? join(homedir(), text.slice(2)) : text
        return { value: isAbsolute(expanded) ? expanded : resolve(this.cwd, expanded) }
      }
      case "URL": {
        try {
          return { value: new URL(text).toString() }
        } catch {
          return invalid()
        }
      }
      case "SemVer": {
        const version = validSemver(text)
        if (!version) return invalid()
        return { value: version }
      }
      case "List": {
        const list = text
          .split(/[\s,]+/)
          .map((entry) => entry.trim())
          .filter(Boolean)
        return { value: list }
      }
      case "Null": {
        if (text.trim() !== "") return invalid()
        return { value: null }
      }
      default:
        return { value: text }
    }
  }

  get(key: string): unknown {
    return this.data[key]
  }

  set(key: string, value: unknown, source: ConfigSource = "cli"): this {
    this.assign(key, value as string | boolean, source)
    return this
  }

  delete(key: string): this {
    delete this.data[key]
    this.sources.delete(key)
    return this
  }

  isDefault(key: string): boolean {
    return (this.sources.get(key) ?? "default") === "default"
  }

  sourceOf(key: string): ConfigSource | undefined {
    return this.sources.get(key)
  }

  /** Flat object of every value (npm-compatible `flatten`). */
  flatten(): Record<string, unknown> {
    return { ...this.data }
  }

  toJSON(): Record<string, unknown> {
    return this.flatten()
  }

  /** Serialises non-default values, optionally filtered by prefix. */
  toIni(options: { only?: string[]; exclude?: string[] } = {}): string {
    const output: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(this.data)) {
      if (options.only) {
        if (!options.only.includes(key)) continue
      } else if (key === "userconfig" || key === "globalconfig") {
        // File locations are derived, not settings to persist.
        continue
      }
      if (options.exclude?.includes(key)) continue
      if (this.isDefault(key)) continue
      output[key] = value
    }
    return stringifyIni(output)
  }

  /** Persists current non-default values to an npmrc file. */
  save(type: "user" | "project" | "global" = "user"): string {
    const path =
      type === "project"
        ? join(this.cwd, ".npmrc")
        : type === "global"
          ? join(this.globalPrefix, "etc", "npmrc")
          : String(this.get("userconfig") ?? join(homedir(), ".npmrc"))
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, this.toIni({ exclude: ["userconfig", "globalconfig"] }))
    return path
  }

  /** Registry URL for a package name, honouring `@scope:registry`. */
  registryFor(name?: string): string {
    if (name?.startsWith("@")) {
      const scope = name.slice(0, name.indexOf("/"))
      const scoped = this.data[`${scope}:registry`]
      if (typeof scoped === "string") return scoped
    }
    return String(this.data.registry ?? "https://registry.npmjs.org/")
  }
}

function nerfDart(uri: string): string {
  const url = new URL(uri)
  const path = url.pathname.replace(/[^/]*$/, "")
  return `//${url.host}${path}`
}

export interface Credentials {
  token?: string
  auth?: string
  username?: string
  password?: string
  email?: string
}

/** Reads registry credentials for a URI using npm's nerf-dart keys. */
export function getCredentialsByURI(config: Config, uri: string): Credentials {
  const prefix = nerfDart(uri)
  const token = config.get(`${prefix}:_authToken`)
  if (typeof token === "string" && token) return { token }
  const auth = config.get(`${prefix}:_auth`)
  if (typeof auth === "string" && auth) {
    const [username, password] = Buffer.from(auth, "base64").toString("utf8").split(":")
    return { auth, username, password }
  }
  const username = config.get(`${prefix}:username`)
  const password = config.get(`${prefix}:_password`)
  const email = config.get(`${prefix}:email`)
  if (typeof username === "string") {
    return {
      username,
      password: typeof password === "string" ? Buffer.from(password, "base64").toString("utf8") : undefined,
      email: typeof email === "string" ? email : undefined,
    }
  }
  return {}
}

/** Stores credentials for a URI using npm's nerf-dart keys. */
export function setCredentialsByURI(config: Config, uri: string, credentials: Credentials): void {
  const prefix = nerfDart(uri)
  config.delete(`${prefix}:_authToken`)
  config.delete(`${prefix}:_auth`)
  config.delete(`${prefix}:username`)
  config.delete(`${prefix}:_password`)
  config.delete(`${prefix}:email`)
  if (credentials.token) config.set(`${prefix}:_authToken`, credentials.token)
  if (credentials.auth) config.set(`${prefix}:_auth`, credentials.auth)
  if (credentials.username) config.set(`${prefix}:username`, credentials.username)
  if (credentials.password) config.set(`${prefix}:_password`, Buffer.from(credentials.password).toString("base64"))
  if (credentials.email) config.set(`${prefix}:email`, credentials.email)
}

/** Removes every credential stored for a URI. */
export function clearCredentialsByURI(config: Config, uri: string): void {
  const prefix = nerfDart(uri)
  for (const suffix of ["_authToken", "_auth", "username", "_password", "email"]) {
    config.delete(`${prefix}:${suffix}`)
  }
}

export function createConfig(options?: ConfigOptions): Config {
  return new Config(options).load()
}

export interface ConfigApi {
  (options?: ConfigOptions): Config
  Config: typeof Config
  definitions: ConfigDefinition[]
  createConfig: typeof createConfig
  getCredentialsByURI: typeof getCredentialsByURI
  setCredentialsByURI: typeof setCredentialsByURI
  clearCredentialsByURI: typeof clearCredentialsByURI
  ConfigError: typeof ConfigError
}

const api = ((options?: ConfigOptions) => createConfig(options)) as ConfigApi
api.Config = Config
api.definitions = definitions
api.createConfig = createConfig
api.getCredentialsByURI = getCredentialsByURI
api.setCredentialsByURI = setCredentialsByURI
api.clearCredentialsByURI = clearCredentialsByURI
api.ConfigError = ConfigError

export default api
