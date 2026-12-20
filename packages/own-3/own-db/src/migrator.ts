// Copyright (c) 2026 onelpawarai. All rights reserved.

import { createHash } from "node:crypto"
import { DbError } from "./errors.ts"
import { Metrics } from "./metrics.ts"
import { quoteIdent, splitStatements, type DriverDialect, type SqlDialect } from "./sql.ts"

export interface MigrationContext {
  driver: MigrationDriver
  migration: Migration
  dialect: DriverDialect
}

export interface Migration {
  id: string
  name?: string
  up: string | ((context: MigrationContext) => Promise<void> | void)
  down?: string | ((context: MigrationContext) => Promise<void> | void)
}

export interface MigrationDriver {
  dialect: DriverDialect
  query<T = Record<string, unknown>>(text: string, params?: readonly unknown[]): Promise<T[]>
  execute(text: string, params?: readonly unknown[]): Promise<{ rowCount: number }>
  transaction<T>(fn: (tx: MigrationDriver) => Promise<T>): Promise<T>
}

export interface AppliedMigration {
  id: string
  name: string
  checksum: string
  appliedAt: string
  executionMs: number
}

export interface MigrationStatus {
  applied: AppliedMigration[]
  pending: Migration[]
  drifted: { id: string; appliedChecksum: string; currentChecksum: string }[]
}

export interface MigratorOptions {
  table?: string
  lockTable?: string
  lockTimeoutMs?: number
  metrics?: Metrics
  now?: () => number
  onProgress?: (event: { phase: "start" | "done" | "skip"; migration: Migration; executionMs?: number }) => void
}

const DEFAULT_TABLE = "_zyraxon_migrations"
const DEFAULT_LOCK_TABLE = "_zyraxon_migration_lock"

export class Migrator {
  private readonly table: string
  private readonly lockTable: string
  private readonly lockTimeoutMs: number
  private readonly metrics: Metrics
  private readonly now: () => number
  private readonly migrations: Migration[]

  constructor(
    private readonly driver: MigrationDriver,
    migrations: readonly Migration[],
    private readonly options: MigratorOptions = {},
  ) {
    this.table = options.table ?? DEFAULT_TABLE
    this.lockTable = options.lockTable ?? DEFAULT_LOCK_TABLE
    this.lockTimeoutMs = options.lockTimeoutMs ?? 60_000
    this.metrics = options.metrics ?? new Metrics()
    this.now = options.now ?? Date.now
    this.migrations = validateMigrations(migrations)
  }

  checksum(migration: Migration): string {
    const body = typeof migration.up === "string" ? migration.up : String(migration.up)
    return createHash("sha256").update(`${migration.id}\n${body}`).digest("hex")
  }

  async ensure(): Promise<void> {
    const dialect = this.driver.dialect
    await this.driver.execute(
      `CREATE TABLE IF NOT EXISTS ${quoteIdent(this.table, dialect)} (
        ${quoteIdent("id", dialect)} VARCHAR(255) NOT NULL PRIMARY KEY,
        ${quoteIdent("name", dialect)} VARCHAR(255) NOT NULL,
        ${quoteIdent("checksum", dialect)} VARCHAR(64) NOT NULL,
        ${quoteIdent("applied_at", dialect)} VARCHAR(40) NOT NULL,
        ${quoteIdent("execution_ms", dialect)} INTEGER NOT NULL
      )`,
    )
    await this.driver.execute(
      `CREATE TABLE IF NOT EXISTS ${quoteIdent(this.lockTable, dialect)} (
        ${quoteIdent("id", dialect)} INTEGER NOT NULL PRIMARY KEY,
        ${quoteIdent("owner", dialect)} VARCHAR(255) NOT NULL,
        ${quoteIdent("acquired_at", dialect)} BIGINT NOT NULL
      )`,
    )
  }

  async applied(): Promise<AppliedMigration[]> {
    const rows = await this.driver.query<Record<string, unknown>>(
      `SELECT * FROM ${quoteIdent(this.table, this.driver.dialect)} ORDER BY ${quoteIdent("id", this.driver.dialect)} ASC`,
    )
    return rows.map((row) => ({
      id: String(row.id),
      name: String(row.name ?? ""),
      checksum: String(row.checksum ?? ""),
      appliedAt: String(row.applied_at ?? row.appliedAt ?? ""),
      executionMs: Number(row.execution_ms ?? row.executionMs ?? 0),
    }))
  }

  async status(): Promise<MigrationStatus> {
    await this.ensure()
    const applied = await this.applied()
    const appliedById = new Map(applied.map((record) => [record.id, record]))
    const pending = this.migrations.filter((migration) => !appliedById.has(migration.id))
    const drifted = applied
      .filter((record) => {
        const migration = this.migrations.find((candidate) => candidate.id === record.id)
        return migration ? this.checksum(migration) !== record.checksum : false
      })
      .map((record) => ({
        id: record.id,
        appliedChecksum: record.checksum,
        currentChecksum: this.checksum(this.migrations.find((migration) => migration.id === record.id)!),
      }))
    return { applied, pending, drifted }
  }

  /** Applies pending migrations in id order, each inside its own transaction. */
  async up(options: { to?: string; dryRun?: boolean } = {}): Promise<AppliedMigration[]> {
    await this.ensure()
    const status = await this.status()
    if (status.drifted.length > 0) {
      throw new DbError({
        code: "DB_MIGRATION_DRIFT",
        category: "conflict",
        message: `checksum drift detected for: ${status.drifted.map((item) => item.id).join(", ")}`,
        details: { drifted: status.drifted },
      })
    }
    const pending = options.to ? status.pending.filter((migration) => migration.id <= options.to!) : status.pending
    if (options.dryRun) return pending.map((migration) => this.recordFor(migration, 0))
    if (pending.length === 0) return []
    const applied: AppliedMigration[] = []
    const lock = await this.acquireLock()
    try {
      for (const migration of pending) {
        const started = this.now()
        this.options.onProgress?.({ phase: "start", migration })
        const record = await this.driver.transaction(async (tx) => {
          await this.runBody(tx, migration, "up")
          const executionMs = this.now() - started
          await tx.execute(
            `INSERT INTO ${quoteIdent(this.table, tx.dialect)} (${quoteIdent("id", tx.dialect)}, ${quoteIdent("name", tx.dialect)}, ${quoteIdent(
              "checksum",
              tx.dialect,
            )}, ${quoteIdent("applied_at", tx.dialect)}, ${quoteIdent("execution_ms", tx.dialect)}) VALUES (?, ?, ?, ?, ?)`,
            [migration.id, migration.name ?? migration.id, this.checksum(migration), new Date(this.now()).toISOString(), executionMs],
          )
          return this.recordFor(migration, executionMs)
        })
        applied.push(record)
        this.metrics.increment("migrations.applied")
        this.metrics.observe("migrations.executionMs", record.executionMs)
        this.options.onProgress?.({ phase: "done", migration, executionMs: record.executionMs })
      }
    } finally {
      await this.releaseLock(lock)
    }
    return applied
  }

  /** Rolls back applied migrations, newest first. */
  async down(options: { to?: string; steps?: number } = {}): Promise<AppliedMigration[]> {
    await this.ensure()
    const applied = await this.applied()
    const ordered = [...applied].sort((a, b) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0))
    const targets = options.to
      ? ordered.filter((record) => record.id > options.to!)
      : ordered.slice(0, options.steps ?? 1)
    if (targets.length === 0) return []
    const lock = await this.acquireLock()
    const reverted: AppliedMigration[] = []
    try {
      for (const record of targets) {
        const migration = this.migrations.find((candidate) => candidate.id === record.id)
        if (!migration) {
          throw new DbError({
            code: "DB_MIGRATION_MISSING",
            category: "internal",
            message: `cannot roll back ${record.id}: migration is not present in the local set`,
          })
        }
        if (!migration.down) {
          throw new DbError({ code: "DB_MIGRATION_NO_DOWN", category: "unsupported", message: `migration ${record.id} has no down step` })
        }
        const started = this.now()
        await this.driver.transaction(async (tx) => {
          await this.runBody(tx, migration, "down")
          await tx.execute(`DELETE FROM ${quoteIdent(this.table, tx.dialect)} WHERE ${quoteIdent("id", tx.dialect)} = ?`, [record.id])
        })
        const executionMs = this.now() - started
        this.metrics.increment("migrations.reverted")
        reverted.push({ ...record, executionMs })
      }
    } finally {
      await this.releaseLock(lock)
    }
    return reverted
  }

  async acquireLock(owner = `${process.pid}@${process.platform}`): Promise<{ owner: string; acquiredAt: number }> {
    const dialect = this.driver.dialect
    const acquiredAt = this.now()
    return this.driver.transaction(async (tx) => {
      const rows = await tx.query<Record<string, unknown>>(`SELECT * FROM ${quoteIdent(this.lockTable, dialect)} WHERE ${quoteIdent("id", dialect)} = 1`)
      const existing = rows[0]
      if (existing) {
        const held = Number(existing.acquired_at ?? existing.acquiredAt ?? 0)
        if (this.now() - held < this.lockTimeoutMs) {
          throw new DbError({
            code: "DB_MIGRATION_LOCKED",
            category: "conflict",
            message: `migrations are locked by ${String(existing.owner)} since ${new Date(held).toISOString()}`,
            retryable: true,
            details: { owner: existing.owner, acquiredAt: held },
          })
        }
        await tx.execute(`DELETE FROM ${quoteIdent(this.lockTable, dialect)} WHERE ${quoteIdent("id", dialect)} = 1`)
      }
      await tx.execute(`INSERT INTO ${quoteIdent(this.lockTable, dialect)} (${quoteIdent("id", dialect)}, ${quoteIdent("owner", dialect)}, ${quoteIdent(
        "acquired_at",
        dialect,
      )}) VALUES (1, ?, ?)`, [owner, acquiredAt])
      return { owner, acquiredAt }
    })
  }

  async releaseLock(lock: { owner: string; acquiredAt: number }): Promise<void> {
    await this.driver.execute(`DELETE FROM ${quoteIdent(this.lockTable, this.driver.dialect)} WHERE ${quoteIdent("id", this.driver.dialect)} = 1 AND ${quoteIdent(
      "owner",
      this.driver.dialect,
    )} = ?`, [lock.owner])
  }

  private async runBody(tx: MigrationDriver, migration: Migration, direction: "up" | "down"): Promise<void> {
    const body = migration[direction]
    if (!body) return
    if (typeof body === "function") {
      await body({ driver: tx, migration, dialect: tx.dialect })
      return
    }
    for (const statement of splitStatements(body, { backslashEscapes: tx.dialect === "mysql" })) {
      await tx.execute(statement)
    }
  }

  private recordFor(migration: Migration, executionMs: number): AppliedMigration {
    return {
      id: migration.id,
      name: migration.name ?? migration.id,
      checksum: this.checksum(migration),
      appliedAt: new Date(this.now()).toISOString(),
      executionMs,
    }
  }
}

function validateMigrations(migrations: readonly Migration[]): Migration[] {
  const seen = new Set<string>()
  for (const migration of migrations) {
    if (!/^[A-Za-z0-9._-]+$/.test(migration.id)) {
      throw new DbError({ code: "DB_MIGRATION_INVALID", category: "internal", message: `invalid migration id "${migration.id}"` })
    }
    if (seen.has(migration.id)) {
      throw new DbError({ code: "DB_MIGRATION_DUPLICATE", category: "internal", message: `duplicate migration id "${migration.id}"` })
    }
    seen.add(migration.id)
  }
  return [...migrations].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}
