// Copyright (c) 2026 onelpawarai. All rights reserved.

import { AwsClient, type AwsClientOptions } from "./client.ts"
import { Aws4FetchError } from "./errors.ts"

export interface S3ClientOptions extends AwsClientOptions {
  bucket: string
  /** Custom endpoint for S3-compatible stores (MinIO, R2, ...). */
  endpoint?: string
  /** Use path-style addressing (`endpoint/bucket/key`) instead of virtual hosts. */
  forcePathStyle?: boolean
}

export interface S3Object {
  key: string
  size: number
  etag?: string
  lastModified?: string
  storageClass?: string
}

export interface S3ListResult {
  objects: S3Object[]
  prefixes: string[]
  isTruncated: boolean
  nextContinuationToken?: string
}

export class S3Client {
  readonly bucket: string
  readonly client: AwsClient
  private readonly baseUrl: string
  private readonly forcePathStyle: boolean

  constructor(options: S3ClientOptions) {
    this.bucket = options.bucket
    this.forcePathStyle = options.forcePathStyle ?? Boolean(options.endpoint)
    this.client = new AwsClient({ ...options, service: options.service ?? "s3" })
    const endpoint = options.endpoint ?? `https://s3.${this.client.region}.amazonaws.com`
    this.baseUrl = endpoint.replace(/\/$/, "")
  }

  private objectUrl(key = "", query: Record<string, string> = {}): string {
    const encodedKey = key
      .split("/")
      .map((segment) => encodeURIComponent(segment).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`))
      .join("/")
    const url = this.forcePathStyle
      ? new URL(`${this.baseUrl}/${this.bucket}${encodedKey ? `/${encodedKey}` : ""}`)
      : new URL(`${this.baseUrl.replace("://", `://${this.bucket}.`)}${encodedKey ? `/${encodedKey}` : ""}`)
    for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value)
    return url.toString()
  }

  async putObject(
    key: string,
    body: Uint8Array | string,
    options: { contentType?: string; metadata?: Record<string, string>; signal?: AbortSignal } = {},
  ): Promise<{ etag?: string; versionId?: string }> {
    const headers: Record<string, string> = {}
    if (options.contentType) headers["content-type"] = options.contentType
    for (const [name, value] of Object.entries(options.metadata ?? {})) headers[`x-amz-meta-${name}`] = value
    const response = await this.client.fetchOk(this.objectUrl(key), {
      method: "PUT",
      body: body as unknown as BodyInit,
      headers,
      signal: options.signal,
    })
    return {
      etag: response.headers.get("etag") ?? undefined,
      versionId: response.headers.get("x-amz-version-id") ?? undefined,
    }
  }

  async getObject(key: string, options: { signal?: AbortSignal } = {}): Promise<{ body: Uint8Array; contentType?: string; etag?: string }> {
    const response = await this.client.fetchOk(this.objectUrl(key), { method: "GET", signal: options.signal })
    return {
      body: new Uint8Array(await response.arrayBuffer()),
      contentType: response.headers.get("content-type") ?? undefined,
      etag: response.headers.get("etag") ?? undefined,
    }
  }

  async headObject(key: string): Promise<{ size: number; etag?: string; contentType?: string; metadata: Record<string, string> }> {
    const response = await this.client.fetchOk(this.objectUrl(key), { method: "HEAD" })
    const metadata: Record<string, string> = {}
    response.headers.forEach((value, name) => {
      if (name.startsWith("x-amz-meta-")) metadata[name.slice("x-amz-meta-".length)] = value
    })
    return {
      size: Number(response.headers.get("content-length") ?? 0),
      etag: response.headers.get("etag") ?? undefined,
      contentType: response.headers.get("content-type") ?? undefined,
      metadata,
    }
  }

  async deleteObject(key: string): Promise<void> {
    await this.client.fetchOk(this.objectUrl(key), { method: "DELETE" })
  }

  async copyObject(sourceKey: string, destinationKey: string): Promise<{ etag?: string }> {
    const response = await this.client.fetchOk(this.objectUrl(destinationKey), {
      method: "PUT",
      headers: { "x-amz-copy-source": `/${this.bucket}/${encodeURIComponent(sourceKey)}` },
    })
    const body = await response.text()
    return { etag: /<ETag>([^<]+)<\/ETag>/.exec(body)?.[1] }
  }

  async listObjectsV2(options: { prefix?: string; delimiter?: string; maxKeys?: number; continuationToken?: string } = {}): Promise<S3ListResult> {
    const query: Record<string, string> = { "list-type": "2" }
    if (options.prefix) query.prefix = options.prefix
    if (options.delimiter) query.delimiter = options.delimiter
    if (options.maxKeys) query["max-keys"] = String(options.maxKeys)
    if (options.continuationToken) query["continuation-token"] = options.continuationToken
    const response = await this.client.fetchOk(this.objectUrl("", query), { method: "GET" })
    return parseListObjectsXml(await response.text())
  }

  /** Presigned GET URL usable directly by a browser. */
  async presignGet(key: string, expiresIn = 3600): Promise<string> {
    return this.client.presign(this.objectUrl(key), { method: "GET", expiresIn })
  }

  async presignPut(key: string, expiresIn = 3600): Promise<string> {
    return this.client.presign(this.objectUrl(key), { method: "PUT", expiresIn })
  }
}

function tagValues(xml: string, tag: string): string[] {
  const values: string[] = []
  const pattern = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "g")
  for (const match of xml.matchAll(pattern)) values.push(match[1]!.trim())
  return values
}

/** Minimal S3 ListObjectsV2 XML reader (avoids a full XML dependency). */
export function parseListObjectsXml(xml: string): S3ListResult {
  if (!xml.includes("<ListBucketResult")) throw new Aws4FetchError("HTTP_ERROR", "unexpected S3 list response", { detail: { xml: xml.slice(0, 256) } })
  const contentsBlocks = [...xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)].map((match) => match[1]!)
  const objects = contentsBlocks.map((block) => ({
    key: tagValues(block, "Key")[0] ?? "",
    size: Number(tagValues(block, "Size")[0] ?? 0),
    etag: tagValues(block, "ETag")[0]?.replace(/&quot;/g, '"'),
    lastModified: tagValues(block, "LastModified")[0],
    storageClass: tagValues(block, "StorageClass")[0],
  }))
  const commonPrefixesBlocks = [...xml.matchAll(/<CommonPrefixes>([\s\S]*?)<\/CommonPrefixes>/g)].map(
    (match) => tagValues(match[1]!, "Prefix")[0] ?? "",
  )
  return {
    objects,
    prefixes: commonPrefixesBlocks.filter(Boolean),
    isTruncated: tagValues(xml, "IsTruncated")[0] === "true",
    nextContinuationToken: tagValues(xml, "NextContinuationToken")[0],
  }
}

export function createS3Client(options: S3ClientOptions): S3Client {
  return new S3Client(options)
}
