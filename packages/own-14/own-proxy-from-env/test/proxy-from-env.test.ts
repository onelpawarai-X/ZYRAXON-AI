// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test";
import {
  ProxyResolver,
  getProxyForUrl,
  isNoProxy,
  normalizeHost,
  redactProxy,
  resolveProxyForUrl,
} from "../src/index";

describe("getProxyForUrl", () => {
  test("uses protocol specific variables and lowercase precedence", () => {
    const env = { HTTP_PROXY: "http://upper:1", http_proxy: "http://lower:2", HTTPS_PROXY: "http://secure:3" };
    expect(getProxyForUrl("http://example.com/", env)).toBe("http://lower:2");
    expect(getProxyForUrl("https://example.com/", env)).toBe("http://secure:3");
  });

  test("falls back to ALL_PROXY and returns empty for unknown protocols", () => {
    expect(getProxyForUrl("https://example.com", { ALL_PROXY: "socks5://127.0.0.1:1080" })).toBe(
      "socks5://127.0.0.1:1080",
    );
    expect(getProxyForUrl("ftp://example.com", { ALL_PROXY: "http://p:1" })).toBe("http://p:1");
    expect(getProxyForUrl("mailto:user@example.com", { ALL_PROXY: "http://p:1" })).toBe("");
  });

  test("NO_PROXY bypasses exact, suffix, wildcard and port matches", () => {
    const env = {
      HTTPS_PROXY: "http://proxy:8080",
      NO_PROXY: "example.com,.internal.test,api.other.test:8443,10.0.0.0/8,*.",
    };
    expect(getProxyForUrl("https://example.com", env)).toBe("");
    expect(getProxyForUrl("https://sub.example.com", env)).toBe("");
    expect(getProxyForUrl("https://deep.sub.internal.test", env)).toBe("");
    expect(getProxyForUrl("https://api.other.test:8443", env)).toBe("");
    expect(getProxyForUrl("https://api.other.test:443", env)).toBe("http://proxy:8080");
    expect(getProxyForUrl("https://10.2.3.4", env)).toBe("");
    expect(getProxyForUrl("https://11.2.3.4", env)).toBe("http://proxy:8080");
  });

  test("NO_PROXY=* bypasses everything", () => {
    expect(getProxyForUrl("https://anything.test", { HTTPS_PROXY: "http://p:1", NO_PROXY: "*" })).toBe("");
  });

  test("accepts URL objects, websocket fallbacks and reports the source", () => {
    const resolution = resolveProxyForUrl(new URL("wss://example.com/socket"), { HTTPS_PROXY: "http://p:1" });
    expect(resolution.proxy).toBe("http://p:1");
    expect(resolution.source).toBe("HTTPS_PROXY");
    expect(resolution.reason).toBe("protocol");
  });

  test("invalid URLs and empty variables are handled", () => {
    expect(getProxyForUrl("not a url", { HTTPS_PROXY: "http://p:1" })).toBe("");
    expect(getProxyForUrl("https://example.com", { HTTPS_PROXY: "   " })).toBe("");
  });

  test("normalizeHost strips brackets and trailing dots", () => {
    expect(normalizeHost("[::1]")).toBe("::1");
    expect(normalizeHost("Example.COM.")).toBe("example.com");
  });

  test("isNoProxy supports CIDR and URL entries", () => {
    expect(isNoProxy("192.168.1.4", 80, "192.168.0.0/16")).toBe(true);
    expect(isNoProxy("example.com", 8080, "http://example.com:8080")).toBe(true);
    expect(isNoProxy("example.com", 80, "example.com:8080")).toBe(false);
  });
});

describe("ProxyResolver", () => {
  test("caches by origin and counts hits", () => {
    const seen: string[] = [];
    const resolver = new ProxyResolver({
      env: { HTTPS_PROXY: "http://p:1" },
      onResolve: (url, resolution) => seen.push(`${url}|${resolution.proxy}`),
    });
    expect(resolver.proxyFor("https://a.test/one")).toBe("http://p:1");
    expect(resolver.proxyFor("https://a.test/two")).toBe("http://p:1");
    expect(resolver.hits).toBe(1);
    expect(resolver.misses).toBe(1);
    expect(resolver.size).toBe(1);
    expect(seen).toHaveLength(1);
    resolver.clear();
    expect(resolver.size).toBe(0);
  });

  test("redacts credentials", () => {
    expect(redactProxy("http://user:pass@proxy:8080")).toBe("http://***@proxy:8080/");
    expect(redactProxy("socks5://127.0.0.1:1080")).toBe("socks5://127.0.0.1:1080");
  });
});
