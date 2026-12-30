// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * `@zyraxon-ai/own-athena` — Athena query execution over the JSON 1.1 protocol.
 *
 * `AthenaClient.runQuery` wraps start/poll/results into one call and casts
 * every cell by column type; `paginateQueryResults` and `listQueryExecutions`
 * expose streaming iteration; `waitForQuery` bounds polling and surfaces engine
 * failures with their reason.
 */
export {
  type AthenaClientOptions,
  type ColumnInfo,
  type ColumnType,
  type QueryExecution,
  type QueryExecutionStatistics,
  type QueryExecutionStatus,
  type QueryResults,
  type QueryState,
  type ResultConfiguration,
  type ResultRow,
  type StartQueryExecutionInput,
  type StatementType,
  type TypedQueryResults,
  type WaitOptions,
  AthenaClient,
  castRow,
  castValue,
} from "./client";
