# @zyraxon-ai/own-s3

Replaces [`@aws-sdk/client-s3`](https://www.npmjs.com/package/@aws-sdk/client-s3) · zero runtime dependencies · 28 Bun tests

S3 client covering object CRUD, ranged and streaming reads, paginated listing, multipart uploads with resumable parts, presigned URLs, tagging and conditional requests.

## Why this exists

`@aws-sdk/client-s3` is part of the own-stack migration: every runtime dependency must be replaceable by code we control. This package implements the protocol directly (SigV4/Shared Key signing, REST/GraphQL semantics, DNS wire format, config parsing) instead of wrapping the upstream SDK.

## Features

- SigV4 signing with path-style or virtual-host addressing, session tokens and configurable clocks
- Multipart uploads: `createMultipartUpload`/`uploadPart`/`complete`, concurrency-limited `upload()` with progress callbacks and abort handling
- `listObjectsV2` async paginator, `headObject` metadata, `getObject` byte ranges, `selectObjectContent`-free streaming bodies
- Presigned GET/PUT URLs with expiry and response-header overrides; `copyObject` and server-side encryption headers
- Typed `S3Error` with code/status/request-id, retries for 5xx/`SlowDown`/`RequestTimeout`, and opt-in metrics

## Usage

```ts
import { S3Client } from "@zyraxon-ai/own-s3";

const s3 = new S3Client({ region: "eu-west-1" });

await s3.putObject({ bucket: "logs", key: "a/b.json", body: "{}", contentType: "application/json" });
const object = await s3.getObject({ bucket: "logs", key: "a/b.json" });

for await (const page of s3.paginateListObjectsV2({ bucket: "logs", prefix: "a/" })) {
  console.log(page.contents?.map((entry) => entry.key));
}

const url = await s3.presignGetObject({ bucket: "logs", key: "a/b.json", expiresIn: 900 });
```

## API surface

- `S3Client` — `putObject`, `getObject`, `headObject`, `deleteObject`, `deleteObjects`, `copyObject`, `listObjectsV2`, `paginateListObjectsV2`
- Multipart: `createMultipartUpload`, `uploadPart`, `completeMultipartUpload`, `abortMultipartUpload`, `MultipartUploader.upload`
- `presignGetObject`, `presignPutObject`, `getBucketLocation`, `putBucketTagging`, `getObjectTagging`
- `S3Error`, `isRetryableS3Error`, `Metrics`

## Testing

```bash
bun test        # 28 tests
bun run typecheck
```

Tests exercise real code paths against in-process servers (no mocking of our own modules).

## Notes and gaps

`selectObjectContent` and event notifications are not implemented; tests run against an in-process fake S3 endpoint (no network).
