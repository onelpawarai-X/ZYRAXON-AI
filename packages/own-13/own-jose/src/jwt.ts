// Copyright (c) 2027 onelpawarai. All rights reserved.

import { JOSEAlgNotAllowed, JWTClaimValidationFailed, JWTExpired, JWTInvalid } from "./errors";
import { compactSign, compactVerify, type JWSAlgorithm, type JWSHeaderParameters, type JWSSignOptions } from "./jws";
import { importJWK, isJWK, isKeyObject, type KeyLike } from "./jwk";
import { decodeUtf8, encodeUtf8, nowSeconds, parseDuration } from "./util";

export type JWTPayload = Record<string, unknown> & {
  iss?: string;
  sub?: string;
  aud?: string | string[];
  exp?: number;
  nbf?: number;
  iat?: number;
  jti?: string;
};

export type JWTSignOptions = JWSSignOptions & {
  iat?: number | false;
  expiresIn?: string | number;
  notBefore?: string | number;
  audience?: string | string[];
  issuer?: string;
  subject?: string;
  jti?: string;
};

export type JWTVerifyOptions = {
  algorithms?: JWSAlgorithm[];
  issuer?: string | string[];
  audience?: string | string[];
  subject?: string;
  typ?: string;
  clockTolerance?: string | number;
  maxTokenAge?: string | number;
  requiredClaims?: string[];
  currentDate?: Date;
};

export type JWTVerifyResult = {
  payload: JWTPayload;
  protectedHeader: JWSHeaderParameters;
};

export type JWTVerifyGetKey = (protectedHeader: JWSHeaderParameters, token?: string) => Promise<import("node:crypto").KeyObject>;

/** Signs a JWT (JWS compact serialization). */
export async function signJWT(payload: JWTPayload, key: KeyLike, options: JWTSignOptions = {}): Promise<string> {
  const claims: JWTPayload = { ...payload };
  const now = nowSeconds();
  if (options.iat !== false && claims.iat === undefined) claims.iat = options.iat ?? now;
  if (options.expiresIn !== undefined) claims.exp = now + parseDuration(options.expiresIn);
  if (options.notBefore !== undefined) claims.nbf = now + parseDuration(options.notBefore);
  if (options.audience !== undefined) claims.aud = options.audience;
  if (options.issuer !== undefined) claims.iss = options.issuer;
  if (options.subject !== undefined) claims.sub = options.subject;
  if (options.jti !== undefined) claims.jti = options.jti;
  if (claims.exp !== undefined && claims.nbf !== undefined && (claims.exp as number) <= (claims.nbf as number)) {
    throw new JWTInvalid("exp must be after nbf");
  }
  return compactSign(encodeUtf8(JSON.stringify(claims)), key, { typ: "JWT", ...options });
}

export function decodeJWT(token: string): JWTPayload {
  if (typeof token !== "string") throw new JWTInvalid("token must be a string");
  const parts = token.split(".");
  if (parts.length !== 3) throw new JWTInvalid("invalid JWT");
  try {
    const payload = JSON.parse(decodeUtf8(new Uint8Array(Buffer.from(parts[1]!, "base64url")))) as JWTPayload;
    if (typeof payload !== "object" || payload === null || Array.isArray(payload)) throw new Error("not an object");
    return payload;
  } catch (cause) {
    throw new JWTInvalid("invalid JWT payload", { cause });
  }
}

function numericClaim(payload: JWTPayload, claim: "exp" | "nbf" | "iat"): number | undefined {
  const value = payload[claim];
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new JWTClaimValidationFailed(`"${claim}" claim must be a number`, claim, "invalid", payload);
  }
  return value;
}

function asArray(value: string | string[] | undefined): string[] | undefined {
  if (value === undefined) return undefined;
  return Array.isArray(value) ? value : [value];
}

/** Verifies a JWT, validating signature and registered claims. */
export async function verifyJWT(
  token: string,
  key: KeyLike | JWTVerifyGetKey,
  options: JWTVerifyOptions = {},
): Promise<JWTVerifyResult> {
  const resolver: JWTVerifyGetKey =
    typeof key === "function"
      ? key
      : async (header) => {
          if (isKeyObject(key)) return key;
          if (isJWK(key)) return importJWK(key, header.alg);
          return importJWK({ kty: "oct", k: Buffer.from(key as Uint8Array).toString("base64url") }, header.alg);
        };

  const header = (() => {
    try {
      return JSON.parse(decodeUtf8(new Uint8Array(Buffer.from(token.split(".")[0]!, "base64url")))) as JWSHeaderParameters;
    } catch (cause) {
      throw new JWTInvalid("invalid JWT protected header", { cause });
    }
  })();
  if ((header.alg as string) === "none" || (options.algorithms && !options.algorithms.includes(header.alg))) {
    throw new JOSEAlgNotAllowed(`alg ${header.alg} is not allowed`);
  }
  const resolved = await resolver(header, token);
  const { payload: rawPayload, protectedHeader } = await compactVerify(token, resolved, {
    algorithms: options.algorithms,
    typ: options.typ,
    clockTolerance: options.clockTolerance === undefined ? undefined : parseDuration(options.clockTolerance),
  });
  let payload: JWTPayload;
  try {
    payload = JSON.parse(decodeUtf8(rawPayload)) as JWTPayload;
  } catch (cause) {
    throw new JWTInvalid("invalid JWT payload", { cause });
  }
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    throw new JWTInvalid("JWT payload must be a JSON object");
  }

  const tolerance = options.clockTolerance === undefined ? 0 : parseDuration(options.clockTolerance);
  const current = options.currentDate ? Math.floor(options.currentDate.getTime() / 1000) : nowSeconds();

  for (const claim of options.requiredClaims ?? []) {
    if (payload[claim] === undefined) {
      throw new JWTClaimValidationFailed(`missing required "${claim}" claim`, claim, "missing", payload);
    }
  }

  const exp = numericClaim(payload, "exp");
  if (exp !== undefined && current >= exp + tolerance) {
    throw new JWTExpired(`"exp" claim timestamp check failed`, "exp", "check_failed", payload);
  }
  const nbf = numericClaim(payload, "nbf");
  if (nbf !== undefined && current + tolerance < nbf) {
    throw new JWTClaimValidationFailed(`"nbf" claim timestamp check failed`, "nbf", "check_failed", payload);
  }
  const iat = numericClaim(payload, "iat");
  if (options.maxTokenAge !== undefined) {
    if (iat === undefined) {
      throw new JWTClaimValidationFailed(`"iat" claim is required for maxTokenAge`, "iat", "missing", payload);
    }
    if (current > iat + parseDuration(options.maxTokenAge) + tolerance) {
      throw new JWTClaimValidationFailed(`"iat" claim timestamp check failed (too old)`, "iat", "check_failed", payload);
    }
  }

  const issuers = asArray(options.issuer);
  if (issuers && (typeof payload.iss !== "string" || !issuers.includes(payload.iss))) {
    throw new JWTClaimValidationFailed(`unexpected "iss" claim value`, "iss", "check_failed", payload);
  }
  if (options.subject !== undefined && payload.sub !== options.subject) {
    throw new JWTClaimValidationFailed(`unexpected "sub" claim value`, "sub", "check_failed", payload);
  }
  const audiences = asArray(options.audience);
  if (audiences) {
    const tokenAudiences = asArray(payload.aud) ?? [];
    if (!audiences.some((audience) => tokenAudiences.includes(audience))) {
      throw new JWTClaimValidationFailed(`unexpected "aud" claim value`, "aud", "check_failed", payload);
    }
  }
  return { payload, protectedHeader };
}
