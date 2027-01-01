// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * `@zyraxon-ai/own-azure-blob` — Azure Blob Storage client.
 *
 * Shared Key signing, account/service SAS generation, block blob uploads
 * (single shot and staged blocks), ranged and streaming downloads, flat
 * listing with markers, metadata/tags, server-side copy and typed errors.
 */
export {
  BLOB_API_VERSION,
  type AccountSasOptions,
  BlobServiceClient,
  type BlobClientOptions,
  type BlobItem,
  type BlobMetadata,
  type BlobProperties,
  type BlobSasOptions,
  BlobStorageError,
  BlobValidationError,
  BlockBlobClient,
  ContainerClient,
  type ContainerProperties,
  type DownloadOptions,
  type DownloadResult,
  type ListBlobsOptions,
  type ListBlobsPage,
  StorageSharedKeyCredential,
  type UploadOptions,
  type UploadResult,
  generateAccountSas,
  generateBlobSasUrl,
  generateContainerSas,
} from "./client";
