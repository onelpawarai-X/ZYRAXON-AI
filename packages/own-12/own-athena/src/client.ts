// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Athena client (AWS JSON 1.1 protocol).
 *
 * Adds what the raw API lacks: `runQuery` (start → poll → page through every
 * result → cast by column type), `query<T>()` returning plain objects,
 * `waitForQuery` with bounded polling, and paginated async iterators for query
 * results, executions and catalogs.
 */
import {
  type AwsHttpClientOptions,
  type AwsResponse,
  AwsHttpClient,
  AwsServiceError,
  AwsTimeoutError,
  AwsValidationError,
} from "@zyraxon-ai/own-sts";

export type QueryState = "QUEUED" | "RUNNING" | "SUCCEEDED" | "FAILED" | "CANCELLED";
export type StatementType = "DDL" | "DML" | "UTILITY";
export type ColumnType =
  | "varchar"
  | "char"
  | "integer"
  | "tinyint"
  | "smallint"
  | "bigint"
  | "float"
  | "real"
  | "double"
  | "boolean"
  | "date"
  | "timestamp"
  | "decimal"
  | "array"
  | "map"
  | "struct"
  | "binary"
  | "row"
  | "json"
  | string;

export interface ColumnInfo {
  name: string;
  label?: string;
  type: ColumnType;
  nullable?: boolean;
  precision?: number;
  scale?: number;
  caseSensitive?: boolean;
}

export interface QueryExecutionStatus {
  state: QueryState;
  stateChangeReason?: string;
  submissionDateTime?: Date;
  completionDateTime?: Date;
  athenaError?: { errorCategory?: number; errorMessage?: string; errorType?: number; retryable?: boolean };
}

export interface QueryExecutionStatistics {
  engineExecutionTimeInMillis?: number;
  dataScannedInBytes?: number;
  dataManifestLocation?: string;
  totalExecutionTimeInMillis?: number;
  queryQueueTimeInMillis?: number;
  servicePreProcessingTimeInMillis?: number;
  queryPlanningTimeInMillis?: number;
  serviceProcessingTimeInMillis?: number;
  resultReuseInformation?: { reusedPreviousResult: boolean };
}

export interface ResultConfiguration {
  outputLocation?: string;
  expectedBucketOwner?: string;
  encryptionConfiguration?: { encryptionOption: "SSE_S3" | "SSE_KMS" | "CSE_KMS"; kmsKey?: string };
  aclConfiguration?: { s3AclOption: string };
}

export interface QueryExecution {
  queryExecutionId: string;
  query?: string;
  statementType?: StatementType;
  status: QueryExecutionStatus;
  statistics?: QueryExecutionStatistics;
  workGroup?: string;
  resultConfiguration?: ResultConfiguration;
  resultReuseConfiguration?: unknown;
  substatementType?: string;
}

export interface StartQueryExecutionInput {
  queryString: string;
  queryExecutionContext?: { database?: string; catalog?: string };
  resultConfiguration?: ResultConfiguration;
  workGroup?: string;
  clientRequestToken?: string;
  executionParameters?: string[];
}

interface RawColumnInfo {
  Name: string;
  Label?: string;
  Type: string;
  Nullable?: string | boolean;
  Precision?: number;
  Scale?: number;
  CaseSensitive?: boolean;
}

function mapColumn(raw: RawColumnInfo): ColumnInfo {
  return {
    name: raw.Name,
    label: raw.Label,
    type: raw.Type,
    nullable: raw.Nullable === true || raw.Nullable === "true" ? true : raw.Nullable === false || raw.Nullable === "false" ? false : undefined,
    precision: raw.Precision,
    scale: raw.Scale,
    caseSensitive: raw.CaseSensitive,
  };
}

interface RawResultRow {
  Data?: Array<{ VarCharValue?: string }>;
}

export interface ResultRow {
  data: Array<Record<string, string | undefined>>;
}

export interface QueryResults {
  resultSet: {
    rows: ResultRow[];
    resultSetMetadata: { columns: ColumnInfo[] };
  };
  updateCount?: number;
  nextToken?: string;
}

export interface TypedQueryResults {
  queryExecutionId: string;
  columns: ColumnInfo[];
  rows: Array<Record<string, unknown>>;
  updateCount?: number;
  statistics?: QueryExecutionStatistics;
  outputLocation?: string;
}

export interface AthenaClientOptions extends Omit<AwsHttpClientOptions, "service"> {
  service?: string;
  workGroup?: string;
  outputLocation?: string;
  database?: string;
  catalog?: string;
}

export interface WaitOptions {
  pollIntervalMs?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  onPoll?: (execution: QueryExecution) => void;
}

const TARGET_PREFIX = "AmazonAthena";

export class AthenaClient {
  readonly http: AwsHttpClient;
  readonly workGroup: string | undefined;
  readonly outputLocation: string | undefined;
  readonly database: string | undefined;
  readonly catalog: string | undefined;

  constructor(options: AthenaClientOptions) {
    this.http = new AwsHttpClient({ ...options, service: options.service ?? "athena" });
    this.workGroup = options.workGroup;
    this.outputLocation = options.outputLocation;
    this.database = options.database;
    this.catalog = options.catalog;
  }

  private async call<T>(operation: string, payload: Record<string, unknown> = {}): Promise<T> {
    const response = await this.http.request({
      method: "POST",
      path: "/",
      headers: {
        "content-type": "application/x-amz-json-1.1",
        "x-amz-target": `${TARGET_PREFIX}.${operation}`,
      },
      body: JSON.stringify(payload),
      operation: `athena:${operation}`,
    });
    return parseJson<T>(response);
  }

  async startQueryExecution(input: StartQueryExecutionInput): Promise<{ queryExecutionId: string }> {
    if (!input.queryString?.trim()) throw new AwsValidationError({ message: "queryString is required" });
    const payload: Record<string, unknown> = {
      QueryString: input.queryString,
      QueryExecutionContext: {
        Database: input.queryExecutionContext?.database ?? this.database,
        Catalog: input.queryExecutionContext?.catalog ?? this.catalog,
      },
      ResultConfiguration: {
        OutputLocation: input.resultConfiguration?.outputLocation ?? this.outputLocation,
        EncryptionConfiguration: input.resultConfiguration?.encryptionConfiguration,
        ExpectedBucketOwner: input.resultConfiguration?.expectedBucketOwner,
        AclConfiguration: input.resultConfiguration?.aclConfiguration,
      },
      WorkGroup: input.workGroup ?? this.workGroup,
      ClientRequestToken: input.clientRequestToken,
      ExecutionParameters: input.executionParameters,
    };
    stripUndefined(payload.QueryExecutionContext as Record<string, unknown>);
    stripUndefined(payload.ResultConfiguration as Record<string, unknown>);
    stripUndefined(payload);

    const result = await this.call<{ QueryExecutionId: string }>("StartQueryExecution", payload);
    if (!result.QueryExecutionId) throw new AwsServiceError({ message: "Athena did not return a QueryExecutionId" });
    return { queryExecutionId: result.QueryExecutionId };
  }

  async getQueryExecution(queryExecutionId: string): Promise<QueryExecution> {
    requireId(queryExecutionId);
    const result = await this.call<{ QueryExecution: RawQueryExecution }>("GetQueryExecution", { QueryExecutionId: queryExecutionId });
    return mapQueryExecution(result.QueryExecution);
  }

  async batchGetQueryExecution(queryExecutionIds: string[]): Promise<{ queryExecutions: QueryExecution[]; unprocessed: string[] }> {
    if (queryExecutionIds.length === 0) return { queryExecutions: [], unprocessed: [] };
    if (queryExecutionIds.length > 50) throw new AwsValidationError({ message: "batchGetQueryExecution accepts at most 50 ids" });
    const result = await this.call<{ QueryExecutions: RawQueryExecution[]; UnprocessedQueryExecutionIds?: Array<{ QueryExecutionId: string }> }>(
      "BatchGetQueryExecution",
      { QueryExecutionIds: queryExecutionIds },
    );
    return {
      queryExecutions: (result.QueryExecutions ?? []).map(mapQueryExecution),
      unprocessed: (result.UnprocessedQueryExecutionIds ?? []).map((entry) => entry.QueryExecutionId),
    };
  }

  async getQueryResults(
    queryExecutionId: string,
    options: { maxResults?: number; nextToken?: string; startingToken?: string } = {},
  ): Promise<QueryResults> {
    requireId(queryExecutionId);
    if (options.maxResults !== undefined && (options.maxResults < 1 || options.maxResults > 1000)) {
      throw new AwsValidationError({ message: "maxResults must be between 1 and 1000" });
    }
    const result = await this.call<{
      ResultSet: { Rows: RawResultRow[]; ResultSetMetadata: { ColumnInfo: RawColumnInfo[] } };
      UpdateCount?: number;
      NextToken?: string;
    }>("GetQueryResults", {
      QueryExecutionId: queryExecutionId,
      MaxResults: options.maxResults,
      NextToken: options.nextToken,
    });
    return {
      resultSet: {
        rows: (result.ResultSet?.Rows ?? []).map((row) => ({ data: (row.Data ?? []).map((cell) => ({ varCharValue: cell.VarCharValue })) })),
        resultSetMetadata: { columns: (result.ResultSet?.ResultSetMetadata?.ColumnInfo ?? []).map(mapColumn) },
      },
      updateCount: result.UpdateCount,
      nextToken: result.NextToken,
    };
  }

  /** Iterates every result page; the first page usually contains the header row. */
  async *paginateQueryResults(
    queryExecutionId: string,
    options: { maxResults?: number; skipHeader?: boolean } = {},
  ): AsyncGenerator<QueryResults> {
    let nextToken: string | undefined;
    let first = true;
    do {
      const page = await this.getQueryResults(queryExecutionId, { maxResults: options.maxResults, nextToken });
      if (first && options.skipHeader && page.resultSet.rows.length > 0) {
        page.resultSet.rows = page.resultSet.rows.slice(1);
      }
      first = false;
      yield page;
      nextToken = page.nextToken;
    } while (nextToken);
  }

  async stopQueryExecution(queryExecutionId: string): Promise<void> {
    requireId(queryExecutionId);
    await this.call("StopQueryExecution", { QueryExecutionId: queryExecutionId });
  }

  async listQueryExecutions(options: { workGroup?: string; maxResults?: number; nextToken?: string } = {}): Promise<{
    queryExecutionIds: string[];
    nextToken?: string;
  }> {
    const result = await this.call<{ QueryExecutionIds?: string[]; NextToken?: string }>("ListQueryExecutions", {
      WorkGroup: options.workGroup ?? this.workGroup,
      MaxResults: options.maxResults,
      NextToken: options.nextToken,
    });
    return { queryExecutionIds: result.QueryExecutionIds ?? [], nextToken: result.NextToken };
  }

  async listWorkGroups(options: { maxResults?: number; nextToken?: string } = {}): Promise<{
    workGroups: Array<{ name: string; state?: string; description?: string; creationTime?: Date }>;
    nextToken?: string;
  }> {
    const result = await this.call<{ WorkGroups?: Array<{ Name: string; State?: string; Description?: string; CreationTime?: string }>; NextToken?: string }>(
      "ListWorkGroups",
      { MaxResults: options.maxResults, NextToken: options.nextToken },
    );
    return {
      workGroups: (result.WorkGroups ?? []).map((group) => ({
        name: group.Name,
        state: group.State,
        description: group.Description,
        creationTime: toDate(group.CreationTime),
      })),
      nextToken: result.NextToken,
    };
  }

  async listDatabases(options: { catalog?: string; maxResults?: number; nextToken?: string } = {}): Promise<{
    databases: Array<{ name: string; description?: string; parameters?: Record<string, string> }>;
    nextToken?: string;
  }> {
    const result = await this.call<{ DatabaseList?: Array<{ Name: string; Description?: string; Parameters?: Record<string, string> }>; NextToken?: string }>(
      "ListDatabases",
      { CatalogName: options.catalog ?? this.catalog ?? "AwsDataCatalog", MaxResults: options.maxResults, NextToken: options.nextToken },
    );
    return {
      databases: (result.DatabaseList ?? []).map((database) => ({
        name: database.Name,
        description: database.Description,
        parameters: database.Parameters,
      })),
      nextToken: result.NextToken,
    };
  }

  async listTableMetadata(options: { database: string; catalog?: string; expression?: string; maxResults?: number; nextToken?: string }): Promise<{
    tables: Array<{ name: string; tableType?: string; columns: ColumnInfo[] }>;
    nextToken?: string;
  }> {
    if (!options.database) throw new AwsValidationError({ message: "database is required" });
    const result = await this.call<{
      TableMetadataList?: Array<{ Name: string; TableType?: string; Columns?: Array<{ Name: string; Type: string; Comment?: string }> }>;
      NextToken?: string;
    }>("ListTableMetadata", {
      CatalogName: options.catalog ?? this.catalog ?? "AwsDataCatalog",
      DatabaseName: options.database,
      Expression: options.expression,
      MaxResults: options.maxResults,
      NextToken: options.nextToken,
    });
    return {
      tables: (result.TableMetadataList ?? []).map((table) => ({
        name: table.Name,
        tableType: table.TableType,
        columns: (table.Columns ?? []).map((column) => ({ name: column.Name, type: column.Type })),
      })),
      nextToken: result.NextToken,
    };
  }

  /**
   * Polls until the execution reaches a terminal state. Fails fast on
   * `FAILED`/`CANCELLED` with the engine's reason attached.
   */
  async waitForQuery(queryExecutionId: string, options: WaitOptions = {}): Promise<QueryExecution> {
    const pollInterval = options.pollIntervalMs ?? 250;
    const timeout = options.timeoutMs ?? 5 * 60 * 1000;
    const deadline = Date.now() + timeout;
    let attempt = 0;

    for (;;) {
      if (options.signal?.aborted) throw options.signal.reason instanceof Error ? options.signal.reason : new Error("aborted");
      const execution = await this.getQueryExecution(queryExecutionId);
      attempt += 1;
      options.onPoll?.(execution);

      if (execution.status.state === "SUCCEEDED") return execution;
      if (execution.status.state === "FAILED" || execution.status.state === "CANCELLED") {
        throw new AwsServiceError({
          message: `Athena query ${queryExecutionId} ${execution.status.state.toLowerCase()}: ${execution.status.stateChangeReason ?? "no reason given"}`,
          code: execution.status.state === "FAILED" ? "QueryFailed" : "QueryCancelled",
          details: execution.status,
        });
      }
      if (Date.now() >= deadline) {
        throw new AwsTimeoutError({
          message: `Athena query ${queryExecutionId} did not finish within ${timeout}ms (last state ${execution.status.state})`,
        });
      }
      await sleep(Math.min(pollInterval * Math.max(1, attempt), 5_000), options.signal);
    }
  }

  /** start → wait → page results → cast rows. */
  async runQuery(input: StartQueryExecutionInput & WaitOptions & { skipHeader?: boolean; maxResults?: number }): Promise<TypedQueryResults> {
    const { queryExecutionId } = await this.startQueryExecution(input);
    const execution = await this.waitForQuery(queryExecutionId, input);
    const columns: ColumnInfo[] = [];
    const rows: Array<Record<string, unknown>> = [];
    let updateCount: number | undefined;

    for await (const page of this.paginateQueryResults(queryExecutionId, {
      maxResults: input.maxResults,
      skipHeader: input.skipHeader ?? true,
    })) {
      if (columns.length === 0) columns.push(...page.resultSet.resultSetMetadata.columns);
      if (page.updateCount !== undefined) updateCount = page.updateCount;
      for (const row of page.resultSet.rows) rows.push(castRow(columns, row));
    }

    return {
      queryExecutionId,
      columns,
      rows,
      updateCount,
      statistics: execution.statistics,
      outputLocation: execution.resultConfiguration?.outputLocation,
    };
  }

  /** Convenience wrapper returning just the typed rows. */
  async query<T = Record<string, unknown>>(queryString: string, options: Omit<StartQueryExecutionInput, "queryString"> & WaitOptions = {}): Promise<T[]> {
    const result = await this.runQuery({ ...options, queryString });
    return result.rows as T[];
  }

  /** URL/path helpers for the S3 location Athena writes results to. */
  static parseOutputLocation(location: string | undefined): { bucket: string; prefix: string } | undefined {
    if (!location) return undefined;
    const match = /^s3:\/\/([^/]+)\/?(.*)$/.exec(location);
    if (!match) return undefined;
    return { bucket: match[1]!, prefix: match[2] ?? "" };
  }
}

function mapStatistics(raw: Record<string, unknown> | undefined): QueryExecutionStatistics | undefined {
  if (!raw) return undefined;
  const statistics: QueryExecutionStatistics = {};
  if (typeof raw.EngineExecutionTimeInMillis === "number") statistics.engineExecutionTimeInMillis = raw.EngineExecutionTimeInMillis;
  if (typeof raw.DataScannedInBytes === "number") statistics.dataScannedInBytes = raw.DataScannedInBytes;
  if (typeof raw.DataManifestLocation === "string") statistics.dataManifestLocation = raw.DataManifestLocation;
  if (typeof raw.TotalExecutionTimeInMillis === "number") statistics.totalExecutionTimeInMillis = raw.TotalExecutionTimeInMillis;
  if (typeof raw.QueryQueueTimeInMillis === "number") statistics.queryQueueTimeInMillis = raw.QueryQueueTimeInMillis;
  if (typeof raw.ServicePreProcessingTimeInMillis === "number") statistics.servicePreProcessingTimeInMillis = raw.ServicePreProcessingTimeInMillis;
  if (typeof raw.QueryPlanningTimeInMillis === "number") statistics.queryPlanningTimeInMillis = raw.QueryPlanningTimeInMillis;
  if (typeof raw.ServiceProcessingTimeInMillis === "number") statistics.serviceProcessingTimeInMillis = raw.ServiceProcessingTimeInMillis;
  const reuse = raw.ResultReuseInformation as { ReusedPreviousResult?: boolean } | undefined;
  if (reuse) statistics.resultReuseInformation = { reusedPreviousResult: Boolean(reuse.ReusedPreviousResult) };
  return statistics;
}

function mapResultConfiguration(raw: Record<string, unknown> | undefined): ResultConfiguration | undefined {
  if (!raw) return undefined;
  const configuration: ResultConfiguration = {};
  if (typeof raw.OutputLocation === "string") configuration.outputLocation = raw.OutputLocation;
  if (typeof raw.ExpectedBucketOwner === "string") configuration.expectedBucketOwner = raw.ExpectedBucketOwner;
  const encryptionRaw = raw.EncryptionConfiguration as { EncryptionOption?: "SSE_S3" | "SSE_KMS" | "CSE_KMS"; KmsKey?: string } | undefined;
  if (encryptionRaw?.EncryptionOption) {
    configuration.encryptionConfiguration = { encryptionOption: encryptionRaw.EncryptionOption, kmsKey: encryptionRaw.KmsKey };
  }
  const acl = raw.AclConfiguration as { S3AclOption?: string } | undefined;
  if (acl?.S3AclOption) configuration.aclConfiguration = { s3AclOption: acl.S3AclOption };
  return configuration;
}

interface RawQueryExecution {
  QueryExecutionId: string;
  Query?: string;
  StatementType?: StatementType;
  Status: { State: QueryState; StateChangeReason?: string; SubmissionDateTime?: string; CompletionDateTime?: string; AthenaError?: QueryExecutionStatus["athenaError"] };
  Statistics?: Record<string, unknown>;
  WorkGroup?: string;
  ResultConfiguration?: Record<string, unknown>;
  SubstatementType?: string;
}

function mapQueryExecution(raw: RawQueryExecution): QueryExecution {
  return {
    queryExecutionId: raw.QueryExecutionId,
    query: raw.Query,
    statementType: raw.StatementType,
    status: {
      state: raw.Status?.State ?? "QUEUED",
      stateChangeReason: raw.Status?.StateChangeReason,
      submissionDateTime: toDate(raw.Status?.SubmissionDateTime),
      completionDateTime: toDate(raw.Status?.CompletionDateTime),
      athenaError: raw.Status?.AthenaError,
    },
    statistics: mapStatistics(raw.Statistics),
    workGroup: raw.WorkGroup,
    resultConfiguration: mapResultConfiguration(raw.ResultConfiguration),
    substatementType: raw.SubstatementType,
  };
}

/** Casts a raw Athena row using the column metadata. */
export function castRow(columns: ColumnInfo[], row: ResultRow): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  columns.forEach((column, index) => {
    const cell = row.data[index];
    const raw = cell?.varCharValue;
    out[column.label ?? column.name] = raw === undefined ? null : castValue(raw, column.type);
  });
  return out;
}

export function castValue(raw: string, type: ColumnType): unknown {
  const normalized = type.toLowerCase();
  if (normalized.startsWith("decimal")) return raw;
  switch (normalized) {
    case "integer":
    case "tinyint":
    case "smallint":
    case "bigint": {
      const parsed = Number.parseInt(raw, 10);
      return Number.isNaN(parsed) ? raw : parsed;
    }
    case "float":
    case "real":
    case "double": {
      const parsed = Number.parseFloat(raw);
      return Number.isNaN(parsed) ? raw : parsed;
    }
    case "boolean":
      return raw === "true" ? true : raw === "false" ? false : raw;
    case "date":
    case "timestamp": {
      const parsed = new Date(raw.includes("T") ? raw : raw.replace(" ", "T") + "Z");
      return Number.isNaN(parsed.getTime()) ? raw : parsed;
    }
    default:
      return raw;
  }
}

function parseJson<T>(response: AwsResponse): T {
  if (!response.text) return {} as T;
  try {
    return JSON.parse(response.text) as T;
  } catch (error) {
    throw new AwsServiceError({ message: "Athena returned invalid JSON", httpStatus: response.status, details: response.text.slice(0, 512), cause: error });
  }
}

function requireId(queryExecutionId: string): void {
  if (!queryExecutionId) throw new AwsValidationError({ message: "queryExecutionId is required" });
}

function stripUndefined(record: Record<string, unknown>): void {
  for (const key of Object.keys(record)) if (record[key] === undefined) delete record[key];
}

function toDate(value: string | undefined): Date | undefined {
  if (!value) return undefined;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

async function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason instanceof Error ? signal.reason : new Error("aborted"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
