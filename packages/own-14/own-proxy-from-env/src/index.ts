// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * `@zyraxon-ai/own-utilities-proxy-from-env` — resolve the proxy for a URL from the
 * conventional environment variables (`HTTP_PROXY`, `HTTPS_PROXY`, `ALL_PROXY`
 * and `NO_PROXY`).
 *
 * The resolver is deterministic, allocation-light and accepts an explicit
 * environment object, which makes it safe to use in tests, workers and CLIs.
 */

export type ProxyEnv = Record<string, string | undefined>;

export interface ProxyResolution {
  /** Proxy URL, or an empty string when the URL must be reached directly. */
  proxy: string;
  /** Environment variable that supplied the proxy, if any. */
  source?: string;
  /** Whether the host matched `NO_PROXY`. */
  bypassed: boolean;
  /** Human readable reason, useful for diagnostics. */
  reason: "no_proxy" | "protocol" | "all_proxy" | "none";
}

const DEFAULT_PORTS: Record<string, number> = {
  http: 80,
  https: 443,
  ws: 80,
  wss: 443,
  ftp: 21,
};

function readEnv(env: ProxyEnv, name: string): { value: string; key: string } | undefined {
  const lower = name.toLowerCase();
  const upper = name.toUpperCase();
  const lowerValue = env[lower];
  if (typeof lowerValue === "string" && lowerValue.trim() !== "") return { value: lowerValue.trim(), key: lower };
  const upperValue = env[upper];
  if (typeof upperValue === "string" && upperValue.trim() !== "") return { value: upperValue.trim(), key: upper };
  return undefined;
}

/** Normalise a host: lower-case, strip brackets and a single trailing dot. */
export function normalizeHost(host: string): string {
  let value = host.trim().toLowerCase();
  if (value.startsWith("[") && value.endsWith("]")) value = value.slice(1, -1);
  if (value.endsWith(".")) value = value.slice(0, -1);
  return value;
}

function ipv4ToInt(ip: string): number | undefined {
  const parts = ip.split(".");
  if (parts.length !== 4) return undefined;
  let out = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return undefined;
    const n = Number(part);
    if (n > 255) return undefined;
    out = out * 256 + n;
  }
  return out >>> 0;
}

function matchesCidr(host: string, cidr: string): boolean {
  const slash = cidr.indexOf("/");
  if (slash === -1) return false;
  const base = ipv4ToInt(cidr.slice(0, slash));
  const hostInt = ipv4ToInt(host);
  if (base === undefined || hostInt === undefined) return false;
  const bits = Number(cidr.slice(slash + 1));
  if (!Number.isInteger(bits) || bits < 0 || bits > 32) return false;
  if (bits === 0) return true;
  const mask = bits === 32 ? 0xffffffff : (0xffffffff << (32 - bits)) >>> 0;
  return (base & mask) === (hostInt & mask);
}

function splitHostPort(value: string): { host: string; port?: number } {
  if (value.startsWith("[")) {
    const end = value.indexOf("]");
    if (end !== -1) {
      const host = value.slice(1, end);
      const rest = value.slice(end + 1);
      if (rest.startsWith(":")) return { host, port: Number(rest.slice(1)) };
      return { host };
    }
  }
  const lastColon = value.lastIndexOf(":");
  if (lastColon !== -1 && value.indexOf(":") === lastColon) {
    const maybePort = value.slice(lastColon + 1);
    if (/^\d+$/.test(maybePort)) return { host: value.slice(0, lastColon), port: Number(maybePort) };
  }
  return { host: value };
}

function noProxyEntryMatches(entry: string, host: string, port: number): boolean {
  let value = entry.trim();
  if (value === "" || value === "*") return value === "*";
  // Tolerate entries written as URLs: http://example.com:8080
  if (value.includes("://")) {
    try {
      const parsed = new URL(value);
      value = `${parsed.hostname}${parsed.port ? `:${parsed.port}` : ""}`;
    } catch {
      return false;
    }
  }
  const { host: rawHost, port: entryPort } = splitHostPort(value);
  if (entryPort !== undefined && entryPort !== port) return false;
  let candidate = normalizeHost(rawHost);
  if (candidate === "") return false;
  if (candidate.includes("/")) return matchesCidr(host, candidate);
  if (candidate.startsWith("*.")) candidate = candidate.slice(2);
  if (candidate.startsWith(".")) {
    candidate = candidate.slice(1);
    return host === candidate || host.endsWith(`.${candidate}`);
  }
  return host === candidate || host.endsWith(`.${candidate}`);
}

/** True when `host:port` is excluded by the `NO_PROXY` value. */
export function isNoProxy(host: string, port: number, noProxy: string): boolean {
  const normalized = normalizeHost(host);
  for (const entry of noProxy.split(/[\s,]+/)) {
    if (entry === "") continue;
    if (noProxyEntryMatches(entry, normalized, port)) return true;
  }
  return false;
}

function protocolProxyName(protocol: string): string | undefined {
  switch (protocol) {
    case "http:":
      return "http_proxy";
    case "https:":
      return "https_proxy";
    case "ws:":
      return "ws_proxy";
    case "wss:":
      return "wss_proxy";
    case "ftp:":
      return "ftp_proxy";
    default:
      return undefined;
  }
}

/** Full resolution result, including which variable was used. */
export function resolveProxyForUrl(url: string | URL, env: ProxyEnv = process.env): ProxyResolution {
  let parsed: URL;
  try {
    parsed = typeof url === "string" ? new URL(url) : url;
  } catch {
    return { proxy: "", bypassed: false, reason: "none" };
  }
  const protocol = parsed.protocol.toLowerCase();
  const host = normalizeHost(parsed.hostname);
  const port = parsed.port ? Number(parsed.port) : (DEFAULT_PORTS[protocol.replace(":", "")] ?? 80);

  const noProxy = readEnv(env, "no_proxy");
  if (noProxy && isNoProxy(host, port, noProxy.value)) {
    return { proxy: "", source: noProxy.key, bypassed: true, reason: "no_proxy" };
  }

  const names: string[] = [];
  const primary = protocolProxyName(protocol);
  if (primary) {
    names.push(primary);
    // WebSocket traffic conventionally falls back to the HTTP(S) proxy.
    if (primary === "ws_proxy") names.push("http_proxy");
    if (primary === "wss_proxy") names.push("https_proxy");
  }
  const known = new Set(["http:", "https:", "ws:", "wss:", "ftp:"]);
  if (!known.has(protocol)) return { proxy: "", bypassed: false, reason: "none" };
  names.push("all_proxy");

  for (const name of names) {
    const found = readEnv(env, name);
    if (found) return { proxy: found.value, source: found.key, bypassed: false, reason: name === "all_proxy" ? "all_proxy" : "protocol" };
  }
  return { proxy: "", bypassed: false, reason: "none" };
}

/** Proxy URL for `url`, or an empty string when it should be reached directly. */
export function getProxyForUrl(url: string | URL, env: ProxyEnv = process.env): string {
  return resolveProxyForUrl(url, env).proxy;
}

/** Remove credentials from a proxy URL before logging it. */
export function redactProxy(proxy: string): string {
  if (proxy === "") return proxy;
  try {
    const parsed = new URL(proxy);
    if (parsed.username || parsed.password) {
      parsed.username = "***";
      parsed.password = "";
    }
    return parsed.toString();
  } catch {
    return proxy.replace(/\/\/[^@/]+@/, "//***@");
  }
}

export interface ProxyResolverOptions {
  env?: ProxyEnv;
  /** Cache resolutions by origin. */
  cache?: boolean;
  /** Called for every resolution with a redacted proxy. */
  onResolve?: (url: string, resolution: ProxyResolution) => void;
}

/** Stateful resolver with an optional origin cache and resolution metrics. */
export class ProxyResolver {
  readonly env: ProxyEnv;
  private readonly cacheEnabled: boolean;
  private readonly cache = new Map<string, ProxyResolution>();
  private readonly onResolve?: (url: string, resolution: ProxyResolution) => void;
  hits = 0;
  misses = 0;

  constructor(options: ProxyResolverOptions = {}) {
    this.env = options.env ?? process.env;
    this.cacheEnabled = options.cache ?? true;
    this.onResolve = options.onResolve;
  }

  resolve(url: string | URL): ProxyResolution {
    let key: string;
    try {
      key = new URL(url).origin;
    } catch {
      return resolveProxyForUrl(url, this.env);
    }
    if (this.cacheEnabled) {
      const cached = this.cache.get(key);
      if (cached) {
        this.hits++;
        return cached;
      }
    }
    this.misses++;
    const resolution = resolveProxyForUrl(url, this.env);
    if (this.cacheEnabled) this.cache.set(key, resolution);
    this.onResolve?.(typeof url === "string" ? url : url.toString(), resolution);
    return resolution;
  }

  proxyFor(url: string | URL): string {
    return this.resolve(url).proxy;
  }

  clear(): void {
    this.cache.clear();
  }

  get size(): number {
    return this.cache.size;
  }
}
