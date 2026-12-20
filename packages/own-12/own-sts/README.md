# @zyraxon-ai/own-sts

Replaces [`@aws-sdk/client-sts`](https://www.npmjs.com/package/@aws-sdk/client-sts) · zero runtime dependencies · 92 Bun tests

AWS Security Token Service client: SigV4-signed `AssumeRole`, `AssumeRoleWithWebIdentity`, `GetCallerIdentity`, session credentials and the full credential-provider chain.

## Why this exists

`@aws-sdk/client-sts` is part of the own-stack migration: every runtime dependency must be replaceable by code we control. This package implements the protocol directly (SigV4/Shared Key signing, REST/GraphQL semantics, DNS wire format, config parsing) instead of wrapping the upstream SDK.

## Features

- SigV4 signer with canonical request/query-string handling, `UNSIGNED-PAYLOAD` support and clock-skew correction
- Credential chain: static, environment, shared config/credentials files, ECS/EC2 IMDSv2, web identity (EKS IRSA) and role assumption with caching + single-flight refresh
- XML request/response codec for the STS query protocol, typed errors mapped from `ErrorResponse` envelopes
- Structured metrics (latency, retries, throttles) and jittered exponential backoff

## Usage

```ts
import { StsClient, fromEnvironment, chainProviders } from "@zyraxon-ai/own-sts";

const sts = new StsClient({ region: "eu-west-1" });
const caller = await sts.getCallerIdentity();

const credentials = await chainProviders([
  fromEnvironment(),
  // ...sharedConfig(), imds(), webIdentity()
])();

const assumed = await sts.assumeRole({
  RoleArn: "arn:aws:iam::123456789012:role/deployer",
  RoleSessionName: "own-12",
  DurationSeconds: 900,
});
```

## API surface

- `StsClient` — `assumeRole`, `assumeRoleWithWebIdentity`, `getCallerIdentity`, `getSessionToken`, `assumeRoleWithSAML`
- `signRequest` / `createSigV4Signer` — canonical request signing used by the S3, Athena and Firehose clients
- Credentials: `StaticCredentials`, `fromEnvironment`, `fromSharedConfig`, `fromImds`, `fromWebIdentity`, `assumeRoleProvider`, `chainProviders`
- `parseXml` / `buildQuery` — STS protocol codecs
- `StsError`, `AwsServiceError`, `isRetryable`, `withRetry`, `Metrics`

## Testing

```bash
bun test        # 92 tests
bun run typecheck
```

Tests exercise real code paths against in-process servers (no mocking of our own modules).

## Notes and gaps

IMDS is exercised against a local HTTP server in tests; real EC2 hop-limit behaviour and SSO/credential-process providers are not implemented.
