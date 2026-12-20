# @zyraxon-ai/own-aws-credentials

Replaces `@aws-sdk/credential-providers`. AWS credential provider chain with caching and
SigV4-signed STS AssumeRole.

## Features

- Providers — `fromEnv`, `fromIni` (profiles, `source_profile`, `role_arn`, SSO skip), `fromWebIdentity`, `fromContainerMetadata` (ECS/ECS-fargate), `fromInstanceMetadata` (IMDSv2).
- `defaultProvider()` — resolves the standard chain with expiry-aware caching and refresh.
- `assumeRole()` — `sts:AssumeRole` signed with `@zyraxon-ai/own-aws4fetch`, MFA tokens and duration support.
- `parseIni`, `defaultConfigPaths`, `assertCredentials`, `isExpired`, `memoizeProvider`.

## Usage

```ts
import { assumeRole, defaultProvider } from "@zyraxon-ai/own-aws-credentials"

const credentials = await defaultProvider({ profile: "deploy" })()

const assumed = await assumeRole({
  credentials,
  roleArn: "arn:aws:iam::123456789012:role/deploy",
  roleSessionName: "zyraxon",
  durationSeconds: 3600,
  region: "eu-west-1",
})
```

## API

| Export | Purpose |
|---|---|
| `defaultProvider`, `DefaultProviderOptions` | Provider chain |
| `fromEnv`, `fromIni`, `fromWebIdentity`, `fromContainerMetadata`, `fromInstanceMetadata` | Individual providers |
| `assumeRole`, `parseAssumeRoleXml` | STS AssumeRole |
| `parseIni`, `defaultConfigPaths` | Config parsing |
| `AwsCredentials`, `CredentialProvider`, `CredentialsError`, `memoizeProvider` | Types/utilities |

## Testing

```bash
bun test                                                    # Bun
node --import ../../../scripts/node-test/loader.mjs \
  --experimental-transform-types --test --test-force-exit "test/**/*.test.ts"   # Node
```

Tests use temp credential files, a mocked IMDS/ECS endpoint and a local STS server that verifies the SigV4 signature.
