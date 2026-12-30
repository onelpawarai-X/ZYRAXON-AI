// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * `@zyraxon-ai/own-azure-identity` — Azure AD token acquisition.
 *
 * Client secret and certificate credentials, managed identity (IMDS and App
 * Service), Azure CLI, environment, device code and chained/default
 * credentials. Every source shares an expiry-aware token cache with
 * single-flight refresh, and failures are typed (`AuthenticationError`,
 * `CredentialUnavailableError`).
 */
export {
  AZURE_PUBLIC_CLOUD_AUTHORITY,
  type AccessToken,
  AuthenticationError,
  AzureCliCredential,
  type AzureCliCredentialOptions,
  ChainedTokenCredential,
  ClientCertificateCredential,
  type ClientCertificateCredentialOptions,
  ClientSecretCredential,
  type ClientSecretCredentialOptions,
  CredentialUnavailableError,
  DEFAULT_SCOPE,
  type DefaultAzureCredentialOptions,
  DeviceCodeCredential,
  type DeviceCodeCredentialOptions,
  type DeviceCodeInfo,
  EnvironmentCredential,
  type EnvironmentCredentialOptions,
  type GetTokenOptions,
  ManagedIdentityCredential,
  type ManagedIdentityCredentialOptions,
  TokenCache,
  type TokenCredential,
  createDefaultAzureCredential,
  decodeJwtPayload,
  formatScope,
  normalizeScopes,
} from "./credentials";
