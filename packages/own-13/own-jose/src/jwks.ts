// Copyright (c) 2026 onelpawarai. All rights reserved.

import type { KeyObject } from "node:crypto";
import { JWKSMultipleMatchingKeys, JWKSNoMatchingKey, JWKSTimeout } from "./errors";
import { importJWK, type JWK } from "./jwk";
import type { JWSAlgorithm, JWSHeaderParameters } from "./jws";
import { parseDuration } from "./util";

export interface JWKSet {
  keys: JWK[];
}

export type JWKSResolver = ((protectedHeader: JWSHeaderParameters, token?: string) => Promise<KeyObject>) & {
  jwks: () => JWKSet | undefined;
  reload?: () => Promise<void>;
};

const KEY_TYPES: Record<string, string> = {
  HS256: "oct",
  HS384: "oct",
  HS512: "oct",
  RS256: "RSA",
  RS384: "RSA",
  RS512: "RSA",
  PS256: "RSA",
  PS384: "RSA",
  PS512: "RSA",
  ES256: "EC",
  ES384: "EC",
  ES512: "EC",
  EdDSA: "OKP",
};

export function selectJwk(keys: JWK[], header: JWSHeaderParameters): JWK {
  const expectedType = KEY_TYPES[header.alg as JWSAlgorithm];
  if (!expectedType) throw new JWKSNoMatchingKey(`unsupported alg ${header.alg}`);
  const candidates = keys.filter((key) => {
    if (key.use && key.use !== "sig") return false;
    if (key.alg && key.alg !== header.alg) return false;
    if (header.kid && key.kid !== header.kid) return false;
    return key.kty === expectedType;
  });
  if (candidates.length === 0) throw new JWKSNoMatchingKey(`no matching key for kid ${header.kid ?? "(none)"}`);
  if (candidates.length > 1 && !header.kid) throw new JWKSMultipleMatchingKeys("multiple matching keys found");
  return candidates[0]!;
}

function buildResolver(keys: () => JWK[] | undefined, reload?: () => Promise<void>): JWKSResolver {
  const resolve = (async (header: JWSHeaderParameters) => {
    const available = keys();
    if (!available) throw new JWKSNoMatchingKey("no JWKS available");
    try {
      return importJWK(selectJwk(available, header), header.alg);
    } catch (error) {
      if (!reload) throw error;
      await reload();
      const refreshed = keys();
      if (!refreshed) throw error;
      return importJWK(selectJwk(refreshed, header), header.alg);
    }
  }) as JWKSResolver;
  resolve.jwks = () => {
    const available = keys();
    return available ? { keys: available } : undefined;
  };
  if (reload) resolve.reload = reload;
  return resolve;
}

/** Creates a JWKS resolver over a static key set. */
export function createLocalJWKSet(jwks: JWKSet): JWKSResolver {
  if (!jwks || !Array.isArray(jwks.keys)) throw new TypeError("JWKS must contain a keys array");
  return buildResolver(() => jwks.keys);
}

export type RemoteJWKSetOptions = {
  cacheMaxAge?: number | string;
  cooldownDuration?: number | string;
  timeoutDuration?: number | string;
  fetch?: typeof fetch;
  headers?: Record<string, string>;
};

/** Creates a caching, single-flight JWKS resolver backed by an HTTP endpoint. */
export function createRemoteJWKSet(url: URL | string, options: RemoteJWKSetOptions = {}): JWKSResolver {
  const target = typeof url === "string" ? new URL(url) : url;
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const cacheMaxAge = parseDuration(options.cacheMaxAge ?? "10m") * 1000;
  const cooldown = parseDuration(options.cooldownDuration ?? "30s") * 1000;
  const timeout = parseDuration(options.timeoutDuration ?? "5s") * 1000;

  let current: JWK[] | undefined;
  let fetchedAt = 0;
  let cooldownUntil = 0;
  let inflight: Promise<void> | undefined;

  const load = async (): Promise<void> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await fetchImpl(target, {
        headers: { accept: "application/json", ...options.headers },
        signal: controller.signal,
      });
      if (!response.ok) throw new JWKSNoMatchingKey(`JWKS endpoint responded with ${response.status}`);
      const body = (await response.json()) as JWKSet;
      if (!body || !Array.isArray(body.keys)) throw new JWKSNoMatchingKey("JWKS response is malformed");
      current = body.keys;
      fetchedAt = Date.now();
      cooldownUntil = 0;
    } catch (error) {
      if (controller.signal.aborted) throw new JWKSTimeout();
      cooldownUntil = Date.now() + cooldown;
      throw error;
    } finally {
      clearTimeout(timer);
    }
  };

  const reload = async (): Promise<void> => {
    if (inflight) return inflight;
    inflight = load().finally(() => {
      inflight = undefined;
    });
    return inflight;
  };

  const resolve = (async (header: JWSHeaderParameters) => {
    const fresh = current && Date.now() - fetchedAt < cacheMaxAge;
    if (!fresh) {
      if (Date.now() < cooldownUntil) throw new JWKSNoMatchingKey("JWKS cache is in cooldown");
      await reload();
    }
    try {
      return importJWK(selectJwk(current ?? [], header), header.alg);
    } catch (error) {
      if (Date.now() < cooldownUntil) throw error;
      await reload();
      return importJWK(selectJwk(current ?? [], header), header.alg);
    }
  }) as JWKSResolver;
  resolve.jwks = () => (current ? { keys: current } : undefined);
  resolve.reload = async () => {
    if (Date.now() < cooldownUntil) throw new JWKSNoMatchingKey("JWKS cache is in cooldown");
    await reload();
  };
  return resolve;
}
