// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * S3 client.
 *
 * Path-style or virtual-host addressing, SigV4 (payload hashed for buffered
 * bodies, `UNSIGNED-PAYLOAD` for streaming reads), paginated listing, bulk
 * deletes with per-key results, copy, tagging, conditional requests and
 * presigned URLs. All transport concerns (retries, metrics, error mapping) are
 * delegated to `@zyraxon-ai/own-sts`.
 */
import {
  type AwsCredentials,
  type AwsHttpClientOptions,
  type AwsRequest,
  type AwsResponse,
  type CredentialsProvider,
  type Metrics,
  AwsHttpClient,
  AwsServiceError,
  AwsValidationError,
  type XmlNode,
  asArray,
  childText,
  childrenOf,
  findChild,
  parseXml,
  presignUrl,
} from "@zyraxon-ai/own-sts";
import { MultipartUploader, type UploadOptions } from "./multipart";

export interface S3ClientOptions {
  region?: string;
  endpoint?: string;
  credentials?: AwsCredentials | CredentialsProvider;
  forcePathStyle?: boolean;
  fetch?: typeof fetch;
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  requestTimeoutMs?: number;
  metrics?: Metrics;
  clock?: () => Date;
  userAgent?: string;
}

export interface ObjectIdentifier {
  bucket: string;
  key: string;
}

export interface PutObjectOptions extends ObjectIdentifier {
  body: string | Uint8Array | ArrayBuffer | Blob;
  contentType?: string;
  metadata?: Record<string, string>;
  tags?: Record<string, string>;
  cacheControl?: string;
  contentDisposition?: string;
  contentEncoding?: string;
  contentLanguage?: string;
  storageClass?: StorageClass;
  serverSideEncryption?: "AES256" | "aws:kms";
  sseKmsKeyId?: string;
  acl?: ObjectCannnedAcl;
  /** Fails with 412 when the object already exists. */
  ifNoneMatch?: "*";
  checksumSha256?: boolean;
}

export type ObjectCannnedAcl = "private" | "public-read" | "public-read-write" | "authenticated-read" | "bucket-owner-read" | "bucket-owner-full-control";
export type StorageClass = "STANDARD" | "STANDARD_IA" | "ONEZONE_IA" | "INTELLIGENT_TIERING" | "GLACIER" | "DEEP_ARCHIVE" | "REDUCED_REDUNDANCY";

export interface PutObjectResult {
  etag: string | undefined;
  versionId: string | undefined;
  checksumSha256: string | undefined;
}

export interface GetObjectOptions extends ObjectIdentifier {
  range?: string;
  ifMatch?: string;
  ifNoneMatch?: string;
  ifModifiedSince?: Date;
  ifUnmodifiedSince?: Date;
  versionId?: string;
  responseContentType?: string;
  responseContentDisposition?: string;
}

export interface GetObjectResult {
  body: Uint8Array;
  text: string;
  contentType: string | undefined;
  contentLength: number | undefined;
  etag: string | undefined;
  lastModified: Date | undefined;
  metadata: Record<string, string>;
  versionId: string | undefined;
  storageClass: string | undefined;
}

export interface HeadObjectResult extends Omit<GetObjectResult, "body" | "text"> {
  acceptRanges: string | undefined;
}

export interface ListObjectsOptions {
  bucket: string;
  prefix?: string;
  delimiter?: string;
  maxKeys?: number;
  continuationToken?: string;
  startAfter?: string;
  fetchOwner?: boolean;
  encodingType?: "url";
}

export interface S3ObjectSummary {
  key: string;
  etag: string | undefined;
  size: number;
  lastModified: Date | undefined;
  storageClass: string | undefined;
  ownerId?: string;
}

export interface ListObjectsResult {
  objects: S3ObjectSummary[];
  commonPrefixes: string[];
  isTruncated: boolean;
  nextContinuationToken: string | undefined;
  keyCount: number;
  name: string | undefined;
  prefix: string | undefined;
  delimiter: string | undefined;
}

export interface CopyObjectOptions {
  source: ObjectIdentifier;
  destination: ObjectIdentifier;
  metadataDirective?: "COPY" | "REPLACE";
  metadata?: Record<string, string>;
  contentType?: string;
  storageClass?: StorageClass;
  serverSideEncryption?: "AES256" | "aws:kms";
  sseKmsKeyId?: string;
  taggingDirective?: "COPY" | "REPLACE";
  tags?: Record<string, string>;
}

export interface CopyObjectResult {
  etag: string | undefined;
  lastModified: Date | undefined;
  versionId: string | undefined;
}

export interface BucketSummary {
  name: string;
  creationDate: Date | undefined;
}

export interface DeleteObjectsResult {
  deleted: Array<{ key: string; versionId?: string }>;
  errors: Array<{ key: string; code: string | undefined; message: string | undefined }>;
}

export interface PresignOptions {
  expiresIn?: number;
  contentType?: string;
  versionId?: string;
  responseContentDisposition?: string;
  metadata?: Record<string, string>;
}

export interface ObjectTagging {
  tags: Record<string, string>;
}

const MAX_KEYS_LIMIT = 1000;

export class S3Client {
  readonly region: string;
  readonly endpoint: string;
  readonly metrics: Metrics;
  private readonly options: S3ClientOptions;
  private readonly transports = new Map<string, AwsHttpClient>();
  private readonly credentials: AwsCredentials | CredentialsProvider;

  constructor(options: S3ClientOptions = {}) {
    this.options = options;
    this.region = options.region ?? "us-east-1";
    this.credentials = options.credentials ?? {
      accessKeyId: "anonymous",
      secretAccessKey: "anonymous",
    };
    this.endpoint = options.endpoint ?? `https://s3.${this.region}.amazonaws.com`;
    this.metrics = this.transport("*").metrics;
  }

  get forcePathStyle(): boolean {
    return this.options.forcePathStyle ?? Boolean(this.options.endpoint);
  }

  private transport(bucket: string): AwsHttpClient {
    const virtualHost = !this.forcePathStyle && bucket !== "*";
    const cacheKey = virtualHost ? bucket : "*";
    const existing = this.transports.get(cacheKey);
    if (existing) return existing;

    const base = new URL(this.endpoint);
    if (virtualHost) base.hostname = `${bucket}.${base.hostname}`;
    const transportOptions: AwsHttpClientOptions = {
      region: this.region,
      service: "s3",
      endpoint: base.toString(),
      credentials: this.credentials,
      fetch: this.options.fetch,
      maxAttempts: this.options.maxAttempts,
      baseDelayMs: this.options.baseDelayMs,
      maxDelayMs: this.options.maxDelayMs,
      requestTimeoutMs: this.options.requestTimeoutMs,
      metrics: this.options.metrics,
      clock: this.options.clock,
      userAgent: this.options.userAgent,
      escapePath: false,
      includeContentSha256: true,
    };
    const client = new AwsHttpClient(transportOptions);
    this.transports.set(cacheKey, client);
    return client;
  }

  private objectPath(bucket: string, key: string): string {
    const encodedKey = encodeS3Key(key);
    return this.forcePathStyle ? `/${encodeURIComponent(bucket)}/${encodedKey}` : `/${encodedKey}`;
  }

  private bucketPath(bucket: string): string {
    return this.forcePathStyle ? `/${encodeURIComponent(bucket)}` : "/";
  }

  private send(bucket: string, request: AwsRequest): Promise<AwsResponse> {
    return this.transport(bucket).request(request);
  }

  // ---------------------------------------------------------------- objects

  async putObject(options: PutObjectOptions): Promise<PutObjectResult> {
    assertBucketAndKey(options);
    const headers: Record<string, string> = {};
    applyObjectHeaders(headers, options);
    if (options.ifNoneMatch) headers["if-none-match"] = options.ifNoneMatch;
    if (options.tags) headers["x-amz-tagging"] = new URLSearchParams(options.tags).toString();

    const body = await toBytes(options.body);
    if (options.checksumSha256) headers["x-amz-checksum-sha256"] = await sha256Base64(body);

    const response = await this.send(options.bucket, {
      method: "PUT",
      path: this.objectPath(options.bucket, options.key),
      headers,
      body,
      operation: "s3:PutObject",
      contentType: options.contentType,
      responseType: "none",
    });

    return {
      etag: response.headers.get("etag") ?? undefined,
      versionId: response.headers.get("x-amz-version-id") ?? undefined,
      checksumSha256: response.headers.get("x-amz-checksum-sha256") ?? undefined,
    };
  }

  async getObject(options: GetObjectOptions): Promise<GetObjectResult> {
    assertBucketAndKey(options);
    const response = await this.send(options.bucket, {
      method: "GET",
      path: this.objectPath(options.bucket, options.key),
      query: objectQuery(options),
      headers: conditionalHeaders(options),
      operation: "s3:GetObject",
    });

    return {
      body: response.body,
      text: response.text,
      contentType: response.headers.get("content-type") ?? undefined,
      contentLength: numberOrUndefined(response.headers.get("content-length")),
      etag: response.headers.get("etag") ?? undefined,
      lastModified: dateOrUndefined(response.headers.get("last-modified")),
      metadata: extractMetadata(response.headers),
      versionId: response.headers.get("x-amz-version-id") ?? undefined,
      storageClass: response.headers.get("x-amz-storage-class") ?? undefined,
    };
  }

  /** Streams the object body without buffering it in memory. */
  async getObjectStream(options: GetObjectOptions): Promise<{
    stream: ReadableStream<Uint8Array>;
    contentType: string | undefined;
    contentLength: number | undefined;
    etag: string | undefined;
    metadata: Record<string, string>;
  }> {
    assertBucketAndKey(options);
    const response = await this.send(options.bucket, {
      method: "GET",
      path: this.objectPath(options.bucket, options.key),
      query: objectQuery(options),
      headers: conditionalHeaders(options),
      operation: "s3:GetObject",
      responseType: "stream",
    });
    if (!response.stream) throw new AwsServiceError({ message: "S3 returned no body stream", httpStatus: response.status });
    return {
      stream: response.stream,
      contentType: response.headers.get("content-type") ?? undefined,
      contentLength: numberOrUndefined(response.headers.get("content-length")),
      etag: response.headers.get("etag") ?? undefined,
      metadata: extractMetadata(response.headers),
    };
  }

  async headObject(options: ObjectIdentifier & { versionId?: string }): Promise<HeadObjectResult> {
    assertBucketAndKey(options);
    const response = await this.send(options.bucket, {
      method: "HEAD",
      path: this.objectPath(options.bucket, options.key),
      query: options.versionId ? { versionId: options.versionId } : undefined,
      operation: "s3:HeadObject",
      responseType: "none",
    });
    return {
      contentType: response.headers.get("content-type") ?? undefined,
      contentLength: numberOrUndefined(response.headers.get("content-length")),
      etag: response.headers.get("etag") ?? undefined,
      lastModified: dateOrUndefined(response.headers.get("last-modified")),
      metadata: extractMetadata(response.headers),
      versionId: response.headers.get("x-amz-version-id") ?? undefined,
      storageClass: response.headers.get("x-amz-storage-class") ?? undefined,
      acceptRanges: response.headers.get("accept-ranges") ?? undefined,
    };
  }

  async objectExists(options: ObjectIdentifier): Promise<boolean> {
    try {
      await this.headObject(options);
      return true;
    } catch (error) {
      if (error instanceof AwsServiceError && (error.httpStatus === 404 || error.code === "NotFound")) return false;
      throw error;
    }
  }

  async deleteObject(options: ObjectIdentifier & { versionId?: string }): Promise<void> {
    assertBucketAndKey(options);
    await this.send(options.bucket, {
      method: "DELETE",
      path: this.objectPath(options.bucket, options.key),
      query: options.versionId ? { versionId: options.versionId } : undefined,
      operation: "s3:DeleteObject",
      responseType: "none",
    });
  }

  /** Bulk delete; S3 reports per-key failures inside a 200 response. */
  async deleteObjects(bucket: string, keys: string[], options: { quiet?: boolean } = {}): Promise<DeleteObjectsResult> {
    assertBucket(bucket);
    if (keys.length === 0) return { deleted: [], errors: [] };
    if (keys.length > MAX_KEYS_LIMIT) throw new AwsValidationError({ message: `deleteObjects accepts at most ${MAX_KEYS_LIMIT} keys` });

    const body =
      `<Delete xmlns="http://s3.amazonaws.com/doc/2006-03-01/">` +
      (options.quiet ? "<Quiet>true</Quiet>" : "") +
      keys.map((key) => `<Object><Key>${escapeXmlText(key)}</Key></Object>`).join("") +
      `</Delete>`;

    const response = await this.send(bucket, {
      method: "POST",
      path: `${this.bucketPath(bucket)}${this.forcePathStyle ? "/" : ""}`.replace(/\/$/, "/"),
      query: { delete: "" },
      headers: { "content-type": "application/xml" },
      body,
      operation: "s3:DeleteObjects",
    });

    const root = parseXml(response.text);
    return {
      deleted: childrenOf(root, "Deleted").map((node) => ({
        key: childText(node, "Key") ?? "",
        versionId: childText(node, "VersionId"),
      })),
      errors: childrenOf(root, "Error").map((node) => ({
        key: childText(node, "Key") ?? "",
        code: childText(node, "Code"),
        message: childText(node, "Message"),
      })),
    };
  }

  async copyObject(options: CopyObjectOptions): Promise<CopyObjectResult> {
    assertBucketAndKey(options.source);
    assertBucketAndKey(options.destination);
    const headers: Record<string, string> = {
      "x-amz-copy-source": `/${options.source.bucket}/${encodeS3Key(options.source.key)}`,
    };
    if (options.metadataDirective) headers["x-amz-metadata-directive"] = options.metadataDirective;
    if (options.taggingDirective) headers["x-amz-tagging-directive"] = options.taggingDirective;
    if (options.metadata) for (const [key, value] of Object.entries(options.metadata)) headers[`x-amz-meta-${key}`] = value;
    if (options.contentType) headers["content-type"] = options.contentType;
    if (options.storageClass) headers["x-amz-storage-class"] = options.storageClass;
    if (options.serverSideEncryption) headers["x-amz-server-side-encryption"] = options.serverSideEncryption;
    if (options.sseKmsKeyId) headers["x-amz-server-side-encryption-aws-kms-key-id"] = options.sseKmsKeyId;
    if (options.tags) headers["x-amz-tagging"] = new URLSearchParams(options.tags).toString();

    const response = await this.send(options.destination.bucket, {
      method: "PUT",
      path: this.objectPath(options.destination.bucket, options.destination.key),
      headers,
      operation: "s3:CopyObject",
    });

    const root = parseXml(response.text);
    const result = findChild(root, "CopyObjectResult") ?? root;
    return {
      etag: childText(result, "ETag"),
      lastModified: dateOrUndefined(childText(result, "LastModified")),
      versionId: response.headers.get("x-amz-version-id") ?? undefined,
    };
  }

  // ---------------------------------------------------------------- listing

  async listObjects(options: ListObjectsOptions): Promise<ListObjectsResult> {
    assertBucket(options.bucket);
    if (options.maxKeys !== undefined && (options.maxKeys < 1 || options.maxKeys > MAX_KEYS_LIMIT)) {
      throw new AwsValidationError({ message: `maxKeys must be between 1 and ${MAX_KEYS_LIMIT}` });
    }
    const response = await this.send(options.bucket, {
      method: "GET",
      path: this.bucketPath(options.bucket),
      query: {
        "list-type": "2",
        prefix: options.prefix,
        delimiter: options.delimiter,
        "max-keys": options.maxKeys,
        "continuation-token": options.continuationToken,
        "start-after": options.startAfter,
        "fetch-owner": options.fetchOwner === undefined ? undefined : String(options.fetchOwner),
        "encoding-type": options.encodingType,
      },
      operation: "s3:ListObjectsV2",
    });

    const root = parseXml(response.text);
    const truncated = childText(root, "IsTruncated") === "true";
    return {
      objects: childrenOf(root, "Contents").map(parseObjectSummary),
      commonPrefixes: childrenOf(root, "CommonPrefixes").map((node) => childText(node, "Prefix") ?? ""),
      isTruncated: truncated,
      nextContinuationToken: truncated ? childText(root, "NextContinuationToken") : undefined,
      keyCount: numberOrUndefined(childText(root, "KeyCount")) ?? 0,
      name: childText(root, "Name"),
      prefix: childText(root, "Prefix"),
      delimiter: childText(root, "Delimiter"),
    };
  }

  /** Iterates every page; use `for await` to stream keys from huge buckets. */
  async *listAllObjects(options: Omit<ListObjectsOptions, "continuationToken">): AsyncGenerator<ListObjectsResult> {
    let continuationToken: string | undefined;
    do {
      const page = await this.listObjects({ ...options, continuationToken });
      yield page;
      continuationToken = page.nextContinuationToken;
    } while (continuationToken);
  }

  /** Collects every key under a prefix into a flat array. */
  async listAllKeys(options: Omit<ListObjectsOptions, "continuationToken">): Promise<S3ObjectSummary[]> {
    const objects: S3ObjectSummary[] = [];
    for await (const page of this.listAllObjects(options)) objects.push(...page.objects);
    return objects;
  }

  // ---------------------------------------------------------------- buckets

  async listBuckets(): Promise<BucketSummary[]> {
    const response = await this.send("*", { method: "GET", path: "/", operation: "s3:ListBuckets" });
    const root = parseXml(response.text);
    const buckets = findChild(root, "Buckets");
    return (buckets ? childrenOf(buckets, "Bucket") : []).map((node) => ({
      name: childText(node, "Name") ?? "",
      creationDate: dateOrUndefined(childText(node, "CreationDate")),
    }));
  }

  async createBucket(bucket: string, options: { region?: string; acl?: ObjectCannnedAcl } = {}): Promise<void> {
    assertBucket(bucket);
    const region = options.region ?? this.region;
    const body =
      region === "us-east-1"
        ? undefined
        : `<CreateBucketConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><LocationConstraint>${region}</LocationConstraint></CreateBucketConfiguration>`;
    await this.send(bucket, {
      method: "PUT",
      path: this.bucketPath(bucket),
      headers: options.acl ? { "x-amz-acl": options.acl } : {},
      body,
      contentType: body ? "application/xml" : undefined,
      operation: "s3:CreateBucket",
      responseType: "none",
    });
  }

  async deleteBucket(bucket: string): Promise<void> {
    assertBucket(bucket);
    await this.send(bucket, { method: "DELETE", path: this.bucketPath(bucket), operation: "s3:DeleteBucket", responseType: "none" });
  }

  async headBucket(bucket: string): Promise<{ region: string | undefined }> {
    assertBucket(bucket);
    const response = await this.send(bucket, {
      method: "HEAD",
      path: this.bucketPath(bucket),
      operation: "s3:HeadBucket",
      responseType: "none",
    });
    return { region: response.headers.get("x-amz-bucket-region") ?? undefined };
  }

  // ---------------------------------------------------------------- tagging

  async putObjectTagging(options: ObjectIdentifier & { tags: Record<string, string> }): Promise<void> {
    assertBucketAndKey(options);
    const body =
      `<Tagging xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><TagSet>` +
      Object.entries(options.tags)
        .map(([key, value]) => `<Tag><Key>${escapeXmlText(key)}</Key><Value>${escapeXmlText(value)}</Value></Tag>`)
        .join("") +
      `</TagSet></Tagging>`;
    await this.send(options.bucket, {
      method: "PUT",
      path: this.objectPath(options.bucket, options.key),
      query: { tagging: "" },
      headers: { "content-type": "application/xml" },
      body,
      operation: "s3:PutObjectTagging",
      responseType: "none",
    });
  }

  async getObjectTagging(options: ObjectIdentifier): Promise<ObjectTagging> {
    assertBucketAndKey(options);
    const response = await this.send(options.bucket, {
      method: "GET",
      path: this.objectPath(options.bucket, options.key),
      query: { tagging: "" },
      operation: "s3:GetObjectTagging",
    });
    const root = parseXml(response.text);
    const tagSet = findChild(root, "TagSet");
    const tags: Record<string, string> = {};
    for (const tag of tagSet ? childrenOf(tagSet, "Tag") : []) {
      const key = childText(tag, "Key");
      if (key) tags[key] = childText(tag, "Value") ?? "";
    }
    return { tags };
  }

  // ---------------------------------------------------------------- multipart

  async createMultipartUpload(
    options: ObjectIdentifier & { contentType?: string; metadata?: Record<string, string>; storageClass?: StorageClass; serverSideEncryption?: "AES256" | "aws:kms" },
  ): Promise<{ uploadId: string }> {
    assertBucketAndKey(options);
    const headers: Record<string, string> = {};
    if (options.contentType) headers["content-type"] = options.contentType;
    if (options.storageClass) headers["x-amz-storage-class"] = options.storageClass;
    if (options.serverSideEncryption) headers["x-amz-server-side-encryption"] = options.serverSideEncryption;
    if (options.metadata) for (const [key, value] of Object.entries(options.metadata)) headers[`x-amz-meta-${key}`] = value;

    const response = await this.send(options.bucket, {
      method: "POST",
      path: this.objectPath(options.bucket, options.key),
      query: { uploads: "" },
      headers,
      operation: "s3:CreateMultipartUpload",
    });
    const root = parseXml(response.text);
    const uploadId = childText(root, "UploadId");
    if (!uploadId) throw new AwsServiceError({ message: "S3 did not return an UploadId" });
    return { uploadId };
  }

  async uploadPart(options: ObjectIdentifier & { uploadId: string; partNumber: number; body: Uint8Array | string; checksumSha256?: boolean }): Promise<{ etag: string | undefined; checksumSha256: string | undefined }> {
    assertBucketAndKey(options);
    if (options.partNumber < 1 || options.partNumber > 10_000) {
      throw new AwsValidationError({ message: "partNumber must be between 1 and 10000" });
    }
    const body = await toBytes(options.body);
    const headers: Record<string, string> = {};
    if (options.checksumSha256) headers["x-amz-checksum-sha256"] = await sha256Base64(body);
    const response = await this.send(options.bucket, {
      method: "PUT",
      path: this.objectPath(options.bucket, options.key),
      query: { partNumber: options.partNumber, uploadId: options.uploadId },
      headers,
      body,
      operation: "s3:UploadPart",
      responseType: "none",
    });
    return {
      etag: response.headers.get("etag") ?? undefined,
      checksumSha256: response.headers.get("x-amz-checksum-sha256") ?? undefined,
    };
  }

  async completeMultipartUpload(
    options: ObjectIdentifier & { uploadId: string; parts: Array<{ partNumber: number; etag: string }> },
  ): Promise<{ etag: string | undefined; location: string | undefined }> {
    assertBucketAndKey(options);
    const body =
      `<CompleteMultipartUpload>` +
      options.parts
        .slice()
        .sort((a, b) => a.partNumber - b.partNumber)
        .map((part) => `<Part><PartNumber>${part.partNumber}</PartNumber><ETag>${escapeXmlText(part.etag)}</ETag></Part>`)
        .join("") +
      `</CompleteMultipartUpload>`;
    const response = await this.send(options.bucket, {
      method: "POST",
      path: this.objectPath(options.bucket, options.key),
      query: { uploadId: options.uploadId },
      headers: { "content-type": "application/xml" },
      body,
      operation: "s3:CompleteMultipartUpload",
    });
    const root = parseXml(response.text);
    return { etag: childText(root, "ETag"), location: childText(root, "Location") };
  }

  async abortMultipartUpload(options: ObjectIdentifier & { uploadId: string }): Promise<void> {
    assertBucketAndKey(options);
    await this.send(options.bucket, {
      method: "DELETE",
      path: this.objectPath(options.bucket, options.key),
      query: { uploadId: options.uploadId },
      operation: "s3:AbortMultipartUpload",
      responseType: "none",
    });
  }

  /** High-level multipart upload: part sizing, concurrency, per-part retries. */
  upload(options: ObjectIdentifier & UploadOptions & { body: Uint8Array | string }): Promise<{ etag: string | undefined; uploadId: string; parts: number }> {
    return new MultipartUploader(this).run(options);
  }

  // ---------------------------------------------------------------- presign

  presignGetUrl(options: ObjectIdentifier & PresignOptions): string {
    assertBucketAndKey(options);
    const transport = this.transport(options.bucket);
    const query: Record<string, string> = {};
    if (options.versionId) query.versionId = options.versionId;
    if (options.responseContentDisposition) query["response-content-disposition"] = options.responseContentDisposition;
    const presigned = presignUrl({
      method: "GET",
      url: `${transport.endpoint}${this.objectPath(options.bucket, options.key)}${buildQueryString(query)}`,
      options: {
        region: this.region,
        service: "s3",
        credentials: this.credentialsSync(),
        date: this.options.clock?.(),
        expiresIn: options.expiresIn ?? 900,
        escapePath: false,
      },
    });
    return presigned.url;
  }

  presignPutUrl(options: ObjectIdentifier & PresignOptions): string {
    assertBucketAndKey(options);
    const transport = this.transport(options.bucket);
    const headers: Record<string, string> = {};
    if (options.contentType) headers["content-type"] = options.contentType;
    if (options.metadata) for (const [key, value] of Object.entries(options.metadata)) headers[`x-amz-meta-${key}`] = value;
    const presigned = presignUrl({
      method: "PUT",
      url: `${transport.endpoint}${this.objectPath(options.bucket, options.key)}`,
      headers,
      options: {
        region: this.region,
        service: "s3",
        credentials: this.credentialsSync(),
        date: this.options.clock?.(),
        expiresIn: options.expiresIn ?? 900,
        escapePath: false,
        signedHeaders: Object.keys(headers),
      },
    });
    return presigned.url;
  }

  private credentialsSync(): AwsCredentials {
    if (typeof this.credentials === "function") {
      throw new AwsValidationError({ message: "presigning requires static credentials" });
    }
    return this.credentials;
  }
}

export interface S3Uri {
  bucket: string;
  key: string;
}

/** Parses `s3://bucket/key`. */
export function parseS3Uri(uri: string): S3Uri {
  const match = /^s3:\/\/([^/]+)\/?(.*)$/.exec(uri);
  if (!match) throw new AwsValidationError({ message: `invalid S3 URI: ${uri}` });
  return { bucket: match[1]!, key: decodeURIComponent(match[2] ?? "") };
}

export function formatS3Uri(bucket: string, key: string): string {
  return `s3://${bucket}/${key}`;
}

export function encodeS3Key(key: string): string {
  return key
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

function buildQueryString(query: Record<string, string>): string {
  const params = new URLSearchParams(query);
  const serialized = params.toString();
  return serialized ? `?${serialized}` : "";
}

function assertBucket(bucket: string): void {
  if (!bucket) throw new AwsValidationError({ message: "bucket is required" });
}

function assertBucketAndKey(options: { bucket?: string; key?: string }): void {
  if (!options.bucket) throw new AwsValidationError({ message: "bucket is required" });
  if (!options.key) throw new AwsValidationError({ message: "key is required" });
}

function applyObjectHeaders(headers: Record<string, string>, options: PutObjectOptions): void {
  if (options.metadata) for (const [key, value] of Object.entries(options.metadata)) headers[`x-amz-meta-${key}`] = value;
  if (options.cacheControl) headers["cache-control"] = options.cacheControl;
  if (options.contentDisposition) headers["content-disposition"] = options.contentDisposition;
  if (options.contentEncoding) headers["content-encoding"] = options.contentEncoding;
  if (options.contentLanguage) headers["content-language"] = options.contentLanguage;
  if (options.storageClass) headers["x-amz-storage-class"] = options.storageClass;
  if (options.serverSideEncryption) headers["x-amz-server-side-encryption"] = options.serverSideEncryption;
  if (options.sseKmsKeyId) headers["x-amz-server-side-encryption-aws-kms-key-id"] = options.sseKmsKeyId;
  if (options.acl) headers["x-amz-acl"] = options.acl;
}

function conditionalHeaders(options: GetObjectOptions): Record<string, string> {
  const headers: Record<string, string> = {};
  if (options.range) headers.range = options.range;
  if (options.ifMatch) headers["if-match"] = options.ifMatch;
  if (options.ifNoneMatch) headers["if-none-match"] = options.ifNoneMatch;
  if (options.ifModifiedSince) headers["if-modified-since"] = options.ifModifiedSince.toUTCString();
  if (options.ifUnmodifiedSince) headers["if-unmodified-since"] = options.ifUnmodifiedSince.toUTCString();
  return headers;
}

function objectQuery(options: GetObjectOptions): Record<string, string> | undefined {
  const query: Record<string, string> = {};
  if (options.versionId) query.versionId = options.versionId;
  if (options.responseContentType) query["response-content-type"] = options.responseContentType;
  if (options.responseContentDisposition) query["response-content-disposition"] = options.responseContentDisposition;
  return Object.keys(query).length > 0 ? query : undefined;
}

function parseObjectSummary(node: XmlNode): S3ObjectSummary {
  const owner = findChild(node, "Owner");
  return {
    key: childText(node, "Key") ?? "",
    etag: childText(node, "ETag"),
    size: numberOrUndefined(childText(node, "Size")) ?? 0,
    lastModified: dateOrUndefined(childText(node, "LastModified")),
    storageClass: childText(node, "StorageClass"),
    ownerId: owner ? childText(owner, "ID") : undefined,
  };
}

function extractMetadata(headers: Headers): Record<string, string> {
  const metadata: Record<string, string> = {};
  headers.forEach((value, key) => {
    if (key.toLowerCase().startsWith("x-amz-meta-")) metadata[key.slice("x-amz-meta-".length)] = value;
  });
  return metadata;
}

async function toBytes(body: string | Uint8Array | ArrayBuffer | Blob): Promise<Uint8Array> {
  if (typeof body === "string") return new TextEncoder().encode(body);
  if (body instanceof Uint8Array) return body;
  if (body instanceof ArrayBuffer) return new Uint8Array(body);
  return new Uint8Array(await body.arrayBuffer());
}

async function sha256Base64(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as unknown as ArrayBuffer);
  return Buffer.from(new Uint8Array(digest)).toString("base64");
}

function numberOrUndefined(value: string | null | undefined): number | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function dateOrUndefined(value: string | null | undefined): Date | undefined {
  if (!value) return undefined;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

export function escapeXmlText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export { asArray };
