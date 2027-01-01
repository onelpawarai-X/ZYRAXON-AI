// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * `@zyraxon-ai/own-sts` — the AWS foundation for the cloud group.
 *
 * Re-exports the SigV4 signer/presigner, the retrying signed HTTP transport
 * (with metrics and pagination helpers), the XML reader, the credential
 * provider chain and the STS client. S3, Athena and Firehose build on this
 * package through workspace path mapping.
 */
export * from "./errors";
export * from "./metrics";
export * from "./sigv4";
export * from "./xml";
export * from "./http";
export * from "./credentials";
export * from "./sts";
