// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * AWS Security Token Service client (query protocol, SigV4 signed).
 *
 * Covers the calls the rest of the stack needs: `AssumeRole` (service and
 * profile role chains), `AssumeRoleWithWebIdentity` (IRSA / OIDC), short-lived
 * session tokens, caller identity for credential validation, and authorization
 * message decoding.
 */
import { AwsServiceError, AwsValidationError } from "./errors";
import { type AwsHttpClientOptions, AwsHttpClient } from "./http";
import type { AwsCredentials } from "./sigv4";
import { type XmlNode, childText, findChild, parseXml } from "./xml";

export const STS_API_VERSION = "2011-06-15";

export interface StsClientOptions extends Omit<AwsHttpClientOptions, "service"> {
  service?: string;
}

export interface SessionCredentials extends AwsCredentials {
  expiration?: Date;
}

export interface AssumedRoleUser {
  assumedRoleId: string | undefined;
  arn: string | undefined;
}

export interface ResponseMetadata {
  requestId: string | undefined;
}

export interface AssumeRoleInput {
  roleArn: string;
  roleSessionName?: string;
  durationSeconds?: number;
  externalId?: string;
  policy?: string;
  policyArns?: string[];
  serialNumber?: string;
  tokenCode?: string;
  sourceIdentity?: string;
  tags?: Array<{ key: string; value: string }>;
  transitiveTagKeys?: string[];
}

export interface AssumeRoleOutput {
  credentials: SessionCredentials;
  assumedRoleUser: AssumedRoleUser;
  packedPolicySize?: number;
  sourceIdentity?: string;
  responseMetadata: ResponseMetadata;
}

export interface AssumeRoleWithWebIdentityInput {
  roleArn: string;
  webIdentityToken: string;
  roleSessionName?: string;
  durationSeconds?: number;
  policy?: string;
  providerId?: string;
}

export interface GetCallerIdentityOutput {
  account: string | undefined;
  arn: string | undefined;
  userId: string | undefined;
  responseMetadata: ResponseMetadata;
}

export interface GetSessionTokenInput {
  durationSeconds?: number;
  serialNumber?: string;
  tokenCode?: string;
}

export interface GetSessionTokenOutput {
  credentials: SessionCredentials;
  responseMetadata: ResponseMetadata;
}

export class StsClient {
  readonly http: AwsHttpClient;

  constructor(options: StsClientOptions) {
    this.http = new AwsHttpClient({ ...options, service: options.service ?? "sts" });
  }

  private async call(action: string, params: Record<string, string | number | undefined> = {}): Promise<XmlNode> {
    const body = new URLSearchParams({ Action: action, Version: STS_API_VERSION });
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined) continue;
      body.set(key, String(value));
    }
    const response = await this.http.request({
      method: "POST",
      path: "/",
      operation: `sts:${action}`,
      contentType: "application/x-www-form-urlencoded; charset=utf-8",
      body: body.toString(),
      headers: { accept: "text/xml" },
    });
    return parseXml(response.text);
  }

  async assumeRole(input: AssumeRoleInput): Promise<AssumeRoleOutput> {
    if (!input.roleArn) throw new AwsValidationError({ message: "roleArn is required" });
    const params: Record<string, string | number | undefined> = {
      RoleArn: input.roleArn,
      RoleSessionName: input.roleSessionName ?? defaultSessionName(),
      DurationSeconds: input.durationSeconds,
      ExternalId: input.externalId,
      Policy: input.policy,
      SerialNumber: input.serialNumber,
      TokenCode: input.tokenCode,
      SourceIdentity: input.sourceIdentity,
    };
    input.policyArns?.forEach((arn, index) => {
      params[`PolicyArns.member.${index + 1}.arn`] = arn;
    });
    input.tags?.forEach((tag, index) => {
      params[`Tags.member.${index + 1}.Key`] = tag.key;
      params[`Tags.member.${index + 1}.Value`] = tag.value;
    });
    input.transitiveTagKeys?.forEach((key, index) => {
      params[`TransitiveTagKeys.member.${index + 1}`] = key;
    });

    const root = await this.call("AssumeRole", params);
    return {
      credentials: parseCredentials(root, "AssumeRole"),
      assumedRoleUser: parseAssumedRoleUser(root),
      packedPolicySize: numeric(childText(findChild(root, "AssumeRoleResult") ?? root, "PackedPolicySize")),
      sourceIdentity: childText(findChild(root, "AssumeRoleResult") ?? root, "SourceIdentity"),
      responseMetadata: parseMetadata(root),
    };
  }

  async assumeRoleWithWebIdentity(input: AssumeRoleWithWebIdentityInput): Promise<AssumeRoleOutput> {
    if (!input.roleArn) throw new AwsValidationError({ message: "roleArn is required" });
    if (!input.webIdentityToken) throw new AwsValidationError({ message: "webIdentityToken is required" });
    const root = await this.call("AssumeRoleWithWebIdentity", {
      RoleArn: input.roleArn,
      WebIdentityToken: input.webIdentityToken,
      RoleSessionName: input.roleSessionName ?? defaultSessionName(),
      DurationSeconds: input.durationSeconds,
      Policy: input.policy,
      ProviderId: input.providerId,
    });
    return {
      credentials: parseCredentials(root, "AssumeRoleWithWebIdentity"),
      assumedRoleUser: parseAssumedRoleUser(root),
      responseMetadata: parseMetadata(root),
    };
  }

  async getSessionToken(input: GetSessionTokenInput = {}): Promise<GetSessionTokenOutput> {
    const root = await this.call("GetSessionToken", {
      DurationSeconds: input.durationSeconds,
      SerialNumber: input.serialNumber,
      TokenCode: input.tokenCode,
    });
    return { credentials: parseCredentials(root, "GetSessionToken"), responseMetadata: parseMetadata(root) };
  }

  async getCallerIdentity(): Promise<GetCallerIdentityOutput> {
    const root = await this.call("GetCallerIdentity");
    const result = findChild(root, "GetCallerIdentityResult") ?? root;
    return {
      account: childText(result, "Account"),
      arn: childText(result, "Arn"),
      userId: childText(result, "UserId"),
      responseMetadata: parseMetadata(root),
    };
  }

  async getAccessKeyInfo(accessKeyId: string): Promise<{ account: string | undefined; responseMetadata: ResponseMetadata }> {
    const root = await this.call("GetAccessKeyInfo", { AccessKeyId: accessKeyId });
    const result = findChild(root, "GetAccessKeyInfoResult") ?? root;
    return { account: childText(result, "Account"), responseMetadata: parseMetadata(root) };
  }

  /** Decodes the opaque message returned with an authorization failure. */
  async decodeAuthorizationMessage(encodedMessage: string): Promise<string> {
    const root = await this.call("DecodeAuthorizationMessage", { EncodedMessage: encodedMessage });
    const result = findChild(root, "DecodeAuthorizationMessageResult") ?? root;
    const decoded = childText(result, "DecodedMessage");
    if (decoded === undefined) throw new AwsServiceError({ message: "STS response did not include DecodedMessage" });
    return decoded;
  }
}

function defaultSessionName(): string {
  const stamp = new Date().toISOString().replace(/[-:.]/g, "").slice(0, 15);
  return `zyraxon-${stamp}`;
}

function numeric(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function parseMetadata(root: XmlNode): ResponseMetadata {
  const metadata = findChild(root, "ResponseMetadata");
  return { requestId: metadata ? childText(metadata, "RequestId") : undefined };
}

function parseAssumedRoleUser(root: XmlNode): AssumedRoleUser {
  const result = findChild(root, "AssumeRoleResult") ?? findChild(root, "AssumeRoleWithWebIdentityResult") ?? root;
  const user = findChild(result, "AssumedRoleUser");
  return {
    assumedRoleId: user ? childText(user, "AssumedRoleId") : undefined,
    arn: user ? childText(user, "Arn") : undefined,
  };
}

function parseCredentials(root: XmlNode, action: string): SessionCredentials {
  const result = findChild(root, `${action}Result`) ?? root;
  const node = findChild(result, "Credentials");
  if (!node) throw new AwsServiceError({ message: `STS ${action} response did not include Credentials` });
  const accessKeyId = childText(node, "AccessKeyId");
  const secretAccessKey = childText(node, "SecretAccessKey");
  const sessionToken = childText(node, "SessionToken");
  if (!accessKeyId || !secretAccessKey) {
    throw new AwsServiceError({ message: `STS ${action} returned incomplete credentials` });
  }
  const expiration = childText(node, "Expiration");
  return {
    accessKeyId,
    secretAccessKey,
    sessionToken,
    expiration: expiration ? new Date(expiration) : undefined,
  };
}
