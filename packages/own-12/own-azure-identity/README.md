# @zyraxon-ai/own-azure-identity

Replaces [`@azure/identity`](https://www.npmjs.com/package/@azure/identity) · zero runtime dependencies · 24 Bun tests

Azure AD token acquisition: client secret/certificate, managed identity (IMDS and App Service), Azure CLI, environment and device code, plus `ChainedTokenCredential` and `DefaultAzureCredential`.

## Why this exists

`@azure/identity` is part of the own-stack migration: every runtime dependency must be replaceable by code we control. This package implements the protocol directly (SigV4/Shared Key signing, REST/GraphQL semantics, DNS wire format, config parsing) instead of wrapping the upstream SDK.

## Features

- `ClientSecretCredential`, `ClientCertificateCredential` (JWT client assertion), `ManagedIdentityCredential` (IMDS + App Service `IDENTITY_ENDPOINT`), `AzureCliCredential`, `EnvironmentCredential`, `DeviceCodeCredential`
- Expiry-aware token cache with a safety margin and single-flight refresh (concurrent `getToken` calls share one request)
- `ChainedTokenCredential`/`DefaultAzureCredential` that fall through on `CredentialUnavailableError` and stop on real auth failures
- Typed errors (`AuthenticationError`, `CredentialUnavailableError`) and scope normalisation

## Usage

```ts
import { ChainedTokenCredential, ManagedIdentityCredential, AzureCliCredential } from "@zyraxon-ai/own-azure-identity";

const credential = new ChainedTokenCredential([
  new ManagedIdentityCredential({ clientId: process.env.AZURE_CLIENT_ID }),
  new AzureCliCredential(),
]);

const token = await credential.getToken("https://storage.azure.com/.default");
fetch("https://account.blob.core.windows.net/container/blob", {
  headers: { authorization: `Bearer ${token!.token}` },
});
```

## API surface

- `ClientSecretCredential`, `ClientCertificateCredential`, `ManagedIdentityCredential`, `AzureCliCredential`, `EnvironmentCredential`, `DeviceCodeCredential`
- `ChainedTokenCredential`, `DefaultAzureCredential`, `TokenCache`
- `AuthenticationError`, `CredentialUnavailableError`, `isTokenExpired`

## Testing

```bash
bun test        # 24 tests
bun run typecheck
```

Tests exercise real code paths against in-process servers (no mocking of our own modules).

## Notes and gaps

Azure PowerShell, Workload Identity federation and broker (WAM) flows are not implemented; the device-code flow is covered but the interactive prompt is caller-supplied.
