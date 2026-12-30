// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Typed error surface shared by every AWS-facing package in the group.
 *
 * Every failure carries enough context to be acted on without re-reading the
 * response: the service error `code`, HTTP status, request id, whether the call
 * is safe to retry, and the raw decoded payload for diagnostics.
 */

export interface AwsErrorInit {
  message?: string;
  code?: string;
  httpStatus?: number;
  requestId?: string;
  retryable?: boolean;
  details?: unknown;
  cause?: unknown;
}

export class AwsError extends Error {
  readonly code: string | undefined;
  readonly httpStatus: number | undefined;
  readonly requestId: string | undefined;
  readonly retryable: boolean;
  readonly details: unknown;

  constructor(name: string, init: AwsErrorInit = {}) {
    super(init.message ?? name, init.cause === undefined ? undefined : { cause: init.cause });
    this.name = name;
    this.code = init.code;
    this.httpStatus = init.httpStatus;
    this.requestId = init.requestId;
    this.retryable = init.retryable ?? false;
    this.details = init.details;
  }

  toJSON(): Record<string, unknown> {
    return {
      name: this.name,
      message: this.message,
      code: this.code,
      httpStatus: this.httpStatus,
      requestId: this.requestId,
      retryable: this.retryable,
      details: this.details,
    };
  }
}

/** An error returned by an AWS service (HTTP 4xx/5xx with a decoded body). */
export class AwsServiceError extends AwsError {
  constructor(init: AwsErrorInit) {
    super("AwsServiceError", init);
  }
}

/** Transport failure: DNS, connection reset, socket timeout, aborted signal. */
export class AwsNetworkError extends AwsError {
  constructor(init: AwsErrorInit) {
    super("AwsNetworkError", { retryable: true, ...init });
  }
}

/** The request exceeded its configured timeout budget. */
export class AwsTimeoutError extends AwsError {
  constructor(init: AwsErrorInit) {
    super("AwsTimeoutError", { retryable: true, ...init });
  }
}

/** No credential provider in the chain produced credentials. */
export class AwsCredentialsError extends AwsError {
  constructor(init: AwsErrorInit) {
    super("AwsCredentialsError", init);
  }
}

/** Caller supplied invalid input; never retried. */
export class AwsValidationError extends AwsError {
  constructor(init: AwsErrorInit) {
    super("AwsValidationError", { retryable: false, ...init });
  }
}

export const THROTTLING_CODES: ReadonlySet<string> = new Set([
  "Throttling",
  "ThrottlingException",
  "ThrottledException",
  "RequestThrottled",
  "RequestThrottledException",
  "TooManyRequestsException",
  "ProvisionedThroughputExceededException",
  "SlowDown",
  "PriorRequestNotComplete",
  "RequestLimitExceeded",
  "BandwidthLimitExceeded",
  "EC2ThrottledException",
  "LimitExceededException",
  "TransactionInProgressException",
  "TooManyRequests",
]);

const TRANSIENT_CODES: ReadonlySet<string> = new Set([
  "InternalError",
  "InternalFailure",
  "InternalServerError",
  "ServiceUnavailable",
  "ServiceUnavailableException",
  "RequestTimeout",
  "RequestTimeoutException",
  "IDPCommunicationError",
  "ExpiredToken",
  "ExpiredTokenException",
  "RequestExpired",
  "BadDigest",
  "IncompleteBody",
]);

/** Retryable status codes per the AWS "standard" retry mode. */
export function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

export function isRetryableCode(code: string | undefined): boolean {
  if (!code) return false;
  return THROTTLING_CODES.has(code) || TRANSIENT_CODES.has(code);
}

export function isAwsError(error: unknown): error is AwsError {
  return error instanceof AwsError;
}

export function isRetryableError(error: unknown): boolean {
  if (error instanceof AwsError) {
    if (error.retryable) return true;
    if (error.httpStatus !== undefined && isRetryableStatus(error.httpStatus)) return true;
    return isRetryableCode(error.code);
  }
  return false;
}
