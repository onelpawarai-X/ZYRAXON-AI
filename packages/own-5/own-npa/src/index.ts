// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * npm package spec parsing: registry versions/ranges/tags, git (hosted and
 * remote), tarball URLs, files, directories, `npm:` aliases and `workspace:`
 * protocol specs.
 */

import { isAbsolute, relative, resolve as resolvePath } from "node:path"
import { statSync } from "node:fs"
import { SemVer, validRange } from "@zyraxon-ai/own-semver"

export type SpecType =
  | "git"
  | "remote"
  | "file"
  | "directory"
  | "tag"
  | "version"
  | "range"
  | "alias"
  | "workspace"

export interface HostedInfo {
  type: "github" | "gitlab" | "bitbucket" | "gist"
  user: string
  project: string
  committish: string | null
  default: string
  tarball: string | null
  https: string
}

export interface BaseResult {
  raw: string
  rawSpec: string
  name: string | null
  escapedName: string | null
  type: SpecType
  saveSpec: string | null
  fetchSpec: string | null
  where: string
  registry?: boolean
}

export interface RegistryResult extends BaseResult {
  type: "version" | "range" | "tag"
  name: string
  escapedName: string
  registry: true
}

export interface AliasResult extends BaseResult {
  type: "alias"
  name: string | null
  escapedName: string | null
  subSpec: Result
}

export interface GitResult extends BaseResult {
  type: "git"
  gitCommittish: string | null
  gitRange: string | null
  gitRemote: string | null
  hosted: HostedInfo | null
}

export interface RemoteResult extends BaseResult {
  type: "remote"
}

export interface FileResult extends BaseResult {
  type: "file" | "directory"
}

export interface WorkspaceResult extends BaseResult {
  type: "workspace"
  workspaceSpec: string
}

export type Result = RegistryResult | AliasResult | GitResult | RemoteResult | FileResult | WorkspaceResult

export class NpaError extends Error {
  readonly code: string
  readonly spec: string

  constructor(message: string, spec: string, code = "EINVALIDSPEC") {
    super(message)
    this.name = "NpaError"
    this.code = code
    this.spec = spec
  }
}

const GIT_PROTOCOLS = /^(git|git\+ssh|git\+https?|git\+file|ssh):/i
const HOSTED_SHORTHAND = /^(github|gitlab|bitbucket|gist):(.+)$/i
const SHORTHAND_REPO = /^[^/@:\s]+\/[^/@:\s]+(#.*)?$/

/** Escapes a scoped package name for registry URLs. */
export function escapeName(name: string): string {
  return name.replace("/", "%2f")
}

/** Unescapes `%2f` back to `/`. */
export function unescapeName(name: string): string {
  return name.replace(/%2f/gi, "/")
}

function splitNameAndSpec(spec: string): { name: string | null; rawSpec: string } {
  if (spec.startsWith("@")) {
    const slash = spec.indexOf("/")
    if (slash === -1) return { name: null, rawSpec: spec }
    const at = spec.indexOf("@", slash)
    if (at === -1) return { name: spec, rawSpec: "" }
    return { name: spec.slice(0, at), rawSpec: spec.slice(at + 1) }
  }
  const at = spec.indexOf("@")
  if (at === -1) return { name: null, rawSpec: spec }
  return { name: spec.slice(0, at), rawSpec: spec.slice(at + 1) }
}

function hostedFrom(remote: string, committish: string | null): HostedInfo | null {
  const cleaned = remote
    .replace(/^git\+/, "")
    .replace(/^git@([^:]+):/, "https://$1/")
    .replace(/^ssh:\/\/git@/, "https://")
    .replace(/\.git$/, "")

  const match = /^(?:https?:\/\/)?(github\.com|gitlab\.com|bitbucket\.org|gist\.github\.com)\/([^/]+)\/([^/#]+)(?:\/.*)?$/i.exec(
    cleaned,
  )
  if (!match) return null
  const host = match[1]!.toLowerCase()
  const user = match[2]!
  const project = match[3]!
  const type = host.startsWith("gist")
    ? "gist"
    : host.startsWith("github")
      ? "github"
      : host.startsWith("gitlab")
        ? "gitlab"
        : "bitbucket"
  const domain = type === "gist" ? "gist.github.com" : host
  const base = `https://${domain}/${user}/${project}`
  return {
    type,
    user,
    project,
    committish,
    default: `git+ssh://git@${domain}/${user}/${project}.git`,
    tarball: type === "gist" ? null : `${base}/archive/${committish ?? "HEAD"}.tar.gz`,
    https: `${base}.git`,
  }
}

function parseGit(raw: string, rawSpec: string, name: string | null, where: string): GitResult {
  let remote = rawSpec
  let committish: string | null = null

  const hostedMatch = HOSTED_SHORTHAND.exec(remote)
  if (hostedMatch) {
    const provider = hostedMatch[1]!.toLowerCase()
    const rest = hostedMatch[2]!
    const hash = rest.indexOf("#")
    const path = hash === -1 ? rest : rest.slice(0, hash)
    committish = hash === -1 ? null : rest.slice(hash + 1) || null
    const domain =
      provider === "gist" ? "gist.github.com" : provider === "bitbucket" ? "bitbucket.org" : `${provider}.com`
    remote = `git+ssh://git@${domain}/${path}.git`
  } else {
    const hash = remote.indexOf("#")
    if (hash !== -1) {
      committish = remote.slice(hash + 1) || null
      remote = remote.slice(0, hash)
    }
    if (SHORTHAND_REPO.test(remote) && !GIT_PROTOCOLS.test(remote) && !remote.startsWith("http")) {
      remote = `git+ssh://git@github.com/${remote}.git`
    }
  }

  let gitRange: string | null = null
  if (committish && committish.includes("..")) gitRange = committish

  const hosted = hostedFrom(remote, committish)
  const fetchSpec = `${remote}${committish ? `#${committish}` : ""}`
  return {
    raw,
    rawSpec,
    name,
    escapedName: name ? escapeName(name) : null,
    type: "git",
    saveSpec: fetchSpec,
    fetchSpec,
    where,
    gitCommittish: committish,
    gitRange,
    gitRemote: remote,
    hosted,
  }
}

function isPathSpec(rawSpec: string): boolean {
  return (
    rawSpec.startsWith("file:") ||
    rawSpec.startsWith("./") ||
    rawSpec.startsWith("../") ||
    rawSpec.startsWith("/") ||
    rawSpec.startsWith("~/") ||
    /^[a-zA-Z]:[\\/]/.test(rawSpec)
  )
}

function resolveFile(raw: string, rawSpec: string, name: string | null, where: string): FileResult {
  const target = rawSpec.replace(/^file:/, "")
  const absolute = isAbsolute(target) ? target : resolvePath(where, target)
  let isDirectory = false
  try {
    isDirectory = statSync(absolute).isDirectory()
  } catch {
    isDirectory = target.endsWith("/") || !/\.[a-z0-9]+$/i.test(target)
  }
  const relativePath = relative(where, absolute) || "."
  return {
    raw,
    rawSpec,
    name,
    escapedName: name ? escapeName(name) : null,
    type: isDirectory ? "directory" : "file",
    saveSpec: `file:${relativePath.startsWith(".") ? relativePath : `./${relativePath}`}`,
    fetchSpec: absolute,
    where,
  }
}

function registrySpec(raw: string, rawSpec: string, name: string | null, where: string): Result {
  const spec = rawSpec.trim()
  if (spec === "" || spec === "*" || spec === "latest") {
    return {
      raw,
      rawSpec: spec,
      name,
      escapedName: name ? escapeName(name) : null,
      type: spec === "latest" ? "tag" : "range",
      saveSpec: spec || "*",
      fetchSpec: spec || "*",
      where,
      registry: true,
    } as RegistryResult
  }
  let isVersion = false
  try {
    isVersion = new SemVer(spec, { loose: true }).version === spec.replace(/^v/, "")
  } catch {
    isVersion = false
  }
  if (isVersion) {
    return {
      raw,
      rawSpec: spec,
      name,
      escapedName: name ? escapeName(name) : null,
      type: "version",
      saveSpec: spec,
      fetchSpec: spec,
      where,
      registry: true,
    } as RegistryResult
  }
  if (validRange(spec)) {
    return {
      raw,
      rawSpec: spec,
      name,
      escapedName: name ? escapeName(name) : null,
      type: "range",
      saveSpec: spec,
      fetchSpec: spec,
      where,
      registry: true,
    } as RegistryResult
  }
  return {
    raw,
    rawSpec: spec,
    name,
    escapedName: name ? escapeName(name) : null,
    type: "tag",
    saveSpec: spec,
    fetchSpec: spec,
    where,
    registry: true,
  } as RegistryResult
}

function isProtocolSpec(spec: string): boolean {
  if (GIT_PROTOCOLS.test(spec) || HOSTED_SHORTHAND.test(spec)) return true
  if (/^https?:\/\//i.test(spec)) return true
  if (spec.includes("://")) return true
  return isPathSpec(spec) || spec.startsWith("npm:") || spec.startsWith("workspace:")
}

/** Parses a full spec such as `pkg@^1.2.3` or `github:user/repo#branch`. */
export function npa(spec: string, where: string = process.cwd()): Result {
  if (typeof spec !== "string" || spec.trim() === "") throw new NpaError("spec must be a non-empty string", String(spec))
  const raw = spec.trim()
  if (isProtocolSpec(raw)) return resolve(null, raw, where)
  const { name, rawSpec } = splitNameAndSpec(raw)
  if (name === null) {
    if (SHORTHAND_REPO.test(raw)) return parseGit(raw, raw, null, where)
    return resolve(raw, "", where)
  }
  return resolve(name, rawSpec, where)
}

/** Resolves a name + spec pair (the `npm-package-arg` `resolve` API). */
export function resolve(name: string | null, spec: string, where: string = process.cwd()): Result {
  if (typeof spec !== "string") throw new NpaError("spec must be a string", String(spec))
  const rawSpec = spec.trim()
  const raw = name ? `${name}@${rawSpec}` : rawSpec

  if (rawSpec.startsWith("npm:")) {
    const subSpec = npa(rawSpec.slice(4), where)
    if (subSpec.type === "alias") throw new NpaError("nested aliases are not supported", raw)
    return {
      raw,
      rawSpec,
      name,
      escapedName: name ? escapeName(name) : null,
      type: "alias",
      saveSpec: rawSpec,
      fetchSpec: subSpec.fetchSpec,
      where,
      subSpec,
    }
  }

  if (rawSpec.startsWith("workspace:")) {
    return {
      raw,
      rawSpec,
      name,
      escapedName: name ? escapeName(name) : null,
      type: "workspace",
      saveSpec: rawSpec,
      fetchSpec: rawSpec.slice("workspace:".length),
      where,
      workspaceSpec: rawSpec.slice("workspace:".length),
    }
  }

  if (GIT_PROTOCOLS.test(rawSpec) || HOSTED_SHORTHAND.test(rawSpec)) {
    return parseGit(raw, rawSpec, name, where)
  }

  if (/^https?:\/\//i.test(rawSpec)) {
    const hash = rawSpec.indexOf("#")
    const url = hash === -1 ? rawSpec : rawSpec.slice(0, hash)
    if (/\.(tgz|tar\.gz|tar)$/i.test(url)) {
      return {
        raw,
        rawSpec,
        name,
        escapedName: name ? escapeName(name) : null,
        type: "remote",
        saveSpec: url,
        fetchSpec: url,
        where,
      }
    }
    if (hash !== -1) return parseGit(raw, rawSpec, name, where)
    return {
      raw,
      rawSpec,
      name,
      escapedName: name ? escapeName(name) : null,
      type: "remote",
      saveSpec: rawSpec,
      fetchSpec: rawSpec,
      where,
    }
  }

  if (isPathSpec(rawSpec)) return resolveFile(raw, rawSpec, name, where)

  if (SHORTHAND_REPO.test(rawSpec) && !name) return parseGit(raw, rawSpec, null, where)

  return registrySpec(raw, rawSpec, name, where)
}

export interface NpaApi {
  (spec: string, where?: string): Result
  resolve: typeof resolve
  npa: typeof npa
  escapeName: typeof escapeName
  unescapeName: typeof unescapeName
  NpaError: typeof NpaError
}

const npaFn = npa as NpaApi
npaFn.resolve = resolve
npaFn.npa = npa
npaFn.escapeName = escapeName
npaFn.unescapeName = unescapeName
npaFn.NpaError = NpaError

export { npaFn as arg }
export default npaFn
