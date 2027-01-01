// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * `@zyraxon-ai/own-s3` — S3 object, bucket and multipart operations.
 *
 * Built on `@zyraxon-ai/own-sts` for signing, retries, error mapping and
 * metrics; adds S3 addressing (path-style or virtual-host), XML result parsing,
 * paginated listing, bulk delete semantics, tagging, conditional reads and
 * presigned URLs.
 */
export {
  type BucketSummary,
  type CopyObjectOptions,
  type CopyObjectResult,
  type DeleteObjectsResult,
  type GetObjectOptions,
  type GetObjectResult,
  type HeadObjectResult,
  type ListObjectsOptions,
  type ListObjectsResult,
  type ObjectCannnedAcl,
  type ObjectIdentifier,
  type ObjectTagging,
  type PresignOptions,
  type PutObjectOptions,
  type PutObjectResult,
  type S3ClientOptions,
  type S3ObjectSummary,
  type S3Uri,
  type StorageClass,
  S3Client,
  encodeS3Key,
  escapeXmlText,
  formatS3Uri,
  parseS3Uri,
} from "./client";
export { type UploadOptions, type UploadProgress, type UploadResult, MultipartUploader } from "./multipart";
