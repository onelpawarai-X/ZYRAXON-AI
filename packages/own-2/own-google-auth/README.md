# @zyraxon-ai/own-google-auth

Replaces `google-auth-library`. Service-account JWT signing, OAuth2 refresh, ID-token verification
against Google JWKS, domain-wide impersonation and an authorised fetch wrapper.

## Features

- `GoogleAuth` — `getAccessToken` with scopes/audience, service-account and user-credential flows, token caching with expiry skew.
- `signJwt` — RS256 service-account assertion with `kid`/`typ` headers and configurable claims.
- `verifyJwtSignature`, `verifyClaims`, `decodeJwt` — JWKS-backed ID-token verification (issuer, audience, expiry).
- `OAuth2Client` — authorization URL, code exchange and refresh-token grants.
- `googleFetch` — attaches bearer tokens and retries once on 401 after refresh.

## Usage

```ts
import { GoogleAuth, googleFetch } from "@zyraxon-ai/own-google-auth"

const auth = new GoogleAuth({
  credentials: JSON.parse(await Bun.file("service-account.json").text()),
  scopes: ["https://www.googleapis.com/auth/cloud-platform"],
})

const response = await googleFetch(auth, "https://storage.googleapis.com/storage/v1/b/my-bucket/o")
```

## API

| Export | Purpose |
|---|---|
| `GoogleAuth`, `GoogleAuthOptions`, `AccessToken` | Auth client |
| `signJwt`, `base64UrlEncode`, `base64UrlDecode` | JWT signing |
| `verifyJwtSignature`, `verifyClaims`, `decodeJwt` | Token verification |
| `OAuth2Client`, `TokenResponse`, `UserCredentials` | OAuth2 flows |
| `googleFetch`, `GoogleAuthError` | Authorised fetch and errors |

## Testing

```bash
bun test                                                    # Bun
node --import ../../../scripts/node-test/loader.mjs \
  --experimental-transform-types --test --test-force-exit "test/**/*.test.ts"   # Node
```

Signatures are verified with real RSA key pairs, and token exchange/refresh run against a local OAuth server.
