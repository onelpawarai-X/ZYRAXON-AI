// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Azure Blob Storage.
 *
 * Shared Key signing (canonicalised headers and resource), account/service SAS
 * generation, block blob upload (single shot and staged blocks), ranged and
 * streaming download, flat listing with markers, metadata, copy and typed
 * errors. Retries are handled locally so the package stays independent of the
 * AWS transport.
 */
import { createHmac, randomUUID } from "node:crypto";

export const BLOB_API_VERSION = "2023-11-03";
const DEFAULT_RETRY_ATTEMPTS = 3;
const DEFAULT_BASE_DELAY_MS = 50;
const BLOCK_SIZE = 8 * 1024 * 1024;

export interface BlobErrorInit {
  message: string;
  code?: string;
  status?: number;
  requestId?: string;
  retryable?: boolean;
  details?: unknown;
  cause?: unknown;
}

export class BlobStorageError extends Error {
  readonly code: string | undefined;
  readonly status: number | undefined;
  readonly requestId: string | undefined;
  readonly retryable: boolean;
  readonly details: unknown;

  constructor(init: BlobErrorInit) {
    super(init.message, init.cause === undefined ? undefined : { cause: init.cause });
    this.name = "BlobStorageError";
    this.code = init.code;
    this.status = init.status;
    this.requestId = init.requestId;
    this.retryable = init.retryable ?? false;
    this.details = init.details;
  }
}

export class BlobValidationError extends BlobStorageError {
  constructor(message: string) {
    super({ message, code: "ValidationError" });
    this.name = "BlobValidationError";
  }
}

export class StorageSharedKeyCredential {
  constructor(
    readonly accountName: string,
    readonly accountKey: string,
  ) {
    if (!accountName) throw new BlobValidationError("accountName is required");
    if (!accountKey) throw new BlobValidationError("accountKey is required");
  }

  computeHmac(stringToSign: string): string {
    return createHmac("sha256", Buffer.from(this.accountKey, "base64")).update(stringToSign, "utf8").digest("base64");
  }

  /** Builds the Shared Key string-to-sign for a request. */
  stringToSign(input: {
    method: string;
    headers: Record<string, string>;
    containerName?: string;
    blobName?: string;
    query?: Record<string, string | undefined>;
  }): string {
    const headers = lowerCaseHeaders(input.headers);
    const contentLength = headers["content-length"] === "0" ? "" : (headers["content-length"] ?? "");
    const canonicalizedHeaders = Object.entries(headers)
      .filter(([name]) => name.startsWith("x-ms-"))
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([name, value]) => `${name}:${value.trim().replace(/\s+/g, " ")}\n`)
      .join("");

    const path = [input.containerName, input.blobName].filter(Boolean).join("/");
    let canonicalizedResource = `/${this.accountName}/${path}`;
    const query = input.query ?? {};
    for (const key of Object.keys(query).sort()) {
      const value = query[key];
      if (value === undefined) continue;
      canonicalizedResource += `\n${key.toLowerCase()}:${value}`;
    }

    return [
      input.method.toUpperCase(),
      headers["content-encoding"] ?? "",
      headers["content-language"] ?? "",
      contentLength,
      headers["content-md5"] ?? "",
      headers["content-type"] ?? "",
      "",
      headers["if-modified-since"] ?? "",
      headers["if-match"] ?? "",
      headers["if-none-match"] ?? "",
      headers["if-unmodified-since"] ?? "",
      headers.range ?? "",
      canonicalizedHeaders + canonicalizedResource,
    ].join("\n");
  }

  sign(input: { method: string; headers: Record<string, string>; containerName?: string; blobName?: string; query?: Record<string, string | undefined> }): Record<string, string> {
    const headers: Record<string, string> = { ...input.headers };
    if (!hasHeader(headers, "x-ms-date")) headers["x-ms-date"] = new Date().toUTCString();
    if (!hasHeader(headers, "x-ms-version")) headers["x-ms-version"] = BLOB_API_VERSION;
    const stringToSign = this.stringToSign({ ...input, headers });
    headers.authorization = `SharedKey ${this.accountName}:${this.computeHmac(stringToSign)}`;
    return headers;
  }
}

export interface BlobClientOptions {
  accountName: string;
  accountKey?: string;
  /** Overrides the default `https://{account}.blob.core.windows.net`. */
  endpoint?: string;
  /** When set, requests are authorised with the SAS instead of Shared Key. */
  sasToken?: string;
  fetch?: typeof fetch;
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  requestTimeoutMs?: number;
  clock?: () => Date;
  random?: () => number;
  onRetry?: (info: { attempt: number; delayMs: number; status?: number }) => void;
}

export interface BlobMetadata {
  [key: string]: string;
}

export interface BlobItem {
  name: string;
  containerName: string;
  contentLength: number | undefined;
  contentType: string | undefined;
  etag: string | undefined;
  lastModified: Date | undefined;
  blobType: string | undefined;
  metadata: BlobMetadata;
}

export interface BlobProperties {
  name: string;
  contentLength: number | undefined;
  contentType: string | undefined;
  contentEncoding: string | undefined;
  contentMd5: string | undefined;
  etag: string | undefined;
  lastModified: Date | undefined;
  blobType: string | undefined;
  leaseStatus: string | undefined;
  metadata: BlobMetadata;
  tags?: BlobMetadata;
  requestId: string | undefined;
}

export interface UploadOptions {
  contentType?: string;
  contentEncoding?: string;
  contentLanguage?: string;
  contentDisposition?: string;
  cacheControl?: string;
  metadata?: BlobMetadata;
  tags?: BlobMetadata;
  tier?: "Hot" | "Cool" | "Cold" | "Archive";
  overwrite?: boolean;
  /** Bodies larger than this are uploaded as staged blocks. */
  blockSize?: number;
}

export interface UploadResult {
  etag: string | undefined;
  lastModified: Date | undefined;
  contentLength: number;
  blocks: number;
  requestId: string | undefined;
}

export interface DownloadOptions {
  rangeStart?: number;
  rangeEnd?: number;
  ifMatch?: string;
  ifNoneMatch?: string;
  ifModifiedSince?: Date;
  ifUnmodifiedSince?: Date;
}

export interface DownloadResult {
  body: Uint8Array;
  text: string;
  contentLength: number | undefined;
  contentType: string | undefined;
  etag: string | undefined;
  lastModified: Date | undefined;
  metadata: BlobMetadata;
  requestId: string | undefined;
}

export interface ListBlobsOptions {
  prefix?: string;
  maxPageSize?: number;
  includeMetadata?: boolean;
  includeTags?: boolean;
  marker?: string;
}

export interface ListBlobsPage {
  items: BlobItem[];
  marker: string | undefined;
}

export interface ContainerProperties {
  etag: string | undefined;
  lastModified: Date | undefined;
  metadata: BlobMetadata;
  requestId: string | undefined;
}

interface AzureRequest {
  method: string;
  containerName?: string;
  blobName?: string;
  query?: Record<string, string | undefined>;
  headers?: Record<string, string>;
  body?: Uint8Array;
  responseType?: "text" | "bytes" | "stream" | "none";
  operation?: string;
}

interface AzureResponse {
  status: number;
  headers: Headers;
  body: Uint8Array;
  text: string;
  stream?: ReadableStream<Uint8Array>;
  requestId: string | undefined;
  attempts: number;
}

export class BlobServiceClient {
  readonly endpoint: string;
  readonly accountName: string;
  private readonly options: BlobClientOptions;
  private readonly credential: StorageSharedKeyCredential | undefined;
  private readonly fetchImpl: typeof fetch;

  constructor(options: BlobClientOptions) {
    if (!options.accountName) throw new BlobValidationError("accountName is required");
    if (!options.accountKey && !options.sasToken) {
      throw new BlobValidationError("either accountKey or sasToken is required");
    }
    this.options = options;
    this.accountName = options.accountName;
    this.endpoint = (options.endpoint ?? `https://${options.accountName}.blob.core.windows.net`).replace(/\/+$/, "");
    this.credential = options.accountKey ? new StorageSharedKeyCredential(options.accountName, options.accountKey) : undefined;
    this.fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
  }

  /** Absolute URL for a blob, without credentials. */
  blobUrl(containerName: string, blobName?: string): string {
    return `${this.endpoint}/${containerName}${blobName ? `/${blobName.split("/").map(encodeURIComponent).join("/")}` : ""}`;
  }

  getContainerClient(containerName: string): ContainerClient {
    if (!containerName) throw new BlobValidationError("containerName is required");
    return new ContainerClient(this, containerName);
  }

  getBlobClient(containerName: string, blobName: string): BlockBlobClient {
    return this.getContainerClient(containerName).getBlobClient(blobName);
  }

  async listContainers(options: { prefix?: string; maxPageSize?: number; includeMetadata?: boolean } = {}): Promise<{
    containers: Array<{ name: string; metadata: BlobMetadata }>;
    marker: string | undefined;
  }> {
    const response = await this.send({
      method: "GET",
      query: {
        comp: "list",
        prefix: options.prefix,
        maxresults: options.maxPageSize?.toString(),
        include: options.includeMetadata ? "metadata" : undefined,
      },
      operation: "listContainers",
    });
    const root = parseXml(response.text);
    const containers = childrenOf(findChild(root, "Containers") ?? root, "Container").map((node) => ({
      name: childText(node, "Name") ?? "",
      metadata: parseMetadata(findChild(node, "Metadata")),
    }));
    return { containers, marker: emptyToUndefined(childText(root, "NextMarker")) };
  }

  /** @internal */
  async send(request: AzureRequest): Promise<AzureResponse> {
    const path = `/${[request.containerName, request.blobName].filter(Boolean).join("/")}`;
    const url = new URL(`${this.endpoint}${path === "/" ? "/" : path}`);
    for (const [key, value] of Object.entries(request.query ?? {})) {
      if (value !== undefined) url.searchParams.set(key, value);
    }
    if (this.options.sasToken) {
      const sas = this.options.sasToken.replace(/^\?/, "");
      for (const [key, value] of new URLSearchParams(sas)) url.searchParams.set(key, value);
    }

    const headers: Record<string, string> = {
      "x-ms-version": BLOB_API_VERSION,
      "x-ms-client-request-id": randomUUID(),
      ...(request.headers ?? {}),
    };
    if (request.body) headers["content-length"] = String(request.body.byteLength);
    if (!this.options.sasToken && this.credential) {
      const signed = this.credential.sign({
        method: request.method,
        headers,
        containerName: request.containerName,
        blobName: request.blobName,
        query: request.query,
      });
      Object.assign(headers, signed);
    }

    const maxAttempts = Math.max(1, this.options.maxAttempts ?? DEFAULT_RETRY_ATTEMPTS);
    const timeoutMs = this.options.requestTimeoutMs ?? 60_000;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      let response: Response;
      try {
        response = await this.fetchImpl(url.toString(), {
          method: request.method,
          headers,
          body: request.method === "GET" || request.method === "HEAD" ? undefined : (request.body as unknown as BodyInit),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        if (attempt >= maxAttempts) {
          throw new BlobStorageError({ message: `${request.operation ?? request.method} failed: ${(error as Error).message}`, retryable: true, cause: error });
        }
        await this.sleep(this.backoff(attempt));
        continue;
      }

      const requestId = response.headers.get("x-ms-request-id") ?? undefined;
      if (response.status >= 200 && response.status < 300) {
        if (request.responseType === "stream") {
          return { status: response.status, headers: response.headers, body: new Uint8Array(0), text: "", stream: response.body ?? undefined, requestId, attempts: attempt };
        }
        if (request.responseType === "none") {
          await response.body?.cancel();
          return { status: response.status, headers: response.headers, body: new Uint8Array(0), text: "", requestId, attempts: attempt };
        }
        const bytes = new Uint8Array(await response.arrayBuffer());
        return { status: response.status, headers: response.headers, body: bytes, text: new TextDecoder().decode(bytes), requestId, attempts: attempt };
      }

      const text = await response.text();
      const errorCode = response.headers.get("x-ms-error-code") ?? xmlErrorCode(text);
      const retryable = response.status === 408 || response.status === 429 || response.status === 500 || response.status === 502 || response.status === 503 || response.status === 504;
      if (retryable && attempt < maxAttempts) {
        await this.sleep(this.backoff(attempt, response.headers.get("retry-after")));
        continue;
      }
      throw new BlobStorageError({
        message: xmlErrorMessage(text) ?? `Azure Blob request failed with HTTP ${response.status}`,
        code: errorCode,
        status: response.status,
        requestId,
        retryable,
        details: text.slice(0, 2048),
      });
    }
    throw new BlobStorageError({ message: `${request.operation ?? request.method} exhausted ${maxAttempts} attempts`, retryable: true });
  }

  private backoff(attempt: number, retryAfter?: string | null): number {
    const base = this.options.baseDelayMs ?? DEFAULT_BASE_DELAY_MS;
    const max = this.options.maxDelayMs ?? 5_000;
    const random = this.options.random ?? Math.random;
    const cap = Math.min(max, base * 2 ** (attempt - 1));
    const jittered = Math.floor(random() * cap);
    const retryAfterMs = retryAfter ? Number(retryAfter) * 1000 : undefined;
    return retryAfterMs && Number.isFinite(retryAfterMs) ? Math.max(jittered, Math.min(retryAfterMs, max)) : jittered;
  }

  private async sleep(ms: number): Promise<void> {
    this.options.onRetry?.({ attempt: 0, delayMs: ms });
    if (ms > 0) await Bun.sleep(ms);
  }
}

export class ContainerClient {
  constructor(
    private readonly service: BlobServiceClient,
    readonly containerName: string,
  ) {}

  getBlobClient(blobName: string): BlockBlobClient {
    if (!blobName) throw new BlobValidationError("blobName is required");
    return new BlockBlobClient(this.service, this.containerName, blobName);
  }

  async create(options: { metadata?: BlobMetadata; publicAccess?: "blob" | "container" } = {}): Promise<{ requestId: string | undefined }> {
    const headers: Record<string, string> = {};
    if (options.publicAccess) headers["x-ms-blob-public-access"] = options.publicAccess;
    applyMetadata(headers, options.metadata);
    const response = await this.service.send({ method: "PUT", containerName: this.containerName, query: { restype: "container" }, headers, operation: "createContainer" });
    return { requestId: response.requestId };
  }

  async delete(options: { ifModifiedSince?: Date; leaseId?: string } = {}): Promise<void> {
    const headers: Record<string, string> = {};
    if (options.leaseId) headers["x-ms-lease-id"] = options.leaseId;
    if (options.ifModifiedSince) headers["if-modified-since"] = options.ifModifiedSince.toUTCString();
    await this.service.send({ method: "DELETE", containerName: this.containerName, query: { restype: "container" }, headers, operation: "deleteContainer", responseType: "none" });
  }

  async getProperties(): Promise<ContainerProperties> {
    const response = await this.service.send({ method: "HEAD", containerName: this.containerName, query: { restype: "container" }, operation: "getContainerProperties", responseType: "none" });
    return {
      etag: response.headers.get("etag") ?? undefined,
      lastModified: dateOrUndefined(response.headers.get("last-modified")),
      metadata: extractMetadata(response.headers),
      requestId: response.requestId,
    };
  }

  async exists(): Promise<boolean> {
    try {
      await this.getProperties();
      return true;
    } catch (error) {
      if (error instanceof BlobStorageError && (error.status === 404 || error.code === "ContainerNotFound")) return false;
      throw error;
    }
  }

  async setMetadata(metadata: BlobMetadata): Promise<{ etag: string | undefined }> {
    const headers: Record<string, string> = {};
    applyMetadata(headers, metadata);
    const response = await this.service.send({
      method: "PUT",
      containerName: this.containerName,
      query: { restype: "container", comp: "metadata" },
      headers,
      operation: "setContainerMetadata",
      responseType: "none",
    });
    return { etag: response.headers.get("etag") ?? undefined };
  }

  async listBlobs(options: ListBlobsOptions = {}): Promise<ListBlobsPage> {
    const include: string[] = [];
    if (options.includeMetadata) include.push("metadata");
    if (options.includeTags) include.push("tags");
    const response = await this.service.send({
      method: "GET",
      containerName: this.containerName,
      query: {
        restype: "container",
        comp: "list",
        prefix: options.prefix,
        marker: options.marker,
        maxresults: options.maxPageSize?.toString(),
        include: include.length > 0 ? include.join(",") : undefined,
      },
      operation: "listBlobs",
    });
    const root = parseXml(response.text);
    const blobs = findChild(root, "Blobs");
    const items = (blobs ? childrenOf(blobs, "Blob") : []).map((node) => {
      const properties = findChild(node, "Properties");
      return {
        name: childText(node, "Name") ?? "",
        containerName: this.containerName,
        contentLength: numberOrUndefined(properties ? childText(properties, "Content-Length") : undefined),
        contentType: properties ? childText(properties, "Content-Type") : undefined,
        etag: properties ? childText(properties, "Etag") ?? childText(properties, "ETag") : undefined,
        lastModified: dateOrUndefined(properties ? childText(properties, "Last-Modified") : undefined),
        blobType: properties ? childText(properties, "BlobType") : undefined,
        metadata: parseMetadata(findChild(node, "Metadata")),
      };
    });
    return { items, marker: emptyToUndefined(childText(root, "NextMarker")) };
  }

  /** Iterates every blob page under an optional prefix. */
  async *iterateBlobs(options: Omit<ListBlobsOptions, "marker"> = {}): AsyncGenerator<ListBlobsPage> {
    let marker: string | undefined;
    do {
      const page = await this.listBlobs({ ...options, marker });
      yield page;
      marker = page.marker;
    } while (marker);
  }

  async listAllBlobs(options: Omit<ListBlobsOptions, "marker"> = {}): Promise<BlobItem[]> {
    const items: BlobItem[] = [];
    for await (const page of this.iterateBlobs(options)) items.push(...page.items);
    return items;
  }

  async uploadBlob(blobName: string, data: string | Uint8Array | ArrayBuffer, options: UploadOptions = {}): Promise<UploadResult> {
    return this.getBlobClient(blobName).upload(data, options);
  }

  async deleteBlob(blobName: string, options: { deleteSnapshots?: "include" | "only" } = {}): Promise<void> {
    await this.getBlobClient(blobName).delete(options);
  }
}

export class BlockBlobClient {
  constructor(
    private readonly service: BlobServiceClient,
    readonly containerName: string,
    readonly blobName: string,
  ) {}

  async upload(data: string | Uint8Array | ArrayBuffer, options: UploadOptions = {}): Promise<UploadResult> {
    const bytes = toBytes(data);
    const blockSize = options.blockSize ?? BLOCK_SIZE;
    if (bytes.byteLength > blockSize) return this.uploadBlocks(bytes, { ...options, blockSize });

    const headers = uploadHeaders(options);
    const response = await this.service.send({
      method: "PUT",
      containerName: this.containerName,
      blobName: this.blobName,
      headers: { ...headers, "x-ms-blob-type": "BlockBlob", "if-none-match": options.overwrite === false ? "*" : "" },
      body: bytes,
      operation: "uploadBlob",
      responseType: "none",
    });
    return {
      etag: response.headers.get("etag") ?? undefined,
      lastModified: dateOrUndefined(response.headers.get("last-modified")),
      contentLength: bytes.byteLength,
      blocks: 1,
      requestId: response.requestId,
    };
  }

  private async uploadBlocks(bytes: Uint8Array, options: UploadOptions & { blockSize: number }): Promise<UploadResult> {
    const blockIds: string[] = [];
    const total = Math.ceil(bytes.byteLength / options.blockSize);
    for (let index = 0; index < total; index++) {
      const start = index * options.blockSize;
      const chunk = bytes.subarray(start, Math.min(start + options.blockSize, bytes.byteLength));
      const blockId = Buffer.from(`block-${String(index).padStart(8, "0")}`).toString("base64");
      await this.service.send({
        method: "PUT",
        containerName: this.containerName,
        blobName: this.blobName,
        query: { comp: "block", blockid: blockId },
        headers: { "content-length": String(chunk.byteLength) },
        body: chunk,
        operation: "putBlock",
        responseType: "none",
      });
      blockIds.push(blockId);
    }

    const body = new TextEncoder().encode(
      `<BlockList>${blockIds.map((id) => `<Latest>${id}</Latest>`).join("")}</BlockList>`,
    );
    const response = await this.service.send({
      method: "PUT",
      containerName: this.containerName,
      blobName: this.blobName,
      query: { comp: "blocklist" },
      headers: { ...uploadHeaders(options), "content-type": "application/xml" },
      body,
      operation: "putBlockList",
      responseType: "none",
    });
    return {
      etag: response.headers.get("etag") ?? undefined,
      lastModified: dateOrUndefined(response.headers.get("last-modified")),
      contentLength: bytes.byteLength,
      blocks: total,
      requestId: response.requestId,
    };
  }

  async download(options: DownloadOptions = {}): Promise<DownloadResult> {
    const headers: Record<string, string> = {};
    if (options.rangeStart !== undefined) {
      headers["x-ms-range"] = `bytes=${options.rangeStart}-${options.rangeEnd ?? ""}`;
    }
    if (options.ifMatch) headers["if-match"] = options.ifMatch;
    if (options.ifNoneMatch) headers["if-none-match"] = options.ifNoneMatch;
    if (options.ifModifiedSince) headers["if-modified-since"] = options.ifModifiedSince.toUTCString();
    if (options.ifUnmodifiedSince) headers["if-unmodified-since"] = options.ifUnmodifiedSince.toUTCString();

    const response = await this.service.send({ method: "GET", containerName: this.containerName, blobName: this.blobName, headers, operation: "downloadBlob" });
    return {
      body: response.body,
      text: response.text,
      contentLength: numberOrUndefined(response.headers.get("content-length")),
      contentType: response.headers.get("content-type") ?? undefined,
      etag: response.headers.get("etag") ?? undefined,
      lastModified: dateOrUndefined(response.headers.get("last-modified")),
      metadata: extractMetadata(response.headers),
      requestId: response.requestId,
    };
  }

  /** Streams the blob body without buffering it. */
  async downloadStream(options: DownloadOptions = {}): Promise<{ stream: ReadableStream<Uint8Array>; contentLength: number | undefined; contentType: string | undefined }> {
    const headers: Record<string, string> = {};
    if (options.rangeStart !== undefined) headers["x-ms-range"] = `bytes=${options.rangeStart}-${options.rangeEnd ?? ""}`;
    const response = await this.service.send({
      method: "GET",
      containerName: this.containerName,
      blobName: this.blobName,
      headers,
      operation: "downloadBlob",
      responseType: "stream",
    });
    if (!response.stream) throw new BlobStorageError({ message: "Azure Blob returned no body stream", status: response.status });
    return {
      stream: response.stream,
      contentLength: numberOrUndefined(response.headers.get("content-length")),
      contentType: response.headers.get("content-type") ?? undefined,
    };
  }

  async getProperties(): Promise<BlobProperties> {
    const response = await this.service.send({
      method: "HEAD",
      containerName: this.containerName,
      blobName: this.blobName,
      operation: "getBlobProperties",
      responseType: "none",
    });
    return {
      name: this.blobName,
      contentLength: numberOrUndefined(response.headers.get("content-length")),
      contentType: response.headers.get("content-type") ?? undefined,
      contentEncoding: response.headers.get("content-encoding") ?? undefined,
      contentMd5: response.headers.get("content-md5") ?? undefined,
      etag: response.headers.get("etag") ?? undefined,
      lastModified: dateOrUndefined(response.headers.get("last-modified")),
      blobType: response.headers.get("x-ms-blob-type") ?? undefined,
      leaseStatus: response.headers.get("x-ms-lease-status") ?? undefined,
      metadata: extractMetadata(response.headers),
      requestId: response.requestId,
    };
  }

  async exists(): Promise<boolean> {
    try {
      await this.getProperties();
      return true;
    } catch (error) {
      if (error instanceof BlobStorageError && (error.status === 404 || error.code === "BlobNotFound")) return false;
      throw error;
    }
  }

  async delete(options: { deleteSnapshots?: "include" | "only" } = {}): Promise<void> {
    const headers: Record<string, string> = {};
    if (options.deleteSnapshots) headers["x-ms-delete-snapshots"] = options.deleteSnapshots;
    await this.service.send({
      method: "DELETE",
      containerName: this.containerName,
      blobName: this.blobName,
      headers,
      operation: "deleteBlob",
      responseType: "none",
    });
  }

  async setMetadata(metadata: BlobMetadata): Promise<{ etag: string | undefined }> {
    const headers: Record<string, string> = {};
    applyMetadata(headers, metadata);
    const response = await this.service.send({
      method: "PUT",
      containerName: this.containerName,
      blobName: this.blobName,
      query: { comp: "metadata" },
      headers,
      operation: "setBlobMetadata",
      responseType: "none",
    });
    return { etag: response.headers.get("etag") ?? undefined };
  }

  async setHttpHeaders(options: { contentType?: string; cacheControl?: string; contentDisposition?: string }): Promise<{ etag: string | undefined }> {
    const headers: Record<string, string> = {};
    if (options.contentType) headers["x-ms-blob-content-type"] = options.contentType;
    if (options.cacheControl) headers["x-ms-blob-cache-control"] = options.cacheControl;
    if (options.contentDisposition) headers["x-ms-blob-content-disposition"] = options.contentDisposition;
    const response = await this.service.send({
      method: "PUT",
      containerName: this.containerName,
      blobName: this.blobName,
      query: { comp: "properties" },
      headers,
      operation: "setBlobProperties",
      responseType: "none",
    });
    return { etag: response.headers.get("etag") ?? undefined };
  }

  /** Server-side copy from another blob URL (SAS or public). */
  async copyFromUrl(sourceUrl: string): Promise<{ etag: string | undefined; copyId: string | undefined }> {
    const response = await this.service.send({
      method: "PUT",
      containerName: this.containerName,
      blobName: this.blobName,
      headers: { "x-ms-copy-source": sourceUrl, "x-ms-requires-sync": "true" },
      operation: "copyBlob",
      responseType: "none",
    });
    return { etag: response.headers.get("etag") ?? undefined, copyId: response.headers.get("x-ms-copy-id") ?? undefined };
  }

  async setTags(tags: BlobMetadata): Promise<void> {
    const body = new TextEncoder().encode(
      `<?xml version="1.0" encoding="utf-8"?><Tags><TagSet>${Object.entries(tags)
        .map(([key, value]) => `<Tag><Key>${escapeXmlText(key)}</Key><Value>${escapeXmlText(value)}</Value></Tag>`)
        .join("")}</TagSet></Tags>`,
    );
    await this.service.send({
      method: "PUT",
      containerName: this.containerName,
      blobName: this.blobName,
      query: { comp: "tags" },
      headers: { "content-type": "application/xml" },
      body,
      operation: "setBlobTags",
      responseType: "none",
    });
  }

  async getTags(): Promise<BlobMetadata> {
    const response = await this.service.send({
      method: "GET",
      containerName: this.containerName,
      blobName: this.blobName,
      query: { comp: "tags" },
      operation: "getBlobTags",
    });
    const root = parseXml(response.text);
    const tagSet = findChild(root, "TagSet");
    const tags: BlobMetadata = {};
    for (const tag of tagSet ? childrenOf(tagSet, "Tag") : []) {
      const key = childText(tag, "Key");
      if (key) tags[key] = childText(tag, "Value") ?? "";
    }
    return tags;
  }

  /** Full URL with a service SAS appended (requires the account key). */
  generateSasUrl(options: BlobSasOptions & { accountKey?: string }): string {
    const sas = generateBlobSasUrl({
      ...options,
      accountName: this.service.accountName,
      containerName: this.containerName,
      blobName: this.blobName,
    });
    return `${this.service.blobUrl(this.containerName, this.blobName)}?${sas}`;
  }
}

export interface BlobSasOptions {
  permissions: string;
  expiresOn: Date;
  startsOn?: Date;
  accountName?: string;
  containerName?: string;
  blobName?: string;
  accountKey?: string;
  ipRange?: string;
  protocol?: "https" | "https,http";
  cacheControl?: string;
  contentDisposition?: string;
  contentEncoding?: string;
  contentLanguage?: string;
  contentType?: string;
  snapshotTime?: string;
  version?: string;
}

export interface AccountSasOptions {
  accountName: string;
  accountKey: string;
  services: string;
  resourceTypes: string;
  permissions: string;
  expiresOn: Date;
  startsOn?: Date;
  ipRange?: string;
  protocol?: "https" | "https,http";
  version?: string;
}

function formatSasDate(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function generateAccountSas(options: AccountSasOptions): string {
  const version = options.version ?? BLOB_API_VERSION;
  const stringToSign = [
    options.accountName,
    options.permissions,
    options.services,
    options.resourceTypes,
    options.startsOn ? formatSasDate(options.startsOn) : "",
    formatSasDate(options.expiresOn),
    options.ipRange ?? "",
    options.protocol ?? "",
    version,
    "",
  ].join("\n");
  const signature = createHmac("sha256", Buffer.from(options.accountKey, "base64")).update(stringToSign).digest("base64");
  const params = new URLSearchParams({
    sv: version,
    ss: options.services,
    srt: options.resourceTypes,
    sp: options.permissions,
    se: formatSasDate(options.expiresOn),
    spr: options.protocol ?? "",
    sig: signature,
  });
  if (options.startsOn) params.set("st", formatSasDate(options.startsOn));
  if (options.ipRange) params.set("sip", options.ipRange);
  return params.toString();
}

export function generateBlobSasUrl(options: BlobSasOptions & { accountKey?: string }): string {
  const accountName = options.accountName;
  if (!accountName) throw new BlobValidationError("accountName is required for SAS generation");
  if (!options.accountKey) throw new BlobValidationError("accountKey is required for SAS generation");
  const version = options.version ?? BLOB_API_VERSION;
  const canonicalizedResource = `/blob/${accountName}/${options.containerName}${options.blobName ? `/${options.blobName}` : ""}`;
  const stringToSign = [
    options.permissions,
    options.startsOn ? formatSasDate(options.startsOn) : "",
    formatSasDate(options.expiresOn),
    canonicalizedResource,
    "",
    options.ipRange ?? "",
    options.protocol ?? "",
    version,
    options.blobName ? "b" : "c",
    options.snapshotTime ?? "",
    "",
    options.cacheControl ?? "",
    options.contentDisposition ?? "",
    options.contentEncoding ?? "",
    options.contentLanguage ?? "",
    options.contentType ?? "",
  ].join("\n");
  const signature = createHmac("sha256", Buffer.from(options.accountKey, "base64")).update(stringToSign).digest("base64");
  const params = new URLSearchParams({
    sv: version,
    sr: options.blobName ? "b" : "c",
    sp: options.permissions,
    se: formatSasDate(options.expiresOn),
    sig: signature,
  });
  if (options.startsOn) params.set("st", formatSasDate(options.startsOn));
  if (options.ipRange) params.set("sip", options.ipRange);
  if (options.protocol) params.set("spr", options.protocol);
  if (options.cacheControl) params.set("rscc", options.cacheControl);
  if (options.contentDisposition) params.set("rscd", options.contentDisposition);
  if (options.contentEncoding) params.set("rsce", options.contentEncoding);
  if (options.contentLanguage) params.set("rscl", options.contentLanguage);
  if (options.contentType) params.set("rsct", options.contentType);
  return params.toString();
}

export function generateContainerSas(options: Omit<BlobSasOptions, "blobName">): string {
  return generateBlobSasUrl(options);
}

function lowerCaseHeaders(headers: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) out[name.toLowerCase()] = value;
  return out;
}

function hasHeader(headers: Record<string, string>, name: string): boolean {
  return Object.keys(headers).some((key) => key.toLowerCase() === name);
}

function uploadHeaders(options: UploadOptions): Record<string, string> {
  const headers: Record<string, string> = {};
  if (options.contentType) headers["x-ms-blob-content-type"] = options.contentType;
  if (options.contentEncoding) headers["x-ms-blob-content-encoding"] = options.contentEncoding;
  if (options.contentLanguage) headers["x-ms-blob-content-language"] = options.contentLanguage;
  if (options.contentDisposition) headers["x-ms-blob-content-disposition"] = options.contentDisposition;
  if (options.cacheControl) headers["x-ms-blob-cache-control"] = options.cacheControl;
  if (options.tier) headers["x-ms-access-tier"] = options.tier;
  if (options.tags) headers["x-ms-tags"] = new URLSearchParams(options.tags).toString();
  applyMetadata(headers, options.metadata);
  return headers;
}

function applyMetadata(headers: Record<string, string>, metadata: BlobMetadata | undefined): void {
  if (!metadata) return;
  for (const [key, value] of Object.entries(metadata)) headers[`x-ms-meta-${key}`] = value;
}

function extractMetadata(headers: Headers): BlobMetadata {
  const metadata: BlobMetadata = {};
  headers.forEach((value, key) => {
    if (key.toLowerCase().startsWith("x-ms-meta-")) metadata[key.slice("x-ms-meta-".length)] = value;
  });
  return metadata;
}

function parseMetadata(node: ReturnType<typeof findChild>): BlobMetadata {
  const metadata: BlobMetadata = {};
  if (!node) return metadata;
  for (const child of node.children) metadata[child.name] = child.text;
  return metadata;
}

function toBytes(data: string | Uint8Array | ArrayBuffer): Uint8Array {
  if (typeof data === "string") return new TextEncoder().encode(data);
  if (data instanceof Uint8Array) return data;
  return new Uint8Array(data);
}

function numberOrUndefined(value: string | null | undefined): number | undefined {
  if (value === undefined || value === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function dateOrUndefined(value: string | null | undefined): Date | undefined {
  if (!value) return undefined;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

function emptyToUndefined(value: string | undefined): string | undefined {
  return value === undefined || value === "" ? undefined : value;
}

function escapeXmlText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function xmlErrorCode(text: string): string | undefined {
  const match = /<Code>(.*?)<\/Code>/.exec(text);
  return match?.[1];
}

function xmlErrorMessage(text: string): string | undefined {
  const match = /<Message>(.*?)<\/Message>/.exec(text);
  return match?.[1]?.replace(/\n/g, " ").trim();
}

// -------------------------------------------------------------------- XML

interface XmlNode {
  name: string;
  text: string;
  children: XmlNode[];
}

/** Minimal XML reader for Azure listing/error documents. */
function parseXml(input: string): XmlNode {
  const root: XmlNode = { name: "#document", text: "", children: [] };
  const stack: XmlNode[] = [root];
  const tokens = /<(\/?)([A-Za-z0-9_:.-]+)((?:\s+[A-Za-z0-9_:.-]+="[^"]*")*)\s*(\/?)>|([^<]+)/g;
  for (const match of input.matchAll(tokens)) {
    const [raw, closing, name, , selfClosing, text] = match;
    if (text !== undefined) {
      if (text.trim()) stack[stack.length - 1]!.text += decodeEntities(text);
      continue;
    }
    if (closing) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    if (!name || raw.startsWith("<?") || raw.startsWith("<!")) continue;
    const node: XmlNode = { name, text: "", children: [] };
    stack[stack.length - 1]!.children.push(node);
    if (!selfClosing) stack.push(node);
  }
  return root.children[0] ?? root;
}

function decodeEntities(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function findChild(node: XmlNode | undefined, name: string): XmlNode | undefined {
  return node?.children.find((child) => child.name === name);
}

function childrenOf(node: XmlNode | undefined, name: string): XmlNode[] {
  return node ? node.children.filter((child) => child.name === name) : [];
}

function childText(node: XmlNode | undefined, name: string): string | undefined {
  const child = findChild(node, name);
  return child ? child.text.trim() : undefined;
}
