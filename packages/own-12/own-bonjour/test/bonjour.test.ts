// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test";
import {
  Browser,
  CLASS_IN,
  DnsFormatError,
  RECORD_TYPES,
  Responder,
  decodeMessage,
  decodeName,
  encodeMessage,
  encodeName,
  expandIpv6,
  recordName,
  serviceInstanceName,
  serviceTypeName,
} from "../src/index";

const IP = "192.0.2.10";

describe("wire format", () => {
  test("encodes and decodes names", () => {
    const encoded = encodeName("Printer._ipp._tcp.local");
    const decoded = decodeName(encoded, 0);
    expect(decoded.name).toBe("Printer._ipp._tcp.local");
    expect(decoded.offset).toBe(encoded.byteLength);
  });

  test("rejects oversized labels and names", () => {
    expect(() => encodeName(`${"a".repeat(64)}.local`)).toThrow(DnsFormatError);
  });

  test("round-trips a query message", () => {
    const packet = encodeMessage({ id: 7, questions: [{ name: "_http._tcp.local", type: RECORD_TYPES.PTR }] });
    const message = decodeMessage(packet);
    expect(message.id).toBe(7);
    expect(message.isResponse).toBe(false);
    expect(message.questions).toEqual([{ name: "_http._tcp.local", type: RECORD_TYPES.PTR, unicastResponse: false }]);
  });

  test("round-trips answers with compression and typed data", () => {
    const packet = encodeMessage({
      id: 0,
      isResponse: true,
      authoritative: true,
      answers: [
        { name: "_http._tcp.local", type: RECORD_TYPES.PTR, class: CLASS_IN, ttl: 120, data: { kind: "ptr", target: "Api._http._tcp.local" } },
        {
          name: "Api._http._tcp.local",
          type: RECORD_TYPES.SRV,
          class: CLASS_IN,
          ttl: 120,
          cacheFlush: true,
          data: { kind: "srv", priority: 0, weight: 0, port: 8080, target: "host.local" },
        },
        { name: "Api._http._tcp.local", type: RECORD_TYPES.TXT, class: CLASS_IN, ttl: 120, cacheFlush: true, data: { kind: "txt", entries: { path: "/", version: "1" } } },
      ],
      additionals: [{ name: "host.local", type: RECORD_TYPES.A, class: CLASS_IN, ttl: 120, cacheFlush: true, data: { kind: "a", address: IP } }],
    });

    const message = decodeMessage(packet);
    expect(message.isResponse).toBe(true);
    expect(message.authoritative).toBe(true);
    expect(message.answers).toHaveLength(3);
    expect(message.answers[0]!.data).toEqual({ kind: "ptr", target: "Api._http._tcp.local" });
    expect(message.answers[1]!.data).toEqual({ kind: "srv", priority: 0, weight: 0, port: 8080, target: "host.local" });
    expect(message.answers[1]!.cacheFlush).toBe(true);
    expect(message.answers[2]!.data).toEqual({ kind: "txt", entries: { path: "/", version: "1" } });
    expect(message.additionals[0]!.data).toEqual({ kind: "a", address: IP });
    // Compression keeps the packet well under the sum of uncompressed names.
    expect(packet.byteLength).toBeLessThan(260);
  });

  test("decodes AAAA and IPv6 expansion", () => {
    const packet = encodeMessage({
      answers: [{ name: "host.local", type: RECORD_TYPES.AAAA, class: CLASS_IN, ttl: 60, data: { kind: "aaaa", address: "fe80::1" } }],
    });
    const message = decodeMessage(packet);
    expect(message.answers[0]!.data).toEqual({ kind: "aaaa", address: "fe80:0:0:0:0:0:0:1" });
    expect(expandIpv6("2001:db8::ff00:42:8329")).toEqual([0x2001, 0x0db8, 0, 0, 0, 0xff00, 0x42, 0x8329]);
  });

  test("rejects truncated packets and pointer loops", () => {
    expect(() => decodeMessage(new Uint8Array([0, 1]))).toThrow(/shorter than the DNS header/);
    expect(() => decodeName(new Uint8Array([0xc0, 0x00]), 0)).toThrow(DnsFormatError);
  });

  test("renders record data for logs", () => {
    expect(recordName({ name: "x", type: 12, class: 1, ttl: 1, data: { kind: "ptr", target: "a.local" } })).toBe("a.local");
    expect(recordName({ name: "x", type: 33, class: 1, ttl: 1, data: { kind: "srv", priority: 0, weight: 0, port: 80, target: "h.local" } })).toBe("h.local:80");
  });
});

describe("service names", () => {
  test("builds instance and type names", () => {
    expect(serviceInstanceName("Api", "http")).toBe("Api._http._tcp.local");
    expect(serviceInstanceName("Api", "_http._tcp")).toBe("Api._http._tcp.local");
    expect(serviceTypeName("http")).toBe("_http._tcp.local");
    expect(serviceTypeName("_ipp", "udp")).toBe("_ipp._udp.local");
    expect(serviceTypeName("_http._tcp")).toBe("_http._tcp.local");
  });
});

describe("responder", () => {
  function responder() {
    const instance = new Responder({ socket: false, hostname: "testhost.local", addresses: [IP] });
    const name = instance.add({ name: "Api", type: "http", port: 8080, txt: { path: "/v1" } });
    return { responder: instance, name };
  }

  test("registers services with derived names", () => {
    const { responder: instance, name } = responder();
    expect(name).toBe("Api._http._tcp.local");
    expect(instance.list()).toEqual([
      {
        name: "Api",
        type: "_http._tcp.local",
        protocol: "tcp",
        host: "testhost.local",
        port: 8080,
        txt: { path: "/v1" },
        addresses: [IP],
        ttl: 120,
      },
    ]);
  });

  test("answers PTR queries with SRV/TXT/A additionals", () => {
    const { responder: instance } = responder();
    const query = encodeMessage({ id: 3, questions: [{ name: "_http._tcp.local", type: RECORD_TYPES.PTR }] });
    const reply = decodeMessage(instance.handleMessage(query)!);
    expect(reply.id).toBe(3);
    expect(reply.isResponse).toBe(true);
    expect(reply.answers).toHaveLength(1);
    expect(reply.answers[0]!.data).toEqual({ kind: "ptr", target: "Api._http._tcp.local" });
    expect(reply.additionals.map((record) => record.type)).toEqual([RECORD_TYPES.SRV, RECORD_TYPES.TXT, RECORD_TYPES.A]);
  });

  test("answers SRV and TXT queries for the instance", () => {
    const { responder: instance } = responder();
    const srvQuery = encodeMessage({ questions: [{ name: "Api._http._tcp.local", type: RECORD_TYPES.SRV }] });
    const srvReply = decodeMessage(instance.handleMessage(srvQuery)!);
    expect(srvReply.answers[0]!.data).toEqual({ kind: "srv", priority: 0, weight: 0, port: 8080, target: "testhost.local" });
    expect(srvReply.additionals[0]!.data).toEqual({ kind: "a", address: IP });

    const txtQuery = encodeMessage({ questions: [{ name: "Api._http._tcp.local", type: RECORD_TYPES.TXT }] });
    const txtReply = decodeMessage(instance.handleMessage(txtQuery)!);
    expect(txtReply.answers[0]!.data).toEqual({ kind: "txt", entries: { path: "/v1" } });
  });

  test("echoes the question for unicast-response queries", () => {
    const { responder: instance } = responder();
    const query = encodeMessage({ questions: [{ name: "_http._tcp.local", type: RECORD_TYPES.PTR, unicastResponse: true }] });
    const reply = decodeMessage(instance.handleMessage(query)!);
    expect(reply.questions).toHaveLength(1);
  });

  test("ignores unrelated queries and responses", () => {
    const { responder: instance } = responder();
    expect(instance.handleMessage(encodeMessage({ questions: [{ name: "_ftp._tcp.local", type: RECORD_TYPES.PTR }] }))).toBeUndefined();
    const response = encodeMessage({ isResponse: true, answers: [] });
    expect(instance.handleMessage(response)).toBeUndefined();
    expect(instance.received).toHaveLength(2);
  });

  test("builds probe, announcement and goodbye packets", () => {
    const { responder: instance } = responder();
    const probe = decodeMessage(instance.probePacket());
    expect(probe.questions[0]!.name).toBe("Api._http._tcp.local");

    const announcement = decodeMessage(instance.announcementPacket());
    expect(announcement.answers.length).toBeGreaterThanOrEqual(4);
    expect(announcement.answers.every((record) => record.ttl === 120)).toBe(true);

    const goodbye = decodeMessage(instance.goodbyePacket());
    expect(goodbye.answers.every((record) => record.ttl === 0)).toBe(true);
  });

  test("validates registrations", () => {
    const instance = new Responder({ socket: false });
    expect(() => instance.add({ name: "", type: "http", port: 1 })).toThrow(/name is required/);
    expect(() => instance.add({ name: "x", type: "", port: 1 })).toThrow(/type is required/);
    expect(() => instance.add({ name: "x", type: "http", port: 0 })).toThrow(/invalid port/);
  });

  test("removes services and tracks state transitions", () => {
    const { responder: instance, name } = responder();
    instance.start();
    expect(instance.status).toBe("announced");
    instance.stop();
    expect(instance.status).toBe("stopped");
    instance.remove(name);
    expect(instance.list()).toEqual([]);
  });
});

describe("browser", () => {
  function response(ttl: number, overrides: { address?: string; port?: number } = {}): Uint8Array {
    return encodeMessage({
      isResponse: true,
      answers: [
        { name: "_http._tcp.local", type: RECORD_TYPES.PTR, class: CLASS_IN, ttl, data: { kind: "ptr", target: "Api._http._tcp.local" } },
        {
          name: "Api._http._tcp.local",
          type: RECORD_TYPES.SRV,
          class: CLASS_IN,
          ttl,
          data: { kind: "srv", priority: 0, weight: 0, port: overrides.port ?? 8080, target: "host.local" },
        },
        { name: "Api._http._tcp.local", type: RECORD_TYPES.TXT, class: CLASS_IN, ttl, data: { kind: "txt", entries: { path: "/" } } },
        { name: "host.local", type: RECORD_TYPES.A, class: CLASS_IN, ttl, data: { kind: "a", address: overrides.address ?? IP } },
      ],
    });
  }

  test("emits up events with resolved details", () => {
    let now = 0;
    const browser = new Browser({ type: "http", now: () => now });
    const ups: string[] = [];
    browser.on("up", (service) => ups.push(`${service.name}:${service.host}:${service.port}:${service.addresses[0]}:${service.txt.path}`));

    expect(decodeMessage(browser.queryPacket()).questions[0]!.name).toBe("_http._tcp.local");
    browser.handleMessage(response(120));
    expect(ups).toEqual(["Api:host.local:8080:192.0.2.10:/"]);
    expect(browser.services).toHaveLength(1);
  });

  test("does not re-emit up for refreshes but tracks the new TTL", () => {
    let now = 0;
    const browser = new Browser({ type: "http", now: () => now });
    let ups = 0;
    browser.on("up", () => ups++);
    browser.handleMessage(response(10));
    now = 5_000;
    browser.handleMessage(response(10));
    expect(ups).toBe(1);

    now = 16_000; // 11s after the refresh
    expect(browser.services).toHaveLength(0);
  });

  test("emits down on TTL expiry and on goodbye records", () => {
    let now = 0;
    const browser = new Browser({ type: "http", now: () => now });
    const downs: string[] = [];
    browser.on("down", (service) => downs.push(service.name));

    browser.handleMessage(response(1));
    now = 1_500;
    browser.expire();
    expect(downs).toEqual(["Api"]);

    browser.handleMessage(response(120));
    browser.handleMessage(response(0)); // goodbye
    expect(downs).toEqual(["Api", "Api"]);
    expect(browser.services).toHaveLength(0);
  });

  test("stop emits down for everything still tracked", () => {
    const browser = new Browser({ type: "http" });
    const downs: string[] = [];
    browser.on("down", () => downs.push("down"));
    browser.handleMessage(response(120));
    browser.stop();
    expect(downs).toEqual(["down"]);
    expect(browser.services).toEqual([]);
  });
});
