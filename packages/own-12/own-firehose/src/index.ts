// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * `@zyraxon-ai/own-firehose` — Firehose delivery streams.
 *
 * Single and batched puts (with partial-failure retries), stream lifecycle
 * management, encryption toggles, tagging and a buffering `RecordBatcher` that
 * flushes on count, bytes or timer while preserving order per stream.
 */
export {
  type BatcherMetrics,
  type CreateDeliveryStreamInput,
  type DeliveryStreamDescription,
  type ExtendedS3DestinationConfiguration,
  type FirehoseClientOptions,
  type FirehoseRecordData,
  type ListDeliveryStreamsResult,
  type PutRecordBatchInput,
  type PutRecordBatchOutput,
  type PutRecordBatchResponseEntry,
  type PutRecordInput,
  type PutRecordOutput,
  type RecordBatcherOptions,
  type RetryBatchResult,
  type S3DestinationConfiguration,
  FirehoseClient,
  RecordBatcher,
} from "./client";
