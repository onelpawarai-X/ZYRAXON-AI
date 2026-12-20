# @zyraxon-ai/own-octokit-auth-oauth-device

Replaces [`@octokit/auth-oauth-device`](https://www.npmjs.com/package/@octokit/auth-oauth-device) · zero runtime dependencies · 9 Bun tests

GitHub OAuth device flow: device-code request, user instructions callback, polling with `authorization_pending`/`slow_down` handling, refresh and revoke.

## Why this exists

`@octokit/auth-oauth-device` is part of the own-stack migration: every runtime dependency must be replaceable by code we control. This package implements the protocol directly (SigV4/Shared Key signing, REST/GraphQL semantics, DNS wire format, config parsing) instead of wrapping the upstream SDK.

## Features

- Posts the device-code request with scopes and surfaces `user_code`/`verification_uri` through `onVerification` exactly once
- Polls with the server-provided interval, growing it by 5 s on `slow_down`, and stops at a local deadline
- Maps `access_denied`, `expired_token` and HTTP failures onto `DeviceFlowError` with `code`/`description`
- `refreshToken()` (rotating refresh tokens) and `revokeToken()` for confidential clients
- Injectable `sleep`/`now` for deterministic tests

## Usage

```ts
import { createOAuthDeviceAuth } from "@zyraxon-ai/own-octokit-auth-oauth-device";

const auth = createOAuthDeviceAuth({
  clientId: process.env.GITHUB_CLIENT_ID!,
  scopes: ["repo", "read:user"],
  onVerification: ({ userCode, verificationUri }) => console.log(`Open ${verificationUri} and enter ${userCode}`),
});

const { token } = await auth();
```

## Testing

```bash
bun test        # 9 tests
bun run typecheck
```

Tests exercise real code paths against in-process servers (no mocking of our own modules).

## Notes and gaps

The device flow requires a GitHub OAuth App; GitHub Apps must use the app auth package instead.
