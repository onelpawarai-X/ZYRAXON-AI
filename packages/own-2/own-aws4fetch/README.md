# @zyraxon-ai/own-aws4fetch

Replaces `aws4fetch`. AWS Signature V4 signer and signed-fetch client with presigning, S3 helpers,
retries and clock-skew correction.

## Features

- `AwsV4Signer` — canonical request, signed headers, payload hashing, session tokens, presigned URLs.
- `AwsClient` — signed `fetch` with retries on 5xx/429, `x-amz-date` skew correction and metrics.
- `S3Client` — `put`, `get`, `head`, `delete`, `list` (XML parsing) with checksum and content-type support.
- Helpers — `uriEncode`, `canonicalQuery`, `sha256Hex`, `hmac`, `timingSafeEquals`, `parseQuery`.

## Usage

```ts
import { AwsClient } from "@zyraxon-ai/own-aws4fetch"

const aws = new AwsClient({
  accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
  secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
  region: "eu-west-1",
  service: "s3",
})

const response = await aws.fetch("https://bucket.s3.eu-west-1.amazonaws.com/key.txt", { method: "PUT", body: "hello" })
const signedUrl = await aws.sign("https://bucket.s3.eu-west-1.amazonaws.com/key.txt", { expiresIn: 900 })
```

## API

| Export | Purpose |
|---|---|
| `AwsV4Signer`, `AwsCredentials`, `SignedRequest` | Signing |
| `AwsClient`, `AwsClientOptions`, `AwsClientMetrics` | Signed fetch |
| `S3Client`, `createS3Client`, `parseListObjectsXml` | S3 helpers |
| `sha256Hex`, `hmac`, `uriEncode`, `canonicalQuery`, `timingSafeEquals` | Crypto/canonicalisation |
| `Aws4FetchError`, `Aws4FetchErrorCode` | Errors |

## Testing

```bash
bun test                                                    # Bun
node --import ../../../scripts/node-test/loader.mjs \
  --experimental-transform-types --test --test-force-exit "test/**/*.test.ts"   # Node
```

Signatures are checked against the AWS SigV4 test vectors and against real local HTTP servers.
