// Copyright (c) 2027 onelpawarai. All rights reserved.

export class JOSEError extends Error {
  code = "ERR_JOSE_GENERIC";
  override name = "JOSEError";
  constructor(message = "JOSE operation failed", options?: { cause?: unknown }) {
    super(message, options as ErrorOptions);
  }
}

export class JOSEAlgNotAllowed extends JOSEError {
  override code = "ERR_JOSE_ALG_NOT_ALLOWED";
  override name = "JOSEAlgNotAllowed";
}

export class JOSEInvalidKey extends JOSEError {
  override code = "ERR_JOSE_INVALID_KEY";
  override name = "JOSEInvalidKey";
}

export class JWSInvalid extends JOSEError {
  override code = "ERR_JWS_INVALID";
  override name = "JWSInvalid";
  constructor(message = "invalid JWS", options?: { cause?: unknown }) {
    super(message, options);
  }
}

export class JWSSignatureVerificationFailed extends JOSEError {
  override code = "ERR_JWS_SIGNATURE_VERIFICATION_FAILED";
  override name = "JWSSignatureVerificationFailed";
  constructor(message = "signature verification failed") {
    super(message);
  }
}

export class JWTInvalid extends JOSEError {
  override code = "ERR_JWT_INVALID";
  override name = "JWTInvalid";
  constructor(message = "invalid JWT", options?: { cause?: unknown }) {
    super(message, options);
  }
}

export class JWTClaimValidationFailed extends JOSEError {
  override code = "ERR_JWT_CLAIM_VALIDATION_FAILED";
  override name = "JWTClaimValidationFailed";
  readonly claim: string;
  readonly reason: string;
  readonly payload: Record<string, unknown>;
  constructor(
    message: string,
    claim: string,
    reason: "check_failed" | "missing" | "unexpected" | "invalid" | "unsupported",
    payload: Record<string, unknown> = {},
  ) {
    super(message);
    this.claim = claim;
    this.reason = reason;
    this.payload = payload;
  }
}

export class JWTExpired extends JWTClaimValidationFailed {
  override code = "ERR_JWT_EXPIRED";
  override name = "JWTExpired";
}

export class JWEInvalid extends JOSEError {
  override code = "ERR_JWE_INVALID";
  override name = "JWEInvalid";
  constructor(message = "invalid JWE", options?: { cause?: unknown }) {
    super(message, options);
  }
}

export class JWEDecryptionFailed extends JOSEError {
  override code = "ERR_JWE_DECRYPTION_FAILED";
  override name = "JWEDecryptionFailed";
  constructor(message = "decryption operation failed", options?: { cause?: unknown }) {
    super(message, options);
  }
}

export class JWKSNoMatchingKey extends JOSEError {
  override code = "ERR_JWKS_NO_MATCHING_KEY";
  override name = "JWKSNoMatchingKey";
  constructor(message = "no applicable key found in the JSON Web Key Set") {
    super(message);
  }
}

export class JWKSMultipleMatchingKeys extends JOSEError {
  override code = "ERR_JWKS_MULTIPLE_MATCHING_KEYS";
  override name = "JWKSMultipleMatchingKeys";
}

export class JWKSTimeout extends JOSEError {
  override code = "ERR_JWKS_TIMEOUT";
  override name = "JWKSTimeout";
  constructor(message = "request timed out") {
    super(message);
  }
}

export class JOSEExpectedKeyType extends JOSEError {
  override code = "ERR_JOSE_UNEXPECTED_KEY_TYPE";
  override name = "JOSEExpectedKeyType";
}
