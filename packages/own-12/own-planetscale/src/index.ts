// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * `@zyraxon-ai/own-cloud-planetscale` — PlanetScale serverless driver.
 *
 * Executes queries over the `psdb.v1alpha1.Database` HTTP API, decodes base64
 * row values into typed records (numbers, bigints, JSON, dates, nulls), runs
 * interactive transactions with commit/rollback, retries 429/5xx responses and
 * can be constructed read-only.
 */
export {
  type Field,
  type PlanetScaleConfig,
  PlanetScaleError,
  PlanetScaleValidationError,
  type QueryResult,
  type Session,
  Transaction,
  Client,
  castValue,
  createClient,
} from "./client";
