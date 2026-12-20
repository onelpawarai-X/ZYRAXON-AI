# @zyraxon-ai/own-octokit-auth-app

Replaces [`@octokit/auth-app`](https://www.npmjs.com/package/@octokit/auth-app) · zero runtime dependencies · 13 Bun tests

GitHub App authentication: RS256 app JWTs, installation access tokens with expiry-aware caching, repository/account installation lookup and OAuth-app headers.

## Why this exists

`@octokit/auth-app` is part of the own-stack migration: every runtime dependency must be replaceable by code we control. This package implements the protocol directly (SigV4/Shared Key signing, REST/GraphQL semantics, DNS wire format, config parsing) instead of wrapping the upstream SDK.

## Features

- RS256 JWT signing (`iss` = app id, 10 minute lifetime) with a 60 s refresh skew
- Installation tokens cached per installation until just before expiry; `refresh: true` forces a new token
- `installationIdForRepository` / `installationIdForAccount`, plus `repositoryNames` and `permissions` scoping
- `clearCache()` for rotation, `decodeJwt()` for inspection, typed `AppAuthError` with status

## Usage

```ts
import { createAppAuth } from "@zyraxon-ai/own-octokit-auth-app";

const auth = createAppAuth({
  appId: process.env.APP_ID!,
  privateKey: process.env.APP_PRIVATE_KEY!,
  installationId: process.env.INSTALLATION_ID,
});

const { token } = await auth({ type: "installation", repositoryNames: ["zyraxon/api"] });
const jwt = await auth.appJwt();
```

## Testing

```bash
bun test        # 13 tests
bun run typecheck
```

Tests exercise real code paths against in-process servers (no mocking of our own modules).

## Notes and gaps

No token revocation or `hook` integration with Octokit's auth strategy interface (call `auth()` yourself).
