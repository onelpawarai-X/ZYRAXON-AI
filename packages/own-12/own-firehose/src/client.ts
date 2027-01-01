// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Firehose client and record batcher.
 *
 * `putRecordBatchWithRetry` re-sends only the records Firehose rejected, which
 * is what the service's partial-failure contract requires. `RecordBatcher`
 * buffers writes and flushes on record count, byte size or a timer, serialising
 * flushes so ordering per stream is preserved.
 */
import {
  type AwsHttpClientOptions,
  type AwsResponse,
  AwsHttpClient,
  AwsServiceError,
  AwsValidationError,
  Metrics,
} from "@zyraxon-ai/own-sts";

export interface FirehoseClientOptions extends Omit<AwsHttpClientOptions, "service"> {
  service?: string;
}

export type FirehoseRecordData = string | Uint8Array | ArrayBuffer;

export interface PutRecordInput {
  deliveryStreamName: string;
  data: FirehoseRecordData;
  partitionKey?: string;
}

export interface PutRecordOutput {
  recordId: string | undefined;
  encrypted: boolean | undefined;
}

export interface PutRecordBatchInput {
  deliveryStreamName: string;
  records: Array<{ data: FirehoseRecordData; partitionKey?: string }>;
}

export interface PutRecordBatchResponseEntry {
  recordId?: string;
  errorCode?: string;
  errorMessage?: string;
}

export interface PutRecordBatchOutput {
  failedPutCount: number;
  encrypted: boolean | undefined;
  requestResponses: PutRecordBatchResponseEntry[];
}

export interface RetryBatchResult extends PutRecordBatchOutput {
  attempts: number;
  /** Records that were still failing after the retry budget. */
  failures: Array<{ index: number; record: { data: FirehoseRecordData; partitionKey?: string }; entry: PutRecordBatchResponseEntry }>;
}

export interface S3DestinationConfiguration {
  bucketARN: string;
  roleARN: string;
  prefix?: string;
  errorOutputPrefix?: string;
  bufferingHints?: { sizeInMBs?: number; intervalInSeconds?: number };
  compressionFormat?: "UNCOMPRESSED" | "GZIP" | "ZIP" | "Snappy" | "HADOOP_SNAPPY";
  encryptionConfiguration?: { noEncryptionConfig?: "NoEncryption"; kMSEncryptionConfig?: { aWSKMSKeyARN: string } };
  cloudWatchLoggingOptions?: { enabled?: boolean; logGroupName?: string; logStreamName?: string };
}

export interface ExtendedS3DestinationConfiguration extends S3DestinationConfiguration {
  fileExtension?: string;
  dynamicPartitioningConfiguration?: { enabled?: boolean; retryOptions?: { durationInSeconds?: number } };
}

export interface CreateDeliveryStreamInput {
  deliveryStreamName: string;
  deliveryStreamType?: "DirectPut" | "KinesisStreamAsSource";
  s3DestinationConfiguration?: S3DestinationConfiguration;
  extendedS3DestinationConfiguration?: ExtendedS3DestinationConfiguration;
  kinesisStreamSourceConfiguration?: { kinesisStreamARN: string; roleARN: string };
  tags?: Array<{ key: string; value?: string }>;
}

export interface DeliveryStreamDescription {
  deliveryStreamName: string;
  deliveryStreamARN: string | undefined;
  deliveryStreamStatus: string | undefined;
  deliveryStreamType: string | undefined;
  versionId: string | undefined;
  createTimestamp: Date | undefined;
  destinations: Array<{
    destinationId: string | undefined;
    s3Bucket: string | undefined;
    s3Prefix: string | undefined;
    roleARN: string | undefined;
  }>;
  hasMoreDestinations: boolean;
}

export interface ListDeliveryStreamsResult {
  deliveryStreamNames: string[];
  hasMoreDeliveryStreams: boolean;
  exclusiveStartDeliveryStreamName?: string;
}

const TARGET_PREFIX = "Firehose_20150804";
const MAX_BATCH_RECORDS = 500;
const MAX_RECORD_BYTES = 1024 * 1024;

export class FirehoseClient {
  readonly http: AwsHttpClient;

  constructor(options: FirehoseClientOptions) {
    this.http = new AwsHttpClient({ ...options, service: options.service ?? "firehose" });
  }

  private async call<T>(operation: string, payload: Record<string, unknown>): Promise<T> {
    const response = await this.http.request({
      method: "POST",
      path: "/",
      headers: {
        "content-type": "application/x-amz-json-1.1",
        "x-amz-target": `${TARGET_PREFIX}.${operation}`,
      },
      body: JSON.stringify(payload),
      operation: `firehose:${operation}`,
    });
    return parseJson<T>(response);
  }

  async putRecord(input: PutRecordInput): Promise<PutRecordOutput> {
    requireStream(input.deliveryStreamName);
    const data = encodeData(input.data);
    const result = await this.call<{ RecordId?: string; Encrypted?: boolean }>("PutRecord", {
      DeliveryStreamName: input.deliveryStreamName,
      Record: { Data: data, PartitionKey: input.partitionKey },
    });
    return { recordId: result.RecordId, encrypted: result.Encrypted };
  }

  async putRecordBatch(input: PutRecordBatchInput): Promise<PutRecordBatchOutput> {
    requireStream(input.deliveryStreamName);
    validateBatch(input.records);
    const result = await this.call<{
      FailedPutCount?: number;
      Encrypted?: boolean;
      RequestResponses?: Array<{ RecordId?: string; ErrorCode?: string; ErrorMessage?: string }>;
    }>("PutRecordBatch", {
      DeliveryStreamName: input.deliveryStreamName,
      Records: input.records.map((record) => ({
        Data: encodeData(record.data),
        PartitionKey: record.partitionKey,
      })),
    });
    const requestResponses = (result.RequestResponses ?? []).map((entry) => ({
      recordId: entry.RecordId,
      errorCode: entry.ErrorCode,
      errorMessage: entry.ErrorMessage,
    }));
    return {
      failedPutCount: result.FailedPutCount ?? requestResponses.filter((entry) => entry.errorCode !== undefined).length,
      encrypted: result.Encrypted,
      requestResponses,
    };
  }

  /**
   * Retries the rejected subset with exponential backoff, preserving the
   * original record order in the returned response list.
   */
  async putRecordBatchWithRetry(
    input: PutRecordBatchInput,
    options: {
      maxRetries?: number;
      baseDelayMs?: number;
      maxDelayMs?: number;
      onRetry?: (info: { attempt: number; failed: number; delayMs: number }) => void;
    } = {},
  ): Promise<RetryBatchResult> {
    requireStream(input.deliveryStreamName);
    validateBatch(input.records);
    const maxRetries = options.maxRetries ?? 3;
    const baseDelay = options.baseDelayMs ?? 50;
    const maxDelay = options.maxDelayMs ?? 5_000;

    const responses: PutRecordBatchResponseEntry[] = new Array(input.records.length);
    let pending = input.records.map((record, index) => ({ record, index }));
    let attempts = 0;

    for (;;) {
      attempts += 1;
      const result = await this.putRecordBatch({
        deliveryStreamName: input.deliveryStreamName,
        records: pending.map((entry) => entry.record),
      });

      const stillFailing: typeof pending = [];
      pending.forEach((entry, position) => {
        const response = result.requestResponses[position] ?? { errorCode: "MissingResponse" };
        responses[entry.index] = response;
        if (response.errorCode !== undefined) stillFailing.push(entry);
      });
      pending = stillFailing;

      if (pending.length === 0 || attempts > maxRetries) break;
      const delay = Math.min(maxDelay, baseDelay * 2 ** (attempts - 1));
      options.onRetry?.({ attempt: attempts, failed: pending.length, delayMs: delay });
      if (delay > 0) await Bun.sleep(delay);
    }

    const failures = pending.map((entry) => ({ index: entry.index, record: entry.record, entry: responses[entry.index]! }));
    return {
      failedPutCount: failures.length,
      encrypted: undefined,
      requestResponses: responses,
      attempts,
      failures,
    };
  }

  async createDeliveryStream(input: CreateDeliveryStreamInput): Promise<{ deliveryStreamARN: string | undefined }> {
    requireStream(input.deliveryStreamName);
    if (!input.s3DestinationConfiguration && !input.extendedS3DestinationConfiguration && !input.kinesisStreamSourceConfiguration) {
      throw new AwsValidationError({ message: "a destination configuration is required" });
    }
    const result = await this.call<{ DeliveryStreamARN?: string }>("CreateDeliveryStream", {
      DeliveryStreamName: input.deliveryStreamName,
      DeliveryStreamType: input.deliveryStreamType,
      S3DestinationConfiguration: input.s3DestinationConfiguration ? mapS3Destination(input.s3DestinationConfiguration) : undefined,
      ExtendedS3DestinationConfiguration: input.extendedS3DestinationConfiguration
        ? { ...mapS3Destination(input.extendedS3DestinationConfiguration), FileExtension: input.extendedS3DestinationConfiguration.fileExtension }
        : undefined,
      KinesisStreamSourceConfiguration: input.kinesisStreamSourceConfiguration
        ? {
            KinesisStreamARN: input.kinesisStreamSourceConfiguration.kinesisStreamARN,
            RoleARN: input.kinesisStreamSourceConfiguration.roleARN,
          }
        : undefined,
      Tags: input.tags?.map((tag) => ({ Key: tag.key, Value: tag.value })),
    });
    return { deliveryStreamARN: result.DeliveryStreamARN };
  }

  async describeDeliveryStream(name: string): Promise<DeliveryStreamDescription> {
    requireStream(name);
    const result = await this.call<{ DeliveryStreamDescription: RawDescription }>("DescribeDeliveryStream", {
      DeliveryStreamName: name,
    });
    const raw = result.DeliveryStreamDescription;
    return {
      deliveryStreamName: raw.DeliveryStreamName,
      deliveryStreamARN: raw.DeliveryStreamARN,
      deliveryStreamStatus: raw.DeliveryStreamStatus,
      deliveryStreamType: raw.DeliveryStreamType,
      versionId: raw.VersionId,
      createTimestamp: raw.CreateTimestamp ? new Date(raw.CreateTimestamp) : undefined,
      hasMoreDestinations: Boolean(raw.HasMoreDestinations),
      destinations: (raw.Destinations ?? []).map((destination) => ({
        destinationId: destination.DestinationId,
        s3Bucket: destination.ExtendedS3DestinationDescription?.BucketARN ?? destination.S3DestinationDescription?.BucketARN,
        s3Prefix: destination.ExtendedS3DestinationDescription?.Prefix ?? destination.S3DestinationDescription?.Prefix,
        roleARN: destination.ExtendedS3DestinationDescription?.RoleARN ?? destination.S3DestinationDescription?.RoleARN,
      })),
    };
  }

  async listDeliveryStreams(
    options: { limit?: number; exclusiveStartDeliveryStreamName?: string; deliveryStreamType?: string } = {},
  ): Promise<ListDeliveryStreamsResult> {
    if (options.limit !== undefined && (options.limit < 1 || options.limit > 10000)) {
      throw new AwsValidationError({ message: "limit must be between 1 and 10000" });
    }
    const result = await this.call<{ DeliveryStreamNames?: string[]; HasMoreDeliveryStreams?: boolean }>("ListDeliveryStreams", {
      Limit: options.limit,
      ExclusiveStartDeliveryStreamName: options.exclusiveStartDeliveryStreamName,
      DeliveryStreamType: options.deliveryStreamType,
    });
    return {
      deliveryStreamNames: result.DeliveryStreamNames ?? [],
      hasMoreDeliveryStreams: Boolean(result.HasMoreDeliveryStreams),
      exclusiveStartDeliveryStreamName: options.exclusiveStartDeliveryStreamName,
    };
  }

  /** Iterates every page of stream names. */
  async *paginateDeliveryStreams(options: { limit?: number; deliveryStreamType?: string } = {}): AsyncGenerator<string[]> {
    let exclusiveStart: string | undefined;
    for (;;) {
      const page = await this.listDeliveryStreams({ ...options, exclusiveStartDeliveryStreamName: exclusiveStart });
      yield page.deliveryStreamNames;
      if (!page.hasMoreDeliveryStreams || page.deliveryStreamNames.length === 0) return;
      exclusiveStart = page.deliveryStreamNames[page.deliveryStreamNames.length - 1];
    }
  }

  async deleteDeliveryStream(name: string, options: { allowForceDelete?: boolean } = {}): Promise<void> {
    requireStream(name);
    await this.call("DeleteDeliveryStream", { DeliveryStreamName: name, AllowForceDelete: options.allowForceDelete });
  }

  async startDeliveryStreamEncryption(name: string): Promise<void> {
    requireStream(name);
    await this.call("StartDeliveryStreamEncryption", { DeliveryStreamName: name });
  }

  async stopDeliveryStreamEncryption(name: string): Promise<void> {
    requireStream(name);
    await this.call("StopDeliveryStreamEncryption", { DeliveryStreamName: name });
  }

  async listTagsForDeliveryStream(name: string): Promise<Array<{ key: string; value?: string }>> {
    requireStream(name);
    const result = await this.call<{ Tags?: Array<{ Key: string; Value?: string }> }>("ListTagsForDeliveryStream", {
      DeliveryStreamName: name,
    });
    return (result.Tags ?? []).map((tag) => ({ key: tag.Key, value: tag.Value }));
  }

  async tagDeliveryStream(name: string, tags: Array<{ key: string; value?: string }>): Promise<void> {
    requireStream(name);
    if (tags.length === 0) throw new AwsValidationError({ message: "at least one tag is required" });
    await this.call("TagDeliveryStream", {
      DeliveryStreamName: name,
      Tags: tags.map((tag) => ({ Key: tag.key, Value: tag.value })),
    });
  }
}

interface RawDescription {
  DeliveryStreamName: string;
  DeliveryStreamARN?: string;
  DeliveryStreamStatus?: string;
  DeliveryStreamType?: string;
  VersionId?: string;
  CreateTimestamp?: string;
  HasMoreDestinations?: boolean;
  Destinations?: Array<{
    DestinationId?: string;
    S3DestinationDescription?: { BucketARN?: string; Prefix?: string; RoleARN?: string };
    ExtendedS3DestinationDescription?: { BucketARN?: string; Prefix?: string; RoleARN?: string };
  }>;
}

export interface RecordBatcherOptions {
  deliveryStreamName: string;
  maxRecords?: number;
  maxBytes?: number;
  flushIntervalMs?: number;
  maxRetries?: number;
  /** Called for records that still failed after retries. */
  onError?: (failure: { record: { data: FirehoseRecordData; partitionKey?: string }; entry: PutRecordBatchResponseEntry }) => void;
  onFlush?: (result: RetryBatchResult) => void;
}

export interface BatcherMetrics {
  recordsAccepted: number;
  recordsFlushed: number;
  recordsFailed: number;
  flushes: number;
  bytesFlushed: number;
  bufferLength: number;
}

/**
 * Buffers records and flushes them on count, size or timer. Flushes are chained
 * so a slow stream cannot reorder records between batches.
 */
export class RecordBatcher {
  readonly metrics = new Metrics();
  private buffer: Array<{ data: Uint8Array; partitionKey?: string }> = [];
  private bufferedBytes = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private flushChain: Promise<unknown> = Promise.resolve();
  private closed = false;
  private readonly options: RecordBatcherOptions;

  constructor(private readonly client: FirehoseClient, options: RecordBatcherOptions) {
    this.options = options;
    if (!options.deliveryStreamName) throw new AwsValidationError({ message: "deliveryStreamName is required" });
    if ((options.maxRecords ?? MAX_BATCH_RECORDS) > MAX_BATCH_RECORDS) {
      throw new AwsValidationError({ message: `maxRecords cannot exceed ${MAX_BATCH_RECORDS}` });
    }
  }

  /** Adds a record; resolves once it is buffered (flushing may happen inline). */
  async put(record: { data: FirehoseRecordData; partitionKey?: string }): Promise<void> {
    if (this.closed) throw new AwsValidationError({ message: "batcher is closed" });
    const bytes = toUint8(record.data);
    if (bytes.byteLength > MAX_RECORD_BYTES) {
      throw new AwsValidationError({ message: `record exceeds the ${MAX_RECORD_BYTES} byte limit` });
    }
    this.buffer.push({ data: bytes, partitionKey: record.partitionKey });
    this.bufferedBytes += bytes.byteLength;
    this.metrics.increment("recordsAccepted");

    const maxRecords = this.options.maxRecords ?? MAX_BATCH_RECORDS;
    const maxBytes = this.options.maxBytes ?? MAX_BATCH_RECORDS * MAX_RECORD_BYTES;
    if (this.buffer.length >= maxRecords || this.bufferedBytes >= maxBytes) {
      await this.flush();
      return;
    }
    this.scheduleTimer();
  }

  private scheduleTimer(): void {
    const interval = this.options.flushIntervalMs ?? 1000;
    if (this.timer || interval <= 0) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.flush().catch(() => undefined);
    }, interval);
    this.timer.unref?.();
  }

  /** Flushes the current buffer; concurrent calls are serialised. */
  flush(): Promise<RetryBatchResult | undefined> {
    const run = async (): Promise<RetryBatchResult | undefined> => {
      if (this.buffer.length === 0) return undefined;
      const batch = this.buffer.splice(0);
      const bytes = batch.reduce((sum, record) => sum + record.data.byteLength, 0);
      this.bufferedBytes = 0;
      if (this.timer) {
        clearTimeout(this.timer);
        this.timer = undefined;
      }

      const result = await this.client.putRecordBatchWithRetry(
        {
          deliveryStreamName: this.options.deliveryStreamName,
          records: batch.map((record) => ({ data: record.data, partitionKey: record.partitionKey })),
        },
        { maxRetries: this.options.maxRetries ?? 3 },
      );

      this.metrics.increment("flushes");
      this.metrics.increment("recordsFlushed", batch.length - result.failedPutCount);
      this.metrics.increment("recordsFailed", result.failedPutCount);
      this.metrics.increment("bytesFlushed", bytes);
      for (const failure of result.failures) this.options.onError?.(failure);
      this.options.onFlush?.(result);
      return result;
    };

    const next = this.flushChain.then(run, run);
    this.flushChain = next.catch(() => undefined);
    return next;
  }

  /** Flushes remaining records and stops the timer. */
  async close(): Promise<void> {
    this.closed = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    await this.flush();
    await this.flushChain;
  }

  snapshot(): BatcherMetrics {
    const counters = this.metrics.snapshot().counters;
    return {
      recordsAccepted: counters.recordsAccepted ?? 0,
      recordsFlushed: counters.recordsFlushed ?? 0,
      recordsFailed: counters.recordsFailed ?? 0,
      flushes: counters.flushes ?? 0,
      bytesFlushed: counters.bytesFlushed ?? 0,
      bufferLength: this.buffer.length,
    };
  }
}

function mapS3Destination(configuration: S3DestinationConfiguration): Record<string, unknown> {
  return {
    BucketARN: configuration.bucketARN,
    RoleARN: configuration.roleARN,
    Prefix: configuration.prefix,
    ErrorOutputPrefix: configuration.errorOutputPrefix,
    BufferingHints: configuration.bufferingHints
      ? { SizeInMBs: configuration.bufferingHints.sizeInMBs, IntervalInSeconds: configuration.bufferingHints.intervalInSeconds }
      : undefined,
    CompressionFormat: configuration.compressionFormat,
    EncryptionConfiguration: configuration.encryptionConfiguration
      ? {
          NoEncryptionConfig: configuration.encryptionConfiguration.noEncryptionConfig,
          KMSEncryptionConfig: configuration.encryptionConfiguration.kMSEncryptionConfig
            ? { AWSKMSKeyARN: configuration.encryptionConfiguration.kMSEncryptionConfig.aWSKMSKeyARN }
            : undefined,
        }
      : undefined,
    CloudWatchLoggingOptions: configuration.cloudWatchLoggingOptions
      ? {
          Enabled: configuration.cloudWatchLoggingOptions.enabled,
          LogGroupName: configuration.cloudWatchLoggingOptions.logGroupName,
          LogStreamName: configuration.cloudWatchLoggingOptions.logStreamName,
        }
      : undefined,
  };
}

function encodeData(data: FirehoseRecordData): string {
  return Buffer.from(toUint8(data)).toString("base64");
}

function toUint8(data: FirehoseRecordData): Uint8Array {
  if (typeof data === "string") return new TextEncoder().encode(data);
  if (data instanceof Uint8Array) return data;
  return new Uint8Array(data);
}

function validateBatch(records: Array<{ data: FirehoseRecordData }>): void {
  if (records.length === 0) throw new AwsValidationError({ message: "at least one record is required" });
  if (records.length > MAX_BATCH_RECORDS) {
    throw new AwsValidationError({ message: `a batch accepts at most ${MAX_BATCH_RECORDS} records` });
  }
  for (const record of records) {
    if (toUint8(record.data).byteLength > MAX_RECORD_BYTES) {
      throw new AwsValidationError({ message: `record exceeds the ${MAX_RECORD_BYTES} byte limit` });
    }
  }
}

function requireStream(name: string | undefined): void {
  if (!name) throw new AwsValidationError({ message: "deliveryStreamName is required" });
}

function parseJson<T>(response: AwsResponse): T {
  if (!response.text) return {} as T;
  try {
    return JSON.parse(response.text) as T;
  } catch (error) {
    throw new AwsServiceError({
      message: "Firehose returned invalid JSON",
      httpStatus: response.status,
      details: response.text.slice(0, 512),
      cause: error,
    });
  }
}
