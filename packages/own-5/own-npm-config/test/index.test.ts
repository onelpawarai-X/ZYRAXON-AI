// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import configApi, {
  Config,
  clearCredentialsByURI,
  createConfig,
  definitions,
  getCredentialsByURI,
  parseIni,
  setCredentialsByURI,
  stringifyIni,
} from "../src/index.ts"

let root: string
let cwd: string
let home: string
let globalPrefix: string

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "own-npm-config-"))
  cwd = join(root, "project")
  home = join(root, "home")
  globalPrefix = join(root, "prefix")
  mkdirSync(cwd, { recursive: true })
  mkdirSync(home, { recursive: true })
  mkdirSync(join(globalPrefix, "etc"), { recursive: true })
})

afterAll(() => rmSync(root, { recursive: true, force: true }))

beforeEach(() => {
  for (const path of [join(home, ".npmrc"), join(cwd, ".npmrc"), join(globalPrefix, "etc", "npmrc")]) {
    rmSync(path, { force: true })
  }
})

function env(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return { npm_config_userconfig: join(home, ".npmrc"), ...extra }
}

describe("ini parsing", () => {
  test("parses values, arrays, quotes and comments", () => {
    const parsed = parseIni(
      ["# comment", "; another", "registry = https://r.example/", 'name = "two words"', "omit[]=dev", "omit[]=optional", "empty="].join("\n"),
      {},
    )
    expect(parsed.registry).toBe("https://r.example/")
    expect(parsed.name).toBe("two words")
    expect(parsed.omit).toEqual(["dev", "optional"])
    expect(parsed.empty).toBe("")
  })

  test("interpolates environment variables", () => {
    expect(parseIni("token=${MY_TOKEN}", { MY_TOKEN: "abc" }).token).toBe("abc")
    expect(parseIni("token=${MISSING}", {}).token).toBe("${MISSING}")
  })

  test("serialises values", () => {
    const ini = stringifyIni({ registry: "https://r/", omit: ["dev"], name: "two words" })
    expect(ini).toContain("registry=https://r/")
    expect(ini).toContain("omit[]=dev")
    expect(ini).toContain('name="two words"')
  })
})

describe("loading and precedence", () => {
  test("applies defaults", () => {
    const config = createConfig({ cwd, env: env(), globalPrefix })
    expect(config.get("registry")).toBe("https://registry.npmjs.org/")
    expect(config.get("tag")).toBe("latest")
    expect(config.get("fetch-retries")).toBe(2)
    expect(config.isDefault("registry")).toBe(true)
  })

  test("layers global, user, project, env and argv", () => {
    writeFileSync(join(globalPrefix, "etc", "npmrc"), "loglevel=warn\nregistry=https://global.example/\n")
    writeFileSync(join(home, ".npmrc"), "registry=https://user.example/\nfetch-retries=4\n")
    writeFileSync(join(cwd, ".npmrc"), "fetch-retries=7\n")
    const config = createConfig({
      cwd,
      env: env({ npm_config_loglevel: "silly" }),
      argv: ["node", "npm", "--tag=beta", "--json"],
      globalPrefix,
    })
    expect(config.get("registry")).toBe("https://user.example/")
    expect(config.get("fetch-retries")).toBe(7)
    expect(config.get("loglevel")).toBe("silly")
    expect(config.get("tag")).toBe("beta")
    expect(config.get("json")).toBe(true)
    expect(config.sourceOf("registry")).toBe("user")
    expect(config.sourceOf("loglevel")).toBe("env")
    expect(config.sourceOf("tag")).toBe("cli")
  })

  test("supports --no- flags and separated values", () => {
    const config = createConfig({ cwd, env: env(), argv: ["--no-audit", "--depth", "3"], globalPrefix })
    expect(config.get("audit")).toBe(false)
    expect(config.get("depth")).toBe(3)
  })

  test("supports short flags", () => {
    const config = createConfig({ cwd, env: env(), argv: ["-g"], globalPrefix })
    expect(config.get("global")).toBe(true)
  })
})

describe("types and validation", () => {
  test("coerces booleans, numbers, paths, urls and semver", () => {
    writeFileSync(
      join(cwd, ".npmrc"),
      ["color=false", "maxsockets=42", "cache=./local-cache", "init-version=2.3.4", "registry=https://reg.example/npm/"].join("\n"),
    )
    const config = createConfig({ cwd, env: env(), globalPrefix })
    expect(config.get("color")).toBe(false)
    expect(config.get("maxsockets")).toBe(42)
    expect(config.get("cache")).toBe(join(cwd, "local-cache"))
    expect(config.get("init-version")).toBe("2.3.4")
    expect(config.get("registry")).toBe("https://reg.example/npm/")
  })

  test("reports invalid values without corrupting state", () => {
    writeFileSync(join(cwd, ".npmrc"), ["maxsockets=not-a-number", "init-version=not-semver", "color=maybe"].join("\n"))
    const config = createConfig({ cwd, env: env(), globalPrefix })
    expect(config.get("maxsockets")).toBe(15)
    expect(config.get("init-version")).toBe("1.0.0")
    expect(config.get("color")).toBe(true)
    expect(config.warnings.filter((warning) => warning.startsWith("invalid value")).length).toBe(3)
  })

  test("parses lists", () => {
    writeFileSync(join(cwd, ".npmrc"), "omit=dev,optional\ninclude[]=prod\ninclude[]=peer\n")
    const config = createConfig({ cwd, env: env(), globalPrefix })
    expect(config.get("omit")).toEqual(["dev", "optional"])
    expect(config.get("include")).toEqual(["prod", "peer"])
  })

  test("warns on unknown keys and errors in strict mode", () => {
    writeFileSync(join(cwd, ".npmrc"), "totally-unknown=1\n")
    const lenient = createConfig({ cwd, env: env(), globalPrefix })
    expect(lenient.get("totally-unknown")).toBe("1")
    expect(lenient.warnings).toContain("unknown config key: totally-unknown")

    const strict = new Config({ cwd, env: env(), globalPrefix, strict: true }).load()
    expect(strict.errors).toContain("unknown config key: totally-unknown")
  })

  test("reports deprecated keys", () => {
    const config = new Config({
      cwd,
      env: env(),
      globalPrefix,
      definitions: [...definitions, { key: "old-key", type: "String", deprecated: "use new-key" }],
    }).load()
    config.set("old-key", "x")
    expect(config.warnings.some((warning) => warning.includes("deprecated"))).toBe(true)
  })
})

describe("mutation and serialisation", () => {
  test("get/set/delete/isDefault/sourceOf", () => {
    const config = createConfig({ cwd, env: env(), globalPrefix })
    config.set("tag", "next")
    expect(config.get("tag")).toBe("next")
    expect(config.isDefault("tag")).toBe(false)
    config.delete("tag")
    expect(config.get("tag")).toBeUndefined()
  })

  test("flatten and toIni exclude defaults", () => {
    const config = createConfig({ cwd, env: env(), globalPrefix })
    config.set("tag", "next")
    expect(config.flatten().tag).toBe("next")
    expect(config.toJSON().tag).toBe("next")
    expect(config.toIni({ only: ["tag"] })).toBe("tag=next\n")
    expect(config.toIni({ exclude: ["tag"] })).toBe("")
  })

  test("save writes an npmrc", () => {
    const config = createConfig({ cwd, env: env(), globalPrefix })
    config.set("tag", "saved")
    const path = config.save("project")
    expect(path).toBe(join(cwd, ".npmrc"))
    expect(readFileSync(path, "utf8")).toContain("tag=saved")
    const reloaded = createConfig({ cwd, env: env(), globalPrefix })
    expect(reloaded.get("tag")).toBe("saved")
  })

  test("scoped registries", () => {
    writeFileSync(join(cwd, ".npmrc"), "@zyraxon:registry=https://scope.example/\n")
    const config = createConfig({ cwd, env: env(), globalPrefix })
    expect(config.registryFor("@zyraxon/pkg")).toBe("https://scope.example/")
    expect(config.registryFor("lodash")).toBe("https://registry.npmjs.org/")
  })
})

describe("credentials", () => {
  test("stores and reads nerf-darted tokens", () => {
    const config = createConfig({ cwd, env: env(), globalPrefix })
    setCredentialsByURI(config, "https://registry.example.com/team/", { token: "tok" })
    expect(config.get("//registry.example.com/team/:_authToken")).toBe("tok")
    expect(getCredentialsByURI(config, "https://registry.example.com/team/pkg")).toEqual({ token: "tok" })
    expect(getCredentialsByURI(config, "https://registry.example.com/")).toEqual({})

    setCredentialsByURI(config, "https://registry.example.com/", { username: "user", password: "pass" })
    const creds = getCredentialsByURI(config, "https://registry.example.com/")
    expect(creds).toMatchObject({ username: "user", password: "pass" })
    expect(config.get("//registry.example.com/:_password")).toBe(Buffer.from("pass").toString("base64"))

    setCredentialsByURI(config, "https://registry.example.com/", { auth: Buffer.from("u:p").toString("base64") })
    expect(getCredentialsByURI(config, "https://registry.example.com/")).toMatchObject({ username: "u", password: "p" })

    clearCredentialsByURI(config, "https://registry.example.com/")
    expect(getCredentialsByURI(config, "https://registry.example.com/")).toEqual({})
  })
})

describe("default export", () => {
  test("creates loaded configs", () => {
    const config = configApi({ cwd, env: env(), globalPrefix })
    expect(config).toBeInstanceOf(Config)
    expect(config.get("registry")).toBe("https://registry.npmjs.org/")
    expect(configApi.definitions.length).toBeGreaterThan(40)
  })
})
