# @zyraxon-ai/own-azure-blob

Replaces [`@azure/storage-blob`](https://www.npmjs.com/package/@azure/storage-blob) · zero runtime dependencies · 15 Bun tests

Azure Blob Storage client with Shared Key signing, account/service SAS, block-blob uploads, ranged streaming downloads, listing, metadata/tags and server-side copy.

## Why this exists

`@azure/storage-blob` is part of the own-stack migration: every runtime dependency must be replaceable by code we control. This package implements the protocol directly (SigV4/Shared Key signing, REST/GraphQL semantics, DNS wire format, config parsing) instead of wrapping the upstream SDK.

## Features

- Shared Key `Authorization` header built from the canonicalised `stringToSign` (all documented headers, query params and ranges)
- SAS generation for accounts and services (read/write/create/list/add/delete/update) with IP/HTTPS/protocol constraints
- `upload` with automatic block splitting, `download` with byte ranges and `ReadableStream` bodies, `listBlobsFlat` pagination
- Metadata, tags, `setTier`, `copyFromURL` with poll-able copy status, `deleteIfExists`
- Typed `BlobError` with `errorCode`, request id and retry guidance

## Usage

```ts
import { BlobServiceClient } from "@zyraxon-ai/own-azure-blob";

const service = BlobServiceClient.fromConnectionString(process.env.AZURE_STORAGE_CONNECTION_STRING!);
const container = service.getContainerClient("uploads");

await container.getBlockBlobClient("report.json").upload('{"ok":true}', { contentType: "application/json" });
const download = await container.getBlobClient("report.json").download(0, 16);

for await (const blob of container.listBlobsFlat({ prefix: "reports/" })) {
  console.log(blob.name, blob.properties.contentLength);
}
```

## API surface

- `BlobServiceClient` — `fromConnectionString`, `getContainerClient`, `getAccountSasUrl`, `getServiceSasUrl`
- `ContainerClient` — `createIfNotExists`, `listBlobsFlat`, `getBlobClient`, `getBlockBlobClient`
- `BlobClient` / `BlockBlobClient` — `upload`, `download`, `getProperties`, `setMetadata`, `setTags`, `copyFromURL`, `deleteIfExists`
- `BlobError`, `generateAccountSas`, `generateServiceSas`, `signSharedKey`

## Testing

```bash
bun test        # 15 tests
bun run typecheck
```

Tests exercise real code paths against in-process servers (no mocking of our own modules).

## Notes and gaps

Append blobs, page blobs and Data Lake Gen2 (`dfs`) endpoints are not implemented.
