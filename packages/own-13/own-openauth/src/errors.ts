export type OAuthErrorCode =
  | "invalid_request"
  | "invalid_client"
  | "invalid_grant"
  | "unauthorized_client"
  | "unsupported_grant_type"
  | "unsupported_response_type"
  | "invalid_scope"
  | "access_denied"
  | "server_error"
  | "temporarily_unavailable";

export class OAuthError extends Error {
  readonly error: OAuthErrorCode;
  readonly status: number;
  readonly description?: string;
  constructor(error: OAuthErrorCode, description?: string, status = 400) {
    super(description ?? error);
    this.name = "OAuthError";
    this.error = error;
    this.description = description;
    this.status = status;
  }
  toJSON(): { error: OAuthErrorCode; error_description?: string } {
    return this.description ? { error: this.error, error_description: this.description } : { error: this.error };
  }
}

export class InvalidGrantError extends OAuthError {
  constructor(description = "invalid grant") {
    super("invalid_grant", description);
    this.name = "InvalidGrantError";
  }
}

export class InvalidClientError extends OAuthError {
  constructor(description = "invalid client") {
    super("invalid_client", description, 401);
    this.name = "InvalidClientError";
  }
}
