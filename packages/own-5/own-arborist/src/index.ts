// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Dependency tree: manifest loading, ideal-tree resolution with hoisting and
 * deduplication, lockfile (v3) round-tripping, installation and diffs.
 */

import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join, relative } from "node:path"
import npa from "@zyraxon-ai/own-npa"
import { maxSatisfying, satisfies, validRange } from "@zyraxon-ai/own-semver"
import { Fetcher, extractTarball, pickVersion, readManifest, type Packument, type PackageManifest } from "@zyraxon-ai/own-pacote"

export {
  Fetcher,
  PacoteError,
  createTarball,
  extractTarball,
  integrityOf,
  readManifest,
  readTarball,
  shasumOf,
  verifyIntegrity,
} from "@zyraxon-ai/own-pacote"
export type { Packument, PackageManifest } from "@zyraxon-ai/own-pacote"

export interface PackageJson {
  name?: string
  version?: string
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  optionalDependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  workspaces?: string[] | { packages?: string[] }
}

export interface NodeInfo {
  name: string
  version: string
  /** Location relative to the project root (`""` for the root node). */
  path: string
  resolved: string | null
  integrity: string | null
  dependencies: Record<string, string>
  dev: boolean
  optional: boolean
  link: boolean
  target?: string
  depth: number
}

export interface LockPackage {
  name?: string
  version?: string
  resolved?: string
  integrity?: string
  dependencies?: Record<string, string>
  dev?: boolean
  optional?: boolean
  link?: boolean
  license?: string
}

export interface Lockfile {
  name?: string
  version?: string
  lockfileVersion: 3
  requires?: boolean
  packages: Record<string, LockPackage>
}

export interface ArboristOptions {
  path: string
  registry?: string
  cache?: string
  offline?: boolean
  dev?: boolean
  optional?: boolean
  concurrency?: number
  fetcher?: Fetcher
  lockfilePath?: string
}

export interface InstallResult {
  added: number
  reused: number
  extracted: number
  failed: Array<{ path: string; error: string; optional: boolean }>
}

export interface DiffEntry {
  path: string
  name: string
  from: string | null
  to: string | null
}

export interface TreeMetrics {
  manifestsFetched: number
  tarballsFetched: number
  cacheHits: number
  nodes: number
  deduped: number
  maxDepth: number
}

export class ArboristError extends Error {
  readonly code: string

  constructor(message: string, code = "EARBORIST") {
    super(message)
    this.name = "ArboristError"
    this.code = code
  }
}

function mapLimit<T, R>(items: T[], limit: number, worker: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length)
  let cursor = 0
  const workers = Array.from({ length: Math.min(Math.max(1, limit), items.length) }, async () => {
    for (;;) {
      const index = cursor++
      if (index >= items.length) return
      results[index] = await worker(items[index]!, index)
    }
  })
  return Promise.all(workers).then(() => results)
}

/** Splits a node path into its ancestor chain, nearest first. */
export function nodeAncestors(path: string): string[] {
  const ancestors: string[] = []
  let current = path
  for (;;) {
    const marker = current.lastIndexOf("node_modules/")
    if (marker === -1) {
      ancestors.push("")
      return ancestors
    }
    ancestors.push(current.slice(0, marker).replace(/\/$/, ""))
    current = current.slice(0, marker).replace(/\/$/, "")
    if (!current) {
      ancestors.push("")
      return ancestors
    }
  }
}

export class Arborist {
  readonly path: string
  readonly root: PackageJson
  readonly options: ArboristOptions
  readonly fetcher: Fetcher
  readonly metrics: TreeMetrics = {
    manifestsFetched: 0,
    tarballsFetched: 0,
    cacheHits: 0,
    nodes: 0,
    deduped: 0,
    maxDepth: 0,
  }
  /** Resolved nodes keyed by their `node_modules` path. */
  tree: Map<string, NodeInfo> = new Map()

  constructor(options: ArboristOptions) {
    this.options = options
    this.path = options.path
    const manifestPath = join(this.path, "package.json")
    if (!existsSync(manifestPath)) throw new ArboristError(`no package.json in ${this.path}`, "ENOPACKAGEJSON")
    this.root = JSON.parse(readFileSync(manifestPath, "utf8")) as PackageJson
    this.fetcher =
      options.fetcher ??
      new Fetcher({
        registry: options.registry,
        cache: options.cache,
        offline: options.offline,
        concurrency: options.concurrency,
      })
  }

  private get lockfilePath(): string {
    return this.options.lockfilePath ?? join(this.path, "package-lock.json")
  }

  private rootDependencies(): Record<string, string> {
    const dependencies: Record<string, string> = { ...(this.root.dependencies ?? {}) }
    if (this.options.dev !== false) Object.assign(dependencies, this.root.devDependencies ?? {})
    if (this.options.optional !== false) Object.assign(dependencies, this.root.optionalDependencies ?? {})
    return dependencies
  }

  /** Loads an existing lockfile into `tree` without touching the network. */
  loadVirtual(lockfile?: Lockfile): this {
    const source = lockfile ?? (existsSync(this.lockfilePath) ? (JSON.parse(readFileSync(this.lockfilePath, "utf8")) as Lockfile) : null)
    if (!source) throw new ArboristError(`no lockfile at ${this.lockfilePath}`, "ENOLOCK")
    if (source.lockfileVersion !== 3) throw new ArboristError(`unsupported lockfile version: ${source.lockfileVersion}`, "EBADLOCK")
    this.tree.clear()
    for (const [path, entry] of Object.entries(source.packages)) {
      if (path === "") continue
      const name = entry.name ?? path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length)
      this.tree.set(path, {
        name,
        version: entry.version ?? "0.0.0",
        path,
        resolved: entry.resolved ?? null,
        integrity: entry.integrity ?? null,
        dependencies: entry.dependencies ?? {},
        dev: Boolean(entry.dev),
        optional: Boolean(entry.optional),
        link: Boolean(entry.link),
        target: entry.link ? entry.resolved : undefined,
        depth: path.split("node_modules/").length - 1,
      })
    }
    this.metrics.nodes = this.tree.size
    return this
  }

  /** Scans the real `node_modules` tree. */
  loadActual(): this {
    this.tree.clear()
    const rootModules = join(this.path, "node_modules")
    const walk = (modulesDir: string, basePath: string, depth: number): void => {
      let entries: string[]
      try {
        entries = readdirSync(modulesDir)
      } catch {
        return
      }
      for (const entry of entries) {
        if (entry.startsWith(".")) continue
        const names = entry.startsWith("@")
          ? (() => {
              try {
                return readdirSync(join(modulesDir, entry)).map((child) => `${entry}/${child}`)
              } catch {
                return []
              }
            })()
          : [entry]
        for (const name of names) {
          const packageDir = join(modulesDir, name)
          const manifestPath = join(packageDir, "package.json")
          if (!existsSync(manifestPath)) continue
          let manifest: PackageManifest
          try {
            manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as PackageManifest
          } catch {
            continue
          }
          const nodePath = `${basePath}node_modules/${name}`
          this.tree.set(nodePath, {
            name: manifest.name ?? name,
            version: manifest.version ?? "0.0.0",
            path: nodePath,
            resolved: null,
            integrity: null,
            dependencies: manifest.dependencies ?? {},
            dev: false,
            optional: false,
            link: false,
            depth,
          })
          walk(join(packageDir, "node_modules"), `${nodePath}/`, depth + 1)
        }
      }
    }
    walk(rootModules, "", 1)
    this.metrics.nodes = this.tree.size
    return this
  }

  /** Finds a visible placement of `name` from `fromPath` that satisfies `range`. */
  findVisible(fromPath: string, name: string, range: string): NodeInfo | null {
    for (const ancestor of nodeAncestors(fromPath)) {
      const candidatePath = ancestor ? `${ancestor}/node_modules/${name}` : `node_modules/${name}`
      const node = this.tree.get(candidatePath)
      if (!node) continue
      if (node.name !== name) continue
      if (this.rangeAccepts(range, node.version)) return node
    }
    return null
  }

  private rangeAccepts(range: string, version: string): boolean {
    const spec = range.trim()
    if (spec === "" || spec === "*" || spec === "latest") return true
    if (!validRange(spec)) return false
    return satisfies(version, spec, { includePrerelease: true })
  }

  /** Highest ancestor path where `name` can be hoisted without a conflict. */
  private hoistPath(fromPath: string, name: string, version: string): string {
    const ancestors = nodeAncestors(fromPath)
    let placement = fromPath
    for (const ancestor of ancestors) {
      const candidatePath = ancestor ? `${ancestor}/node_modules/${name}` : `node_modules/${name}`
      const existing = this.tree.get(candidatePath)
      if (!existing) {
        placement = candidatePath
        continue
      }
      if (existing.version === version) return candidatePath
      break
    }
    if (placement === fromPath) return `${fromPath ? `${fromPath}/` : ""}node_modules/${name}`
    return placement
  }

  /** Resolves the ideal tree for the root manifest (hoisted and deduplicated). */
  async buildIdealTree(): Promise<this> {
    this.tree.clear()
    const rootDependencies = this.rootDependencies()
    const optionalRoot = this.root.optionalDependencies ?? {}
    const devRoot = this.options.dev === false ? {} : (this.root.devDependencies ?? {})

    interface QueueItem {
      parentPath: string
      dependencies: Record<string, string>
      depth: number
      dev: boolean
      optional: boolean
    }

    const queue: QueueItem[] = [
      { parentPath: "", dependencies: rootDependencies, depth: 1, dev: false, optional: false },
    ]
    const seen = new Set<string>()

    while (queue.length) {
      const item = queue.shift()!
      if (item.depth > 64) throw new ArboristError("dependency tree is too deep", "ETOODEEP")

      const names = Object.keys(item.dependencies)
      const resolved = await mapLimit(names, this.options.concurrency ?? 8, async (name) => {
        const range = item.dependencies[name]!
        const existing = this.findVisible(item.parentPath, name, range)
        if (existing) return { name, range, existing }

        const spec = npa(`${name}@${range}`, this.path)
        if (spec.type === "file" || spec.type === "directory" || spec.type === "workspace") {
          return { name, range, linkTarget: spec.fetchSpec! }
        }
        if (spec.type !== "version" && spec.type !== "range" && spec.type !== "tag") {
          throw new ArboristError(`unsupported dependency spec ${name}@${range} (${spec.type})`, "EUNSUPPORTED")
        }

        let packument: Packument
        try {
          packument = await this.fetcher.packument(name)
          this.metrics.manifestsFetched++
        } catch (error) {
          if (item.optional || name in optionalRoot) return { name, range, error, optional: true }
          throw error
        }
        const version = pickVersion(packument, spec.rawSpec || "*")
        if (!version) {
          const error = new ArboristError(`no version of ${name} satisfies ${range}`, "ETARGET")
          if (item.optional || name in optionalRoot) return { name, range, error, optional: true }
          throw error
        }
        const manifest = packument.versions[version]!
        return { name, range, version, manifest }
      })

      for (const entry of resolved) {
        if ("existing" in entry && entry.existing) {
          this.metrics.deduped++
          continue
        }
        if ("error" in entry && entry.error) {
          continue
        }
        const name = entry.name
        const isDev = item.dev || name in devRoot
        const isOptional = item.optional || name in optionalRoot
        const placement = this.hoistPath(item.parentPath, name, "version" in entry && entry.version ? entry.version : "*")

        if ("linkTarget" in entry && entry.linkTarget) {
          this.tree.set(placement, {
            name,
            version: "0.0.0",
            path: placement,
            resolved: entry.linkTarget,
            integrity: null,
            dependencies: {},
            dev: isDev,
            optional: isOptional,
            link: true,
            target: entry.linkTarget,
            depth: item.depth,
          })
          continue
        }

        const version = (entry as { version: string }).version
        const manifest = (entry as { manifest: PackageManifest }).manifest
        const existingAtPlacement = this.tree.get(placement)
        if (existingAtPlacement && existingAtPlacement.version === version) {
          this.metrics.deduped++
          continue
        }
        const key = `${placement}@${version}`
        if (seen.has(key)) continue
        seen.add(key)

        this.tree.set(placement, {
          name,
          version,
          path: placement,
          resolved: manifest.dist?.tarball ?? null,
          integrity: manifest.dist?.integrity ?? null,
          dependencies: manifest.dependencies ?? {},
          dev: isDev,
          optional: isOptional,
          link: false,
          depth: item.depth,
        })
        this.metrics.maxDepth = Math.max(this.metrics.maxDepth, item.depth)

        if (Object.keys(manifest.dependencies ?? {}).length) {
          queue.push({
            parentPath: placement,
            dependencies: manifest.dependencies!,
            depth: item.depth + 1,
            dev: isDev,
            optional: isOptional,
          })
        }
      }
    }

    this.metrics.nodes = this.tree.size
    return this
  }

  /** Serialises the tree into a v3 lockfile. */
  toLockfile(): Lockfile {
    const packages: Record<string, LockPackage> = {
      "": {
        name: this.root.name,
        version: this.root.version,
        dependencies: this.root.dependencies,
        dev: false,
      },
    }
    for (const [path, node] of [...this.tree.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
      packages[path] = {
        name: node.name,
        version: node.version,
        resolved: node.link ? node.target : (node.resolved ?? undefined),
        integrity: node.integrity ?? undefined,
        dependencies: Object.keys(node.dependencies).length ? node.dependencies : undefined,
        dev: node.dev || undefined,
        optional: node.optional || undefined,
        link: node.link || undefined,
      }
    }
    return {
      name: this.root.name,
      version: this.root.version,
      lockfileVersion: 3,
      requires: true,
      packages,
    }
  }

  saveLockfile(path = this.lockfilePath): string {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, `${JSON.stringify(this.toLockfile(), null, 2)}\n`)
    return path
  }

  loadLockfile(path = this.lockfilePath): Lockfile {
    if (!existsSync(path)) throw new ArboristError(`no lockfile at ${path}`, "ENOLOCK")
    return JSON.parse(readFileSync(path, "utf8")) as Lockfile
  }

  /** Installs the tree into `node_modules`, verifying integrity and reusing cache. */
  async reify(): Promise<InstallResult> {
    const result: InstallResult = { added: 0, reused: 0, extracted: 0, failed: [] }
    const nodes = [...this.tree.values()]

    await mapLimit(nodes, this.options.concurrency ?? 8, async (node) => {
      const destination = join(this.path, node.path)
      if (node.link) {
        mkdirSync(dirname(destination), { recursive: true })
        if (!existsSync(destination)) {
          const { symlinkSync } = await import("node:fs")
          try {
            symlinkSync(relative(dirname(destination), node.target!), destination, "junction")
          } catch (error) {
            result.failed.push({ path: node.path, error: (error as Error).message, optional: node.optional })
          }
        }
        result.added++
        return
      }
      if (!node.resolved) {
        result.reused++
        return
      }

      const manifestPath = join(destination, "package.json")
      if (existsSync(manifestPath)) {
        try {
          const installed = JSON.parse(readFileSync(manifestPath, "utf8")) as PackageManifest
          if (installed.version === node.version) {
            result.reused++
            this.metrics.cacheHits++
            return
          }
        } catch {
          // fall through and reinstall
        }
      }

      try {
        const tarball = await this.fetcher.tarball(node.resolved, { integrity: node.integrity ?? undefined })
        if (tarball.fromCache) this.metrics.cacheHits++
        else this.metrics.tarballsFetched++
        rmSync(destination, { recursive: true, force: true })
        mkdirSync(destination, { recursive: true })
        extractTarball(tarball.data, destination, { strip: 1 })
        result.extracted++
        result.added++
      } catch (error) {
        if (node.optional) {
          result.failed.push({ path: node.path, error: (error as Error).message, optional: true })
          return
        }
        throw error
      }
    })

    const hiddenLockfile = join(this.path, "node_modules", ".package-lock.json")
    mkdirSync(dirname(hiddenLockfile), { recursive: true })
    writeFileSync(hiddenLockfile, `${JSON.stringify(this.toLockfile(), null, 2)}\n`)
    return result
  }

  /** Resolves and installs in one call. */
  async install(): Promise<InstallResult & { lockfile: string }> {
    await this.buildIdealTree()
    const result = await this.reify()
    const lockfile = this.saveLockfile()
    return { ...result, lockfile }
  }

  /** Reports every package name that appears at more than one version. */
  duplicates(): Map<string, Array<{ path: string; version: string }>> {
    const versions = new Map<string, Array<{ path: string; version: string }>>()
    for (const node of this.tree.values()) {
      const list = versions.get(node.name) ?? []
      list.push({ path: node.path, version: node.version })
      versions.set(node.name, list)
    }
    for (const [name, list] of versions) {
      if (new Set(list.map((entry) => entry.version)).size < 2) versions.delete(name)
    }
    return versions
  }

  /** Collapses duplicate versions onto a single hoisted copy where the range allows it. */
  dedupe(): number {
    let collapsed = 0
    const byName = new Map<string, NodeInfo[]>()
    for (const node of this.tree.values()) {
      const list = byName.get(node.name) ?? []
      list.push(node)
      byName.set(node.name, list)
    }
    for (const [name, nodes] of byName) {
      if (nodes.length < 2) continue
      const byVersion = new Map<string, NodeInfo[]>()
      for (const node of nodes) {
        const list = byVersion.get(node.version) ?? []
        list.push(node)
        byVersion.set(node.version, list)
      }
      for (const sameVersion of byVersion.values()) {
        if (sameVersion.length < 2) continue
        sameVersion.sort((a, b) => a.depth - b.depth || (a.path < b.path ? -1 : 1))
        const keeper = sameVersion[0]!
        for (const duplicate of sameVersion.slice(1)) {
          // Only drop a duplicate when the keeper is visible from its parent.
          const parentPath = duplicate.path.replace(/\/?node_modules\/[^/]+$/, "")
          const visible = this.findVisible(parentPath, name, duplicate.version)
          if (!visible || visible.path !== keeper.path) continue
          this.tree.delete(duplicate.path)
          collapsed++
        }
      }
    }
    this.metrics.deduped += collapsed
    this.metrics.nodes = this.tree.size
    return collapsed
  }

  /** Compares this tree against a lockfile or another tree. */
  diff(against: Lockfile | Map<string, NodeInfo>): DiffEntry[] {
    const previous = against instanceof Map ? against : this.mapFromLockfile(against)
    const entries: DiffEntry[] = []
    for (const [path, node] of this.tree) {
      const before = previous.get(path)
      if (!before) entries.push({ path, name: node.name, from: null, to: node.version })
      else if (before.version !== node.version) entries.push({ path, name: node.name, from: before.version, to: node.version })
    }
    for (const [path, node] of previous) {
      if (!this.tree.has(path)) entries.push({ path, name: node.name, from: node.version, to: null })
    }
    return entries
  }

  private mapFromLockfile(lockfile: Lockfile): Map<string, NodeInfo> {
    const map = new Map<string, NodeInfo>()
    for (const [path, entry] of Object.entries(lockfile.packages)) {
      if (path === "") continue
      map.set(path, {
        name: entry.name ?? path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length),
        version: entry.version ?? "0.0.0",
        path,
        resolved: entry.resolved ?? null,
        integrity: entry.integrity ?? null,
        dependencies: entry.dependencies ?? {},
        dev: Boolean(entry.dev),
        optional: Boolean(entry.optional),
        link: Boolean(entry.link),
        depth: path.split("node_modules/").length - 1,
      })
    }
    return map
  }

  /** Simple integrity-based audit of the installed tree. */
  audit(): { valid: number; invalid: Array<{ path: string; reason: string }> } {
    const invalid: Array<{ path: string; reason: string }> = []
    let valid = 0
    for (const node of this.tree.values()) {
      if (node.link || !node.integrity) {
        valid++
        continue
      }
      const manifestPath = join(this.path, node.path, "package.json")
      if (!existsSync(manifestPath)) {
        invalid.push({ path: node.path, reason: "missing" })
        continue
      }
      try {
        const installed = JSON.parse(readFileSync(manifestPath, "utf8")) as PackageManifest
        if (installed.version !== node.version) invalid.push({ path: node.path, reason: `version mismatch: ${installed.version}` })
        else valid++
      } catch (error) {
        invalid.push({ path: node.path, reason: (error as Error).message })
      }
    }
    return { valid, invalid }
  }

  /** Resolves the manifest of a single spec (helper for tooling). */
  async manifestFor(spec: string): Promise<PackageManifest> {
    return (await this.fetcher.manifest(spec, this.path)).manifest
  }

  /** Hash of the resolved tree, useful for cache keys. */
  treeHash(): string {
    const payload = [...this.tree.entries()]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([path, node]) => `${path}@${node.version}`)
      .join("\n")
    return createHash("sha256").update(payload).digest("hex")
  }

  /** Selects the best version for a range from a packument. */
  static bestVersion(packument: Packument, range: string): string | null {
    if (!validRange(range)) return pickVersion(packument, range)
    return maxSatisfying(Object.keys(packument.versions), range)
  }

  /** Reads a package.json from a directory. */
  static readManifest(directory: string): PackageManifest {
    return readManifest(join(directory, "package.json"))
  }
}

export interface ArboristApi {
  Arborist: typeof Arborist
  nodeAncestors: typeof nodeAncestors
  ArboristError: typeof ArboristError
  loadVirtual: (path: string, options?: Partial<ArboristOptions>) => Arborist
  loadActual: (path: string, options?: Partial<ArboristOptions>) => Arborist
}

const api: ArboristApi = {
  Arborist,
  nodeAncestors,
  ArboristError,
  loadVirtual: (path, options = {}) => new Arborist({ path, ...options }).loadVirtual(),
  loadActual: (path, options = {}) => new Arborist({ path, ...options }).loadActual(),
}

export default api
