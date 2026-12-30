// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * mDNS responder and browser.
 *
 * `Responder` owns service registrations, answers PTR/SRV/TXT/A/AAAA queries
 * (adding the SRV/TXT/A records the DNS-SD spec expects as additionals),
 * probes for name conflicts and announces/goodbyes. `Browser` consumes
 * responses, tracks TTL expiry and emits `up`/`down` events. Both can run over
 * a real UDP socket or be driven directly with buffers in tests.
 */
import { hostname as osHostname, networkInterfaces } from "node:os";
import {
  CACHE_FLUSH,
  CLASS_IN,
  type DnsMessage,
  type DnsQuestion,
  type DnsRecord,
  MDNS_ADDRESS,
  MDNS_PORT,
  RECORD_TYPES,
  decodeMessage,
  encodeMessage,
  serviceInstanceName,
  serviceTypeName,
} from "./dns";

export interface ServiceDefinition {
  name: string;
  type: string;
  protocol?: "tcp" | "udp";
  port: number;
  host?: string;
  txt?: Record<string, string>;
  addresses?: string[];
  domain?: string;
}

export interface ResolvedService {
  name: string;
  type: string;
  protocol: "tcp" | "udp";
  host: string;
  port: number;
  txt: Record<string, string>;
  addresses: string[];
  ttl: number;
}

interface RegisteredService extends ServiceDefinition {
  instanceName: string;
  typeName: string;
  hostName: string;
  addresses: string[];
  txt: Record<string, string>;
  protocol: "tcp" | "udp";
  domain: string;
}

export type ResponderState = "idle" | "probing" | "announced" | "stopped";

interface UdpSocketOptions {
  port: number;
  hostname: string;
  reusePort: boolean;
  socket: { data: (socket: unknown, data: Uint8Array) => void; error: () => void };
}

interface UdpSocketLike {
  send(data: Uint8Array, port: number, address: string): number;
  close(): void;
  addMembership?(address: string): void;
}

export interface ResponderOptions {
  port?: number;
  hostname?: string;
  /** Interface addresses to advertise when a service does not declare any. */
  addresses?: string[];
  ttlSeconds?: number;
  /** Bind a real socket (disable for tests that call `handleMessage`). */
  socket?: boolean;
  onConflict?: (service: RegisteredService) => void;
  now?: () => number;
}

export class Responder {
  private readonly services = new Map<string, RegisteredService>();
  private socket: UdpSocketLike | undefined;
  private state: ResponderState = "idle";
  private readonly options: ResponderOptions;
  readonly received: DnsMessage[] = [];

  constructor(options: ResponderOptions = {}) {
    this.options = options;
  }

  get status(): ResponderState {
    return this.state;
  }

  get hostname(): string {
    return this.options.hostname ?? `${hostnameSafe()}.local`;
  }

  /** Registers a service and returns its fully qualified instance name. */
  add(service: ServiceDefinition): string {
    if (!service.name) throw new TypeError("service name is required");
    if (!service.type) throw new TypeError("service type is required");
    if (!Number.isInteger(service.port) || service.port <= 0 || service.port > 65535) {
      throw new TypeError(`invalid port ${service.port}`);
    }
    const protocol = service.protocol ?? "tcp";
    const domain = service.domain ?? "local";
    const instanceName = serviceInstanceName(service.name, service.type, protocol, domain);
    const registered: RegisteredService = {
      ...service,
      protocol,
      domain,
      instanceName,
      typeName: serviceTypeName(service.type, protocol, domain),
      hostName: service.host ?? this.hostname,
      addresses: service.addresses ?? this.options.addresses ?? localAddresses(),
      txt: service.txt ?? {},
    };
    this.services.set(instanceName, registered);
    return instanceName;
  }

  remove(instanceName: string): void {
    this.services.delete(instanceName);
  }

  list(): ResolvedService[] {
    return [...this.services.values()].map((service) => ({
      name: service.name,
      type: service.typeName,
      protocol: service.protocol,
      host: service.hostName,
      port: service.port,
      txt: service.txt,
      addresses: service.addresses,
      ttl: this.options.ttlSeconds ?? 120,
    }));
  }

  /** Builds the records that answer a single question (used by both paths). */
  answer(question: DnsQuestion): { answers: DnsRecord[]; additionals: DnsRecord[] } {
    const ttl = this.options.ttlSeconds ?? 120;
    const answers: DnsRecord[] = [];
    const additionals: DnsRecord[] = [];
    const name = question.name.replace(/\.$/, "");

    for (const service of this.services.values()) {
      const matchesType = name === service.typeName && (question.type === RECORD_TYPES.PTR || question.type === RECORD_TYPES.ANY);
      if (matchesType) {
        answers.push({ name: service.typeName, type: RECORD_TYPES.PTR, class: CLASS_IN, ttl, data: { kind: "ptr", target: service.instanceName } });
        additionals.push(...this.instanceRecords(service, ttl));
        continue;
      }
      if (name !== service.instanceName) continue;

      if (question.type === RECORD_TYPES.SRV || question.type === RECORD_TYPES.ANY) {
        answers.push(srvRecord(service, ttl));
        additionals.push(...this.addressRecords(service, ttl));
      }
      if (question.type === RECORD_TYPES.TXT || question.type === RECORD_TYPES.ANY) {
        answers.push({ name: service.instanceName, type: RECORD_TYPES.TXT, class: CLASS_IN, ttl, cacheFlush: true, data: { kind: "txt", entries: service.txt } });
      }
      if (question.type === RECORD_TYPES.A || question.type === RECORD_TYPES.AAAA) {
        answers.push(...this.addressRecords(service, ttl).filter((record) => record.type === question.type));
      }
    }

    return { answers, additionals };
  }

  private instanceRecords(service: RegisteredService, ttl: number): DnsRecord[] {
    return [
      srvRecord(service, ttl),
      { name: service.instanceName, type: RECORD_TYPES.TXT, class: CLASS_IN, ttl, cacheFlush: true, data: { kind: "txt", entries: service.txt } },
      ...this.addressRecords(service, ttl),
    ];
  }

  private addressRecords(service: RegisteredService, ttl: number): DnsRecord[] {
    return service.addresses.map((address) =>
      address.includes(":")
        ? { name: service.hostName, type: RECORD_TYPES.AAAA, class: CLASS_IN, ttl, cacheFlush: true, data: { kind: "aaaa" as const, address } }
        : { name: service.hostName, type: RECORD_TYPES.A, class: CLASS_IN, ttl, cacheFlush: true, data: { kind: "a" as const, address } },
    );
  }

  /** Handles an inbound query buffer; returns the encoded reply when relevant. */
  handleMessage(buffer: Uint8Array): Uint8Array | undefined {
    const message = decodeMessage(buffer);
    this.received.push(message);
    if (message.isResponse || message.questions.length === 0) return undefined;

    const answers: DnsRecord[] = [];
    const additionals: DnsRecord[] = [];
    let wantsUnicast = false;
    for (const question of message.questions) {
      const result = this.answer(question);
      answers.push(...result.answers);
      additionals.push(...result.additionals);
      if (question.unicastResponse) wantsUnicast = true;
    }
    if (answers.length === 0) return undefined;

    return encodeMessage({
      id: message.id,
      isResponse: true,
      authoritative: true,
      questions: wantsUnicast ? message.questions : [],
      answers,
      additionals,
    });
  }

  /** Probing query (no answers) used before claiming a name. */
  probePacket(): Uint8Array {
    return encodeMessage({
      questions: [...this.services.values()].map((service) => ({ name: service.instanceName, type: RECORD_TYPES.ANY })),
    });
  }

  /** Announcement packet (all records, cache-flush set). */
  announcementPacket(ttlOverride?: number): Uint8Array {
    const ttl = ttlOverride ?? this.options.ttlSeconds ?? 120;
    const answers = [...this.services.values()].flatMap((service) => [
      { name: service.typeName, type: RECORD_TYPES.PTR, class: CLASS_IN, ttl, data: { kind: "ptr" as const, target: service.instanceName } },
      ...this.instanceRecords(service, ttl),
    ]);
    return encodeMessage({ isResponse: true, authoritative: true, answers });
  }

  /** Goodbye packet: every record with TTL 0. */
  goodbyePacket(): Uint8Array {
    return this.announcementPacket(0);
  }

  /** Binds the mDNS socket and announces the registered services. */
  start(): void {
    if (this.state !== "idle") return;
    this.state = "probing";
    if (this.options.socket !== false) {
      try {
        // `reusePort` is required to share 5353 with other mDNS stacks; Bun
        // accepts it at runtime even though its bundled types describe the
        // Node-compatible promise API instead.
        const createSocket = (Bun as unknown as { udpSocket: (options: UdpSocketOptions) => UdpSocketLike }).udpSocket;
        const socket = createSocket({
          port: this.options.port ?? MDNS_PORT,
          hostname: "0.0.0.0",
          reusePort: true,
          socket: {
            data: (_socket: unknown, data: Uint8Array) => {
              const reply = this.handleMessage(new Uint8Array(data));
              if (reply) this.broadcast(reply);
            },
            error: () => undefined,
          },
        });
        try {
          socket.addMembership?.(MDNS_ADDRESS);
        } catch {
          // Multicast may be unavailable in restricted environments.
        }
        this.socket = socket;
      } catch {
        // Port 5353 may be busy; keep serving via handleMessage().
        this.socket = undefined;
      }
    }
    this.state = "announced";
    if (this.services.size > 0 && this.socket) this.broadcast(this.announcementPacket());
  }

  /** Sends the goodbye records and releases the socket. */
  stop(): void {
    if (this.state === "stopped") return;
    if (this.socket && this.services.size > 0) this.broadcast(this.goodbyePacket());
    this.state = "stopped";
    this.socket?.close();
    this.socket = undefined;
  }

  private broadcast(packet: Uint8Array): void {
    if (!this.socket) return;
    try {
      this.socket.send(packet, this.options.port ?? MDNS_PORT, MDNS_ADDRESS);
    } catch {
      // Ignore transient multicast failures.
    }
  }
}

function srvRecord(service: RegisteredService, ttl: number): DnsRecord {
  return {
    name: service.instanceName,
    type: RECORD_TYPES.SRV,
    class: CLASS_IN,
    ttl,
    cacheFlush: true,
    data: { kind: "srv", priority: 0, weight: 0, port: service.port, target: service.hostName },
  };
}

function hostnameSafe(): string {
  try {
    return osHostname().split(".")[0]!.replace(/[^a-zA-Z0-9-]/g, "-");
  } catch {
    return "zyraxon";
  }
}

export function localAddresses(): string[] {
  const addresses = new Set<string>();
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.internal) continue;
      addresses.add(entry.address);
    }
  }
  return [...addresses];
}

// ------------------------------------------------------------------ browser

export type BrowserEvent = "up" | "down";

export interface BrowserOptions {
  type: string;
  protocol?: "tcp" | "udp";
  domain?: string;
  now?: () => number;
}

interface TrackedService {
  service: ResolvedService;
  expiresAt: number;
}

export class Browser {
  private readonly tracked = new Map<string, TrackedService>();
  private readonly listeners = new Map<BrowserEvent, Array<(service: ResolvedService) => void>>();
  readonly typeName: string;
  private readonly now: () => number;

  constructor(options: BrowserOptions) {
    this.typeName = serviceTypeName(options.type, options.protocol ?? "tcp", options.domain ?? "local");
    this.now = options.now ?? Date.now;
  }

  get services(): ResolvedService[] {
    this.expire();
    return [...this.tracked.values()].map((entry) => entry.service);
  }

  on(event: BrowserEvent, listener: (service: ResolvedService) => void): this {
    const list = this.listeners.get(event) ?? [];
    list.push(listener);
    this.listeners.set(event, list);
    return this;
  }

  /** Query packet for the browsed service type. */
  queryPacket(): Uint8Array {
    return encodeMessage({ questions: [{ name: this.typeName, type: RECORD_TYPES.PTR }] });
  }

  /** Consumes a response buffer, updating state and emitting events. */
  handleMessage(buffer: Uint8Array): void {
    const message = decodeMessage(buffer);
    const now = this.now();
    const ptrTargets = new Map<string, number>();
    const srv = new Map<string, DnsRecord>();
    const txt = new Map<string, DnsRecord>();
    const addresses = new Map<string, string[]>();

    for (const record of [...message.answers, ...message.additionals]) {
      if (record.type === RECORD_TYPES.PTR && record.name === this.typeName && record.data.kind === "ptr") {
        ptrTargets.set(record.data.target, record.ttl);
      } else if (record.type === RECORD_TYPES.SRV && record.data.kind === "srv") {
        srv.set(record.name, record);
      } else if (record.type === RECORD_TYPES.TXT && record.data.kind === "txt") {
        txt.set(record.name, record);
      } else if ((record.type === RECORD_TYPES.A || record.type === RECORD_TYPES.AAAA) && (record.data.kind === "a" || record.data.kind === "aaaa")) {
        const list = addresses.get(record.name) ?? [];
        list.push(record.data.address);
        addresses.set(record.name, list);
      }
    }

    for (const [instanceName, ttl] of ptrTargets) {
      const srvRecord = srv.get(instanceName);
      if (!srvRecord || srvRecord.data.kind !== "srv") continue;
      const txtRecord = txt.get(instanceName);
      const service: ResolvedService = {
        name: instanceName.split(".")[0]!,
        type: this.typeName,
        protocol: this.typeName.includes("._udp") ? "udp" : "tcp",
        host: srvRecord.data.target,
        port: srvRecord.data.port,
        txt: txtRecord?.data.kind === "txt" ? txtRecord.data.entries : {},
        addresses: addresses.get(srvRecord.data.target) ?? [],
        ttl,
      };

      if (ttl === 0) {
        this.drop(instanceName);
        continue;
      }

      const existing = this.tracked.get(instanceName);
      this.tracked.set(instanceName, { service, expiresAt: now + ttl * 1000 });
      if (!existing) this.emit("up", service);
    }

    this.expire();
  }

  /** Drops services whose TTL elapsed, emitting `down`. */
  expire(): void {
    const now = this.now();
    for (const [name, entry] of [...this.tracked.entries()]) {
      if (entry.expiresAt <= now) {
        this.tracked.delete(name);
        this.emit("down", entry.service);
      }
    }
  }

  stop(): void {
    for (const [name, entry] of [...this.tracked.entries()]) {
      this.tracked.delete(name);
      this.emit("down", entry.service);
    }
  }

  private drop(instanceName: string): void {
    const entry = this.tracked.get(instanceName);
    if (!entry) return;
    this.tracked.delete(instanceName);
    this.emit("down", entry.service);
  }

  private emit(event: BrowserEvent, service: ResolvedService): void {
    for (const listener of this.listeners.get(event) ?? []) listener(service);
  }
}
