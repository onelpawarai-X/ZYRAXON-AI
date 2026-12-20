import { createHash } from "node:crypto";
import { OAuthError } from "./errors";

export function generateCodeVerifier(bytes = 32): string {
  return Buffer.from(globalThis.crypto.getRandomValues(new Uint8Array(bytes))).toString("base64url");
}

export async function codeChallengeS256(verifier: string): Promise<string> {
  return createHash("sha256").update(verifier).digest("base64url");
}

export function isValidVerifier(verifier: string): boolean {
  return /^[A-Za-z0-9\-._~]{43,128}$/.test(verifier);
}

/** Verifies a PKCE code verifier against the stored challenge. */
export async function verifyPkce(
  verifier: string | undefined,
  challenge: string | undefined,
  method: string | undefined,
): Promise<void> {
  if (!challenge) {
    if (verifier) return;
    return;
  }
  if (!verifier) throw new OAuthError("invalid_request", "code_verifier is required");
  if (method !== "S256" && method !== undefined) {
    throw new OAuthError("invalid_request", `unsupported code_challenge_method: ${method}`);
  }
  const expected = await codeChallengeS256(verifier);
  const a = Buffer.from(expected);
  const b = Buffer.from(challenge);
  if (a.length !== b.length || !createHash("sha256").update(a).digest().equals(createHash("sha256").update(b).digest())) {
    throw new OAuthError("invalid_grant", "PKCE verification failed");
  }
}
