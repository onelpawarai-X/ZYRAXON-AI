# @zyraxon-ai/own-firehose

Replaces [`@aws-sdk/client-firehose`](https://www.npmjs.com/package/@aws-sdk/client-firehose) · zero runtime dependencies · 17 Bun tests

Firehose delivery-stream client with single and batched puts, partial-failure retries and lifecycle management.

## Why this exists

`@aws-sdk/client-firehose` is part of the own-stack migration: every runtime dependency must be replaceable by code we control. This package implements the protocol directly (SigV4/Shared Key signing, REST/GraphQL semantics, DNS wire format, config parsing) instead of wrapping the upstream SDK.

## Features

- `putRecord`/`putRecordBatch` with per-record failure extraction and retry of only the failed records
- `RecordBatcher` that flushes on size, count or timer and reports partial failures
- Stream lifecycle: `createDeliveryStream`, `describeDeliveryStream`, `listDeliveryStreams`, `deleteDeliveryStream`
- Encryption toggles (`startDeliveryStreamEncryption`/`stop…`) and `updateDestination` for S3 destinations
- Typed `FirehoseError` with AWS error code mapping plus jittered retries on throttling

## Usage

```ts
import { FirehoseClient, RecordBatcher } from "@zyraxon-ai/own-firehose";

const firehose = new FirehoseClient({ region: "eu-west-1" });
const batcher = new RecordBatcher({
  flushIntervalMs: 1_000,
  maxRecords: 500,
  sink: (records) => firehose.putRecordBatch({ deliveryStreamName: "events", records }),
});

batcher.add({ data: JSON.stringify({ type: "signup" }) });
await batcher.flush();
```

## API surface

- `FirehoseClient` — `putRecord`, `putRecordBatch`, `createDeliveryStream`, `describeDeliveryStream`, `listDeliveryStreams`, `deleteDeliveryStream`
- `startDeliveryStreamEncryption`, `stopDeliveryStreamEncryption`, `updateDestination`
- `RecordBatcher`, `FirehoseError`

## Testing

```bash
bun test        # 17 tests
bun run typecheck
```

Tests exercise real code paths against in-process servers (no mocking of our own modules).

## Notes and gaps

Only S3 destinations are modelled; Splunk/Redshift/OpenSearch destination shapes are accepted as passthrough objects.
