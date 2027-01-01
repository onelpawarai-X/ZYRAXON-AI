// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * High-level multipart upload.
 *
 * Splits the payload into parts, uploads them with bounded concurrency,
 * reports progress, honours an abort signal and always cleans up a failed
 * upload with `AbortMultipartUpload` so no orphaned parts are left behind.
 */
import { AwsValidationError } from "@zyraxon-ai/own-sts";
import type { ObjectIdentifier, S3Client, StorageClass } from "./client";

const DEFAULT_PART_SIZE = 8 * 1024 * 1024;
const MIN_PART_SIZE = 5 * 1024 * 1024;
const MAX_PARTS = 10_000;
const DEFAULT_CONCURRENCY = 3;

export interface UploadOptions {
  partSize?: number;
  concurrency?: number;
  contentType?: string;
  metadata?: Record<string, string>;
  storageClass?: StorageClass;
  serverSideEncryption?: "AES256" | "aws:kms";
  checksumSha256?: boolean;
  signal?: AbortSignal;
  onProgress?: (progress: UploadProgress) => void;
}

export interface UploadProgress {
  uploadedBytes: number;
  totalBytes: number;
  partsCompleted: number;
  partsTotal: number;
}

export interface UploadResult {
  etag: string | undefined;
  uploadId: string;
  parts: number;
}

interface PartResult {
  partNumber: number;
  etag: string;
  size: number;
}

export class MultipartUploader {
  constructor(private readonly client: S3Client) {}

  async run(options: ObjectIdentifier & UploadOptions & { body: Uint8Array | string }): Promise<UploadResult> {
    const body = typeof options.body === "string" ? new TextEncoder().encode(options.body) : options.body;
    const partSize = options.partSize ?? DEFAULT_PART_SIZE;
    if (partSize < MIN_PART_SIZE) {
      throw new AwsValidationError({ message: `partSize must be at least ${MIN_PART_SIZE} bytes` });
    }
    if (body.byteLength === 0) throw new AwsValidationError({ message: "cannot upload an empty body" });

    if (body.byteLength <= partSize) {
      const result = await this.client.putObject({ ...options, body, checksumSha256: options.checksumSha256 });
      options.onProgress?.({ uploadedBytes: body.byteLength, totalBytes: body.byteLength, partsCompleted: 1, partsTotal: 1 });
      return { etag: result.etag, uploadId: "", parts: 1 };
    }

    const partsTotal = Math.ceil(body.byteLength / partSize);
    if (partsTotal > MAX_PARTS) {
      throw new AwsValidationError({ message: `upload needs ${partsTotal} parts, above the ${MAX_PARTS} part limit` });
    }
    const concurrency = Math.max(1, Math.min(options.concurrency ?? DEFAULT_CONCURRENCY, partsTotal));

    throwIfAborted(options.signal);
    const { uploadId } = await this.client.createMultipartUpload({
      bucket: options.bucket,
      key: options.key,
      contentType: options.contentType,
      metadata: options.metadata,
      storageClass: options.storageClass,
      serverSideEncryption: options.serverSideEncryption,
    });

    const completed: PartResult[] = [];
    let uploadedBytes = 0;
    let nextPart = 1;

    const worker = async (): Promise<void> => {
      for (;;) {
        throwIfAborted(options.signal);
        const partNumber = nextPart++;
        if (partNumber > partsTotal) return;
        const start = (partNumber - 1) * partSize;
        const chunk = body.subarray(start, Math.min(start + partSize, body.byteLength));
        const uploaded = await this.client.uploadPart({
          bucket: options.bucket,
          key: options.key,
          uploadId,
          partNumber,
          body: chunk,
          checksumSha256: options.checksumSha256,
        });
        if (!uploaded.etag) throw new AwsValidationError({ message: `part ${partNumber} returned no ETag` });
        completed.push({ partNumber, etag: uploaded.etag, size: chunk.byteLength });
        uploadedBytes += chunk.byteLength;
        options.onProgress?.({ uploadedBytes, totalBytes: body.byteLength, partsCompleted: completed.length, partsTotal });
      }
    };

    try {
      await Promise.all(Array.from({ length: concurrency }, () => worker()));
      const result = await this.client.completeMultipartUpload({
        bucket: options.bucket,
        key: options.key,
        uploadId,
        parts: completed.map(({ partNumber, etag }) => ({ partNumber, etag })),
      });
      return { etag: result.etag, uploadId, parts: partsTotal };
    } catch (error) {
      await this.client.abortMultipartUpload({ bucket: options.bucket, key: options.key, uploadId }).catch(() => undefined);
      throw error;
    }
  }
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    throw signal.reason instanceof Error ? signal.reason : new Error("upload aborted");
  }
}
