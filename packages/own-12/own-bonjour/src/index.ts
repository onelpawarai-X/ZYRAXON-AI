// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * `@zyraxon-ai/own-bonjour` — mDNS/DNS-SD.
 *
 * Dependency-free DNS wire codec (with name compression), a `Responder` that
 * answers PTR/SRV/TXT/A/AAAA queries and emits announcements/goodbyes over a
 * real UDP socket, and a `Browser` that tracks TTLs and emits up/down events.
 */
export {
  CACHE_FLUSH,
  CLASS_IN,
  type DnsMessage,
  type DnsQuestion,
  type DnsRecord,
  type RecordData,
  DnsFormatError,
  MDNS_ADDRESS,
  MDNS_ADDRESS_V6,
  MDNS_PORT,
  RECORD_TYPES,
  decodeMessage,
  decodeName,
  encodeMessage,
  encodeName,
  expandIpv6,
  recordName,
  serviceInstanceName,
  serviceTypeName,
} from "./dns";
export {
  type BrowserEvent,
  type BrowserOptions,
  type ResolvedService,
  type ResponderOptions,
  type ResponderState,
  type ServiceDefinition,
  Browser,
  Responder,
  localAddresses,
} from "./responder";
